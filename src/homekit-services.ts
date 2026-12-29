import type { Characteristic, HAP, PlatformAccessory, Service } from 'homebridge';
import type { RoomConfig } from './config.js';
import type { Coordinator, Occupancy, RoomSnapshot } from './coordinator.js';
import { ServiceIds } from './settings.js';

export function describeAccessory(
  hap: HAP,
  accessory: PlatformAccessory,
  name: string,
  id: string,
) {
  accessory.updateDisplayName(name);
  accessory
    .getService(hap.Service.AccessoryInformation)
    ?.setCharacteristic(hap.Characteristic.Name, name)
    .setCharacteristic(hap.Characteristic.Manufacturer, 'Room Light Guard')
    .setCharacteristic(hap.Characteristic.Model, 'Lighting Coordinator')
    .setCharacteristic(hap.Characteristic.SerialNumber, id);
}

function nameService(hap: HAP, service: Service, name: string): void {
  const { Name, ConfiguredName } = hap.Characteristic;
  const previous = service.getCharacteristic(Name).value;
  const configured = service.testCharacteristic(ConfiguredName)
    ? service.getCharacteristic(ConfiguredName)
    : service.addCharacteristic(ConfiguredName);

  service.displayName = name;
  service.updateCharacteristic(Name, name);
  // Follow room renames only while the controller has kept the generated label.
  if (!configured.value || configured.value === previous) configured.updateValue(name);
}

export function switchCharacteristic(
  hap: HAP,
  accessory: PlatformAccessory,
  id: string,
  name: string,
) {
  const service =
    accessory.getServiceById(hap.Service.Switch, id) ??
    accessory.addService(hap.Service.Switch, name, id);
  nameService(hap, service, name);
  return service.getCharacteristic(hap.Characteristic.On);
}

function blockWrites(hap: HAP, characteristic: Characteristic): void {
  characteristic.onGet(() => characteristic.value === true);
  characteristic.onSet(() => {
    throw new hap.HapStatusError(hap.HAPStatus.READ_ONLY_CHARACTERISTIC);
  });
}

export type InactiveReason = 'startup' | 'fault';

function publishOccupancy(
  hap: HAP,
  sensor: Service,
  state: Exclude<Occupancy, 'unknown'> | InactiveReason,
): void {
  const { OccupancyDetected, StatusActive, StatusFault } = hap.Characteristic;
  const characteristic = sensor.getCharacteristic(OccupancyDetected);
  if (state === 'startup' || state === 'fault') {
    sensor.updateCharacteristic(StatusActive, false);
    // Keep the binary value untouched at startup so a restart never signals a departure.
    if (state === 'fault') {
      characteristic.updateValue(
        new hap.HapStatusError(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE),
      );
    }
    sensor.updateCharacteristic(
      StatusFault,
      state === 'fault' ? StatusFault.GENERAL_FAULT : StatusFault.NO_FAULT,
    );
    return;
  }
  characteristic.updateValue(
    state === 'occupied'
      ? OccupancyDetected.OCCUPANCY_DETECTED
      : OccupancyDetected.OCCUPANCY_NOT_DETECTED,
  );
  sensor.updateCharacteristic(StatusFault, StatusFault.NO_FAULT);
  sensor.updateCharacteristic(StatusActive, true);
}

export function resetCachedRoom(
  hap: HAP,
  accessory: PlatformAccessory,
  reason: InactiveReason,
): void {
  const permission = accessory.getServiceById(hap.Service.Switch, ServiceIds.permission);
  if (permission) {
    const output = permission.getCharacteristic(hap.Characteristic.On);
    blockWrites(hap, output);
    output.updateValue(false);
  }
  const sensor = accessory.getServiceById(hap.Service.OccupancySensor, ServiceIds.status);
  if (sensor) publishOccupancy(hap, sensor, reason);
}

export class RoomAccessory {
  private readonly sensor: Service;
  private readonly permission: Characteristic;
  private readonly override: Characteristic | undefined;
  private writingOverride = false;

  constructor(
    private readonly hap: HAP,
    readonly accessory: PlatformAccessory,
    room: RoomConfig,
    coordinator: Coordinator,
  ) {
    describeAccessory(hap, accessory, room.name, room.id);
    const input = switchCharacteristic(
      hap,
      accessory,
      ServiceIds.input,
      `${room.name} Occupancy Input`,
    );
    input
      .updateValue(false)
      .onSet((value) => coordinator.observeOccupancy(room.id, value === true));

    const statusName = `${room.name} Occupancy Status`;
    this.sensor =
      accessory.getServiceById(hap.Service.OccupancySensor, ServiceIds.status) ??
      accessory.addService(hap.Service.OccupancySensor, statusName, ServiceIds.status);
    nameService(hap, this.sensor, statusName);

    this.permission = switchCharacteristic(
      hap,
      accessory,
      ServiceIds.permission,
      `${room.name} Lighting Permission`,
    );
    blockWrites(hap, this.permission);

    this.override = this.optionalSwitch(
      room.manualOverrideEnabled,
      ServiceIds.override,
      `${room.name} Manual Override`,
    );
    this.override?.onSet((value) => {
      this.writingOverride = true;
      try {
        coordinator.setOverride(room.id, value === true);
      } finally {
        this.writingOverride = false;
      }
    });

    this.optionalSwitch(
      room.lightingFeedbackEnabled,
      ServiceIds.lighting,
      `${room.name} Lighting Feedback`,
    )
      ?.updateValue(false)
      .onSet((value) => coordinator.observeLighting(room.id, value === true));
    this.publish(coordinator.getRoom(room.id));
  }

  publish(current: RoomSnapshot, previous?: RoomSnapshot): void {
    if (current.occupancy !== previous?.occupancy) {
      const inactive = previous ? 'fault' : 'startup';
      publishOccupancy(
        this.hap,
        this.sensor,
        current.occupancy === 'unknown' ? inactive : current.occupancy,
      );
    }
    if (current.permission !== previous?.permission)
      this.permission.updateValue(current.permission);
    if (!previous || current.overrideUntil !== previous.overrideUntil) {
      if (!this.writingOverride) this.override?.updateValue(current.overrideUntil !== undefined);
      if (current.overrideUntil === undefined) delete this.accessory.context.overrideUntil;
      else this.accessory.context.overrideUntil = current.overrideUntil;
    }
  }

  private optionalSwitch(enabled: boolean, id: string, name: string): Characteristic | undefined {
    if (enabled) return switchCharacteristic(this.hap, this.accessory, id, name);
    const existing = this.accessory.getServiceById(this.hap.Service.Switch, id);
    if (existing) this.accessory.removeService(existing);
    return undefined;
  }
}
