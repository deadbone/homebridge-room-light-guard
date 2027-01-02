import type {
  API,
  DynamicPlatformPlugin,
  Logging,
  PlatformAccessory,
  PlatformConfig,
} from 'homebridge';
import { ConfigError, parseConfig } from './config.js';
import { Coordinator } from './coordinator.js';
import type { Clock, CoordinatorChange } from './coordinator.js';
import {
  bindControl,
  describeAccessory,
  type InactiveReason,
  optionalSwitch,
  resetCachedAccessory,
  RoomAccessory,
  switchCharacteristic,
} from './homekit-services.js';
import { PLATFORM_NAME, PLUGIN_NAME, ServiceIds } from './settings.js';
import { systemClock } from './system-clock.js';

export class RoomLightGuardPlatform implements DynamicPlatformPlugin {
  private readonly cached = new Map<string, PlatformAccessory>();
  private readonly rooms = new Map<string, RoomAccessory>();
  private readonly globalUuid: string;
  private coordinator: Coordinator | undefined;
  private global: PlatformAccessory | undefined;
  private debug = false;

  constructor(
    private readonly log: Logging,
    private readonly rawConfig: PlatformConfig,
    private readonly api: API,
    private readonly clock: Clock = systemClock,
  ) {
    this.globalUuid = api.hap.uuid.generate(`${PLUGIN_NAME}:coordination`);
    this.api.on('didFinishLaunching', () => this.start());
    this.api.on('shutdown', () => this.coordinator?.stop());
  }

  configureAccessory(accessory: PlatformAccessory): void {
    this.cached.set(accessory.UUID, accessory);
    this.resetAccessory(accessory, 'startup');
  }

  private start(): void {
    if (!this.api.isHapEnabled() || this.api.isHapExternalsOnly()) {
      this.log.error(
        'Room Light Guard requires bridged HAP accessories. Enable HomeKit on this bridge.',
      );
      return;
    }
    try {
      this.configure();
    } catch (error) {
      this.suspend(
        error instanceof ConfigError
          ? `Invalid configuration (${error.message}). Automatic lighting is suspended.`
          : `Unable to start Room Light Guard (${errorMessage(error)}).`,
      );
    }
  }

  private configure(): void {
    const config = parseConfig(this.rawConfig);
    if (config.rooms.length === 0) {
      this.removeStaleAccessories();
      this.log.info('No rooms configured. Room Light Guard is inactive.');
      return;
    }
    const hap = this.api.hap;
    this.debug = config.debug;
    const newAccessories: PlatformAccessory[] = [];
    const restoredAccessories: PlatformAccessory[] = [];
    const acquire = (name: string, uuid: string) => {
      const restored = this.cached.get(uuid);
      if (restored) {
        restoredAccessories.push(restored);
        return restored;
      }
      const accessory = new this.api.platformAccessory(name, uuid);
      newAccessories.push(accessory);
      return accessory;
    };

    const globalName = 'Global Coordination';
    const globalAccessory = acquire(globalName, this.globalUuid);
    const entries = config.rooms.map((room) => ({
      room,
      accessory: acquire(room.name, hap.uuid.generate(`${PLUGIN_NAME}:room:${room.id}`)),
    }));
    const overrides = new Map<string, number>();
    for (const { room, accessory } of entries) {
      const saved: unknown = accessory.context.overrideUntil;
      if (typeof saved === 'number' && Number.isSafeInteger(saved)) overrides.set(room.id, saved);
    }
    const coordinator = new Coordinator(
      config,
      this.clock,
      (change) => {
        try {
          this.publish(change);
        } catch (error) {
          this.suspend(
            `Unable to update room state (${errorMessage(error)}). Automatic lighting is suspended.`,
          );
        }
      },
      { enabled: globalAccessory.context.coordinationEnabled !== false, overrides },
    );
    this.coordinator = coordinator;

    describeAccessory(hap, globalAccessory, globalName, 'coordination');
    const globalControl = switchCharacteristic(
      hap,
      globalAccessory,
      ServiceIds.coordination,
      globalName,
    );
    this.global = globalAccessory;
    globalControl.updateValue(coordinator.coordinationEnabled);
    bindControl(hap, globalControl, coordinator, (on) => coordinator.setCoordination(on));
    const away = optionalSwitch(
      hap,
      globalAccessory,
      config.awayModeEnabled,
      ServiceIds.away,
      'Away Mode',
    );
    if (away) {
      away.updateValue(false);
      bindControl(hap, away, coordinator, (on) => {
        coordinator.setAway(on);
        if (coordinator.running) this.log.info(`Away mode ${on ? 'enabled' : 'disabled'}.`);
      });
    }
    for (const { room, accessory } of entries) {
      this.rooms.set(room.id, new RoomAccessory(hap, accessory, room, coordinator));
    }

    for (const accessory of restoredAccessories) this.cached.delete(accessory.UUID);
    this.removeStaleAccessories();
    if (newAccessories.length)
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, newAccessories);
    this.save(restoredAccessories);
    this.log.info(`Monitoring ${config.rooms.length} room(s). Waiting for fresh occupancy input.`);
  }

  private removeStaleAccessories(): void {
    if (this.cached.size === 0) return;
    this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [...this.cached.values()]);
    this.cached.clear();
  }

  private suspend(message: string): void {
    this.coordinator?.stop();
    this.log.error(message);
    const accessories = new Set(this.cached.values());
    if (this.global) accessories.add(this.global);
    for (const room of this.rooms.values()) accessories.add(room.accessory);
    for (const accessory of accessories) this.resetAccessory(accessory, 'fault');
  }

  private resetAccessory(accessory: PlatformAccessory, reason: InactiveReason): void {
    try {
      resetCachedAccessory(this.api.hap, accessory, reason);
    } catch (error) {
      this.log.error(`Unable to reset ${accessory.displayName} (${errorMessage(error)}).`);
    }
  }

  private publish(change: CoordinatorChange): void {
    const updated: PlatformAccessory[] = [];
    if (change.enabled !== undefined && this.global) {
      this.global.context.coordinationEnabled = change.enabled;
      updated.push(this.global);
      this.log.info(`Global coordination ${change.enabled ? 'enabled' : 'suspended'}.`);
    }
    for (const { previous, current } of change.rooms) {
      const room = this.rooms.get(current.id);
      if (!room) continue;
      room.publish(current, previous);
      const label = room.accessory.displayName;
      if (previous.permission !== current.permission) {
        this.log.info(
          `${label}: automatic shutoff ${current.permission ? 'permitted' : 'blocked'}.`,
        );
      }
      if (previous.overrideUntil !== current.overrideUntil) {
        updated.push(room.accessory);
        this.log.info(
          `${label}: manual override ${current.overrideUntil === undefined ? 'ended' : 'active'}.`,
        );
      }
      if (current.occupancy === 'unknown' && previous.occupancy !== 'unknown') {
        this.log.warn(`${label}: occupancy input expired. Automatic shutoff is blocked.`);
      }
      if (this.debug) {
        this.log.info(
          `${label}: occupancy=${current.occupancy}, lighting=${current.lighting}, permission=${current.permission}.`,
        );
      }
    }
    this.save(updated);
  }

  private save(accessories: PlatformAccessory[]): void {
    if (accessories.length === 0) return;
    try {
      this.api.updatePlatformAccessories(accessories);
    } catch (error) {
      this.log.error(`Unable to save cached accessory settings (${errorMessage(error)}).`);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
