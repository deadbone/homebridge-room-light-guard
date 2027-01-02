import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL, URL } from 'node:url';
import initialize from '../dist/index.js';
import { PLATFORM_NAME, PLUGIN_NAME, ServiceIds } from '../dist/settings.js';
import { FakeClock } from './helpers/fake-clock.js';

const homebridgeEntry = pathToFileURL(createRequire(import.meta.url).resolve('homebridge'));
const { HomebridgeAPI } = await import(new URL('./api.js', homebridgeEntry).href);
const defaultRoom = { id: 'kitchen', name: 'Kitchen', absenceDelaySeconds: 3, debounceSeconds: 1 };

function bridge({
  rooms = [defaultRoom],
  cache = [],
  clock = new FakeClock(),
  hap = true,
  awayModeEnabled = false,
} = {}) {
  const logs = [];
  const log = (message) => logs.push(message);
  log.info = log.warn = log.error = log;
  const api = new HomebridgeAPI();
  api._setHapEnabled(hap);
  const registered = [];
  const removed = [];
  const updated = [];
  const { Service, Characteristic, HAPStatus } = api.hap;
  let platform;
  api.on('registerPlatform', (alias, Platform, plugin) => {
    assert.equal(alias, PLATFORM_NAME);
    assert.equal(plugin, PLUGIN_NAME);
    platform = new Platform(log, { platform: PLATFORM_NAME, rooms, awayModeEnabled }, api, clock);
  });
  api.on('registerPlatformAccessories', (accessories) => registered.push(...accessories));
  api.on('unregisterPlatformAccessories', (accessories) => removed.push(...accessories));
  api.on('updatePlatformAccessories', (accessories) => updated.push(...accessories));
  initialize(api);

  const restored = cache.map((item) => api.platformAccessory.deserialize(item));
  for (const accessory of restored) platform.configureAccessory(accessory);
  api.signalFinished();

  function accessory(name) {
    return [...registered, ...restored].find((item) => item.displayName === name);
  }

  function control(name, id) {
    return accessory(name)
      ?.getServiceById(Service.Switch, id)
      ?.getCharacteristic(Characteristic.On);
  }

  return {
    api,
    logs,
    clock,
    registered,
    removed,
    updated,
    accessory,
    control,
    HAPStatus,
    sensor: (name) => accessory(name).getServiceById(Service.OccupancySensor, ServiceIds.status),
    save: () =>
      JSON.parse(JSON.stringify(registered.map((item) => api.platformAccessory.serialize(item)))),
  };
}

test('exposes distinct HomeKit service names on new and previously cached accessories', async () => {
  const rooms = [{ ...defaultRoom, name: 'GuardCuisine', lightingFeedbackEnabled: true }];
  const first = bridge({ rooms });
  const { ConfiguredName, Name } = first.api.hap.Characteristic;
  const labels = new Map([
    [ServiceIds.input, 'GuardCuisine Occupancy Input'],
    [ServiceIds.permission, 'GuardCuisine Lighting Permission'],
    [ServiceIds.override, 'GuardCuisine Manual Override'],
    [ServiceIds.lighting, 'GuardCuisine Lighting Feedback'],
    [ServiceIds.status, 'GuardCuisine Occupancy Status'],
    [ServiceIds.coordination, 'Global Coordination'],
  ]);
  for (const app of [first, bridge({ rooms, cache: first.save() })]) {
    for (const [id, label] of labels) {
      const owner = id === ServiceIds.coordination ? 'Global Coordination' : 'GuardCuisine';
      const accessory = app.accessory(owner);
      assert.equal(accessory.UUID, first.accessory(owner).UUID);
      const services = accessory.services.filter((service) => service.subtype === id);
      assert.equal(services.length, 1);
      const [service] = services;
      assert.equal(service.displayName, label);
      assert.equal(service.getCharacteristic(Name).value, label);
      assert.ok(service.testCharacteristic(ConfiguredName), label);
      assert.equal(await service.getCharacteristic(ConfiguredName).handleGetRequest(), label);
    }
  }
});

test('upgrades a cache without configured names, then preserves custom labels on rename', async () => {
  const first = bridge();
  const { ConfiguredName, Name } = first.api.hap.Characteristic;
  const { Switch } = first.api.hap.Service;
  const kitchen = first.accessory('Kitchen');
  for (const service of kitchen.services) {
    if (service.testCharacteristic(ConfiguredName)) {
      service.removeCharacteristic(service.getCharacteristic(ConfiguredName));
    }
  }
  const upgraded = bridge({ cache: first.save() });
  assert.deepEqual(upgraded.registered, []);
  const restored = upgraded.accessory('Kitchen');
  assert.equal(restored.UUID, kitchen.UUID);
  const input = restored.getServiceById(Switch, ServiceIds.input);
  assert.ok(input.testCharacteristic(ConfiguredName));
  assert.equal(input.getCharacteristic(ConfiguredName).value, 'Kitchen Occupancy Input');
  await input.getCharacteristic(ConfiguredName).handleSetRequest('Présence cuisine', {});
  const renamed = bridge({
    rooms: [{ ...defaultRoom, name: 'Cuisine' }],
    cache: [upgraded.api.platformAccessory.serialize(restored)],
  });
  const room = renamed.accessory('Cuisine');
  const renamedInput = room.getServiceById(Switch, ServiceIds.input);
  assert.equal(renamedInput.getCharacteristic(Name).value, 'Cuisine Occupancy Input');
  assert.equal(renamedInput.getCharacteristic(ConfiguredName).value, 'Présence cuisine');
  const permission = room.getServiceById(Switch, ServiceIds.permission);
  assert.equal(permission.displayName, 'Cuisine Lighting Permission');
  assert.equal(permission.getCharacteristic(ConfiguredName).value, permission.displayName);
});

test('waits without a fault until the first OFF report passes debounce', async () => {
  const { api, clock, control, sensor } = bridge();
  const { StatusActive, StatusFault, OccupancyDetected } = api.hap.Characteristic;
  const status = sensor('Kitchen');
  assert.ok(status.testCharacteristic(StatusActive));
  const active = status.getCharacteristic(StatusActive);
  const fault = status.getCharacteristic(StatusFault);
  const input = control('Kitchen', ServiceIds.input);
  assert.equal(input.value, false);
  clock.advance(100_000);
  assert.equal(await active.handleGetRequest(), false);
  assert.equal(fault.value, StatusFault.NO_FAULT);
  assert.equal(control('Kitchen', ServiceIds.permission).value, false);
  await input.handleSetRequest(false, {});
  clock.advance(999);
  assert.equal(active.value, false);
  assert.equal(fault.value, StatusFault.NO_FAULT);
  clock.advance(1);
  assert.equal(active.value, true);
  assert.equal(fault.value, StatusFault.NO_FAULT);
  assert.equal(
    await status.getCharacteristic(OccupancyDetected).handleGetRequest(),
    OccupancyDetected.OCCUPANCY_NOT_DETECTED,
  );
  assert.equal(control('Kitchen', ServiceIds.permission).value, false);
});

test('registers actual HAP services and publishes a single permission edge on stable vacancy', async () => {
  const { clock, registered, control, sensor, api } = bridge();
  assert.equal(registered.length, 2);
  const { OccupancyDetected, StatusActive, StatusFault } = api.hap.Characteristic;
  const occupancy = sensor('Kitchen').getCharacteristic(OccupancyDetected);
  const active = sensor('Kitchen').getCharacteristic(StatusActive);
  const fault = sensor('Kitchen').getCharacteristic(StatusFault);
  const input = control('Kitchen', ServiceIds.input);
  const permission = control('Kitchen', ServiceIds.permission);
  const edges = [];
  permission.on('change', ({ oldValue, newValue }) => {
    if (oldValue !== newValue) edges.push(newValue);
  });
  assert.deepEqual(occupancy.props.perms.sort(), ['ev', 'pr']);
  assert.equal(active.value, false);
  assert.equal(fault.value, StatusFault.NO_FAULT);
  await assert.doesNotReject(occupancy.handleGetRequest());
  assert.equal(await permission.handleGetRequest(), false);

  await input.handleSetRequest(1, {});
  assert.equal(await occupancy.handleGetRequest(), OccupancyDetected.OCCUPANCY_DETECTED);
  assert.equal(active.value, true);
  assert.equal(fault.value, StatusFault.NO_FAULT);
  await input.handleSetRequest(false, {});
  clock.advance(3999);
  assert.equal(await permission.handleGetRequest(), false);
  assert.equal(await occupancy.handleGetRequest(), OccupancyDetected.OCCUPANCY_NOT_DETECTED);
  clock.advance(1);
  assert.equal(await permission.handleGetRequest(), true);
  await input.handleSetRequest(false, {});
  clock.advance(8000);
  assert.deepEqual(edges, [true]);
  await input.handleSetRequest(true, {});
  assert.deepEqual(edges, [true, false]);
  api.signalShutdown();
});

test('an expired report still faults, blocks shutoff and recovers on fresh presence', async () => {
  const { api, clock, control, sensor, HAPStatus } = bridge({
    rooms: [{ ...defaultRoom, maxInputAgeSeconds: 5 }],
  });
  const { OccupancyDetected, StatusActive, StatusFault } = api.hap.Characteristic;
  const status = sensor('Kitchen');
  const occupancy = status.getCharacteristic(OccupancyDetected);
  const fault = status.getCharacteristic(StatusFault);
  const active = status.getCharacteristic(StatusActive);
  const input = control('Kitchen', ServiceIds.input);
  const permission = control('Kitchen', ServiceIds.permission);
  clock.advance(10_000);
  assert.equal(fault.value, StatusFault.NO_FAULT);
  await input.handleSetRequest(false, {});
  clock.advance(4000);
  assert.equal(permission.value, true);
  clock.advance(1000);
  assert.equal(permission.value, false);
  assert.equal(active.value, false);
  assert.equal(fault.value, StatusFault.GENERAL_FAULT);
  await assert.rejects(
    occupancy.handleGetRequest(),
    (code) => code === HAPStatus.SERVICE_COMMUNICATION_FAILURE,
  );
  await input.handleSetRequest(true, {});
  assert.equal(active.value, true);
  assert.equal(fault.value, StatusFault.NO_FAULT);
  assert.equal(await occupancy.handleGetRequest(), OccupancyDetected.OCCUPANCY_DETECTED);
  assert.equal(permission.value, false);
});

test('rejects writes to permission and still serves the authoritative value afterwards', async () => {
  const { control, clock, HAPStatus } = bridge();
  const permission = control('Kitchen', ServiceIds.permission);
  const input = control('Kitchen', ServiceIds.input);
  const readOnly = (status) => status === HAPStatus.READ_ONLY_CHARACTERISTIC;
  await assert.rejects(permission.handleSetRequest(true, {}), readOnly);
  assert.equal(await permission.handleGetRequest(), false);
  await input.handleSetRequest(false, {});
  clock.advance(4000);
  await assert.rejects(permission.handleSetRequest(false, {}), readOnly);
  assert.equal(await permission.handleGetRequest(), true);
});

test('restores controls using the Homebridge cache, preserves UUID on rename and forgets occupancy', async () => {
  const first = bridge({ rooms: [defaultRoom, { id: 'office', name: 'Office' }] });
  const old = first.accessory('Kitchen');
  await first.control('Kitchen', ServiceIds.input).handleSetRequest(false);
  first.clock.advance(4000);
  assert.equal(await first.control('Kitchen', ServiceIds.permission).handleGetRequest(), true);
  // A cached asserted output must be cleared even if Homebridge stops without revoking it.
  const staleCache = first.save();
  await first.control('Global Coordination', ServiceIds.coordination).handleSetRequest(false);
  await first.control('Kitchen', ServiceIds.override).handleSetRequest(true);
  assert.equal(first.updated.length, 2);
  const cache = first.save();
  first.api.signalShutdown();
  assert.equal(first.clock.timers.size, 0);

  const second = bridge({
    rooms: [{ ...defaultRoom, name: 'Cuisine' }],
    cache,
    clock: first.clock,
  });
  assert.equal(second.accessory('Cuisine').UUID, old.UUID);
  assert.deepEqual(second.registered, []);
  assert.deepEqual(
    second.removed.map(({ displayName }) => displayName),
    ['Office'],
  );
  assert.equal(
    await second.control('Global Coordination', ServiceIds.coordination).handleGetRequest(),
    false,
  );
  assert.equal(await second.control('Cuisine', ServiceIds.override).handleGetRequest(), true);
  assert.equal(await second.control('Cuisine', ServiceIds.permission).handleGetRequest(), false);
  const { OccupancyDetected, StatusActive, StatusFault } = second.api.hap.Characteristic;
  const status = second.sensor('Cuisine');
  assert.equal(status.getCharacteristic(StatusActive).value, false);
  assert.equal(status.getCharacteristic(StatusFault).value, StatusFault.NO_FAULT);
  await assert.doesNotReject(status.getCharacteristic(OccupancyDetected).handleGetRequest());
  second.clock.advance(900_000);
  assert.equal(await second.control('Cuisine', ServiceIds.override).handleGetRequest(), false);
  assert.equal(await second.control('Cuisine', ServiceIds.permission).handleGetRequest(), false);

  const fresh = bridge({ cache: staleCache, rooms: [defaultRoom] });
  assert.equal(await fresh.control('Kitchen', ServiceIds.permission).handleGetRequest(), false);
  fresh.clock.advance(10_000);
  assert.equal(await fresh.control('Kitchen', ServiceIds.permission).handleGetRequest(), false);
});

test('upgrading a cache with the old startup fault clears it before the first report', async () => {
  const first = bridge();
  const { OccupancyDetected, StatusActive, StatusFault } = first.api.hap.Characteristic;
  const legacy = first.sensor('Kitchen');
  legacy.removeCharacteristic(legacy.getCharacteristic(StatusActive));
  legacy.updateCharacteristic(StatusFault, StatusFault.GENERAL_FAULT);
  const second = bridge({ cache: first.save() });
  const sensor = second.sensor('Kitchen');
  assert.ok(sensor.testCharacteristic(StatusActive));
  assert.equal(sensor.getCharacteristic(StatusActive).value, false);
  assert.equal(sensor.getCharacteristic(StatusFault).value, StatusFault.NO_FAULT);
  await assert.doesNotReject(sensor.getCharacteristic(OccupancyDetected).handleGetRequest());
  assert.equal(second.control('Kitchen', ServiceIds.permission).value, false);
});

test('a restart keeps a cached detection inactive without synthesizing a vacancy', async () => {
  const first = bridge();
  const { OccupancyDetected, StatusActive, StatusFault } = first.api.hap.Characteristic;
  await first.control('Kitchen', ServiceIds.input).handleSetRequest(true, {});
  const second = bridge({ cache: first.save() });
  const status = second.sensor('Kitchen');
  assert.equal(status.getCharacteristic(StatusActive).value, false);
  assert.equal(status.getCharacteristic(StatusFault).value, StatusFault.NO_FAULT);
  assert.equal(
    await status.getCharacteristic(OccupancyDetected).handleGetRequest(),
    OccupancyDetected.OCCUPANCY_DETECTED,
  );
  second.clock.advance(100_000);
  assert.equal(second.control('Kitchen', ServiceIds.permission).value, false);
  await second.control('Kitchen', ServiceIds.input).handleSetRequest(true, {});
  assert.equal(status.getCharacteristic(StatusActive).value, true);
});

test('optional switches follow configuration and lighting feedback never drives permission', async () => {
  const first = bridge({ rooms: [{ ...defaultRoom, lightingFeedbackEnabled: true }] });
  const feedback = first.control('Kitchen', ServiceIds.lighting);
  await feedback.handleSetRequest(true);
  first.clock.advance(100_000);
  assert.equal(await first.control('Kitchen', ServiceIds.permission).handleGetRequest(), false);
  const second = bridge({
    rooms: [{ ...defaultRoom, manualOverrideEnabled: false }],
    cache: first.save(),
  });
  assert.equal(second.control('Kitchen', ServiceIds.lighting), undefined);
  assert.equal(second.control('Kitchen', ServiceIds.override), undefined);
});

test('invalid configuration protects cached permission without removing HomeKit identities', async () => {
  const first = bridge();
  await first.control('Kitchen', ServiceIds.input).handleSetRequest(false);
  first.clock.advance(4000);
  assert.equal(first.control('Kitchen', ServiceIds.permission).value, true);

  const second = bridge({ cache: first.save(), rooms: [defaultRoom, defaultRoom] });
  assert.deepEqual(second.removed, []);
  assert.deepEqual(second.registered, []);
  assert.match(second.logs.join('\n'), /Invalid configuration.*duplicate ID/);
  const { StatusActive, StatusFault } = second.api.hap.Characteristic;
  assert.equal(second.sensor('Kitchen').getCharacteristic(StatusActive).value, false);
  assert.equal(
    second.sensor('Kitchen').getCharacteristic(StatusFault).value,
    StatusFault.GENERAL_FAULT,
  );
  assert.equal(await second.control('Kitchen', ServiceIds.permission).handleGetRequest(), false);
  await assert.rejects(
    second.control('Kitchen', ServiceIds.permission).handleSetRequest(true),
    (status) => status === second.HAPStatus.READ_ONLY_CHARACTERISTIC,
  );
});

test('handles a bridge with HAP disabled without publishing accessories', () => {
  const setup = bridge({ hap: false });
  assert.deepEqual(setup.registered, []);
  assert.match(setup.logs.join('\n'), /requires bridged HAP/);
});

test('leaves the platform inactive and clears old accessories when no rooms are configured', () => {
  const { registered, clock, logs } = bridge({ rooms: [] });
  assert.deepEqual(registered, []);
  assert.equal(clock.timers.size, 0);
  assert.match(logs.join('\n'), /No rooms configured/);

  const configured = bridge();
  const cleared = bridge({ rooms: [], cache: configured.save() });
  assert.deepEqual(cleared.registered, []);
  assert.deepEqual(
    cleared.removed.map(({ displayName }) => displayName),
    ['Global Coordination', 'Kitchen'],
  );
  assert.equal(cleared.clock.timers.size, 0);
});

test('logs a timed publication failure and blocks further shutoff permissions', async () => {
  const { api, clock, control, logs, sensor } = bridge({
    rooms: [defaultRoom, { ...defaultRoom, id: 'office', name: 'Office' }],
  });
  const kitchen = control('Kitchen', ServiceIds.permission);
  const office = control('Office', ServiceIds.permission);
  kitchen.on('change', ({ newValue }) => {
    if (newValue === true) throw new Error('Test publication failure');
  });
  await control('Kitchen', ServiceIds.input).handleSetRequest(false);
  await control('Office', ServiceIds.input).handleSetRequest(false);

  clock.advance(4000);

  assert.match(logs.join('\n'), /Unable to update room state.*Test publication failure/);
  const { StatusActive, StatusFault } = api.hap.Characteristic;
  assert.equal(sensor('Office').getCharacteristic(StatusActive).value, false);
  assert.equal(sensor('Office').getCharacteristic(StatusFault).value, StatusFault.GENERAL_FAULT);
  assert.equal(await kitchen.handleGetRequest(), false);
  assert.equal(await office.handleGetRequest(), false);
  assert.equal(clock.timers.size, 0);
  for (const switchControl of [
    control('Office', ServiceIds.input),
    control('Office', ServiceIds.override),
    control('Global Coordination', ServiceIds.coordination),
  ]) {
    await assert.rejects(
      switchControl.handleSetRequest(true, {}),
      (code) => code === api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE,
    );
  }
  clock.advance(4000);
  assert.equal(await office.handleGetRequest(), false);
});

test('permission reads reject stale absence before a delayed timeout callback', async () => {
  const { clock, control } = bridge({ rooms: [{ ...defaultRoom, maxInputAgeSeconds: 5 }] });
  const permission = control('Kitchen', ServiceIds.permission);
  await control('Kitchen', ServiceIds.input).handleSetRequest(false, {});
  clock.advance(4000);
  assert.equal(await permission.handleGetRequest({}), true);
  clock.elapseWithoutCallbacks(1000);
  assert.equal(await permission.handleGetRequest({}), false);
  clock.advance(0);
  assert.equal(await permission.handleGetRequest({}), false);
});

test('Away Mode reuses the global accessory, starts OFF and can be removed', async () => {
  const rooms = [
    { ...defaultRoom, strategy: 'related-presence', relatedRoomIds: ['office'] },
    { id: 'office', name: 'Office' },
  ];
  const first = bridge({ rooms, awayModeEnabled: true });
  const global = 'Global Coordination';
  const away = first.control(global, ServiceIds.away);
  const permission = first.control('Kitchen', ServiceIds.permission);
  assert.equal(first.registered.length, 3);
  assert.equal(await away.handleGetRequest(), false);
  await first.control('Kitchen', ServiceIds.input).handleSetRequest(false, {});
  first.clock.advance(5000);
  assert.equal(await permission.handleGetRequest(), false);
  await away.handleSetRequest(true, {});
  assert.equal(await permission.handleGetRequest(), true);
  const cache = first.save();
  const restored = bridge({ rooms, cache, awayModeEnabled: true });
  assert.equal(await restored.control(global, ServiceIds.away).handleGetRequest(), false);
  assert.equal(restored.accessory(global).UUID, first.accessory(global).UUID);
  const disabled = bridge({ rooms, cache });
  assert.equal(disabled.control(global, ServiceIds.away), undefined);
  assert.equal(disabled.accessory(global).UUID, first.accessory(global).UUID);
});

test('relighting uses the visible manual override and restores its deadline on restart', async () => {
  const rooms = [{ ...defaultRoom, lightingFeedbackEnabled: true, protectRelighting: true }];
  const b = bridge({ rooms });
  const report = b.control('Kitchen', ServiceIds.lighting);
  await b.control('Kitchen', ServiceIds.input).handleSetRequest(false, {});
  await report.handleSetRequest(false, {});
  b.clock.advance(2000);
  await report.handleSetRequest(true, {});
  assert.equal(await b.control('Kitchen', ServiceIds.override).handleGetRequest(), true);
  assert.equal(b.accessory('Kitchen').context.overrideUntil, 902000);
  const next = bridge({ rooms, cache: b.save(), clock: b.clock });
  const hold = next.control('Kitchen', ServiceIds.override);
  assert.equal(await hold.handleGetRequest(), true);
  await hold.handleSetRequest(false, {});
  assert.equal(next.accessory('Kitchen').context.overrideUntil, undefined);
});

test('a write that causes a publication failure also fails, including subsequent cached controls', async () => {
  const b = bridge({
    awayModeEnabled: true,
    rooms: [{ ...defaultRoom, lightingFeedbackEnabled: true }],
  });
  const failure = (code) => code === b.HAPStatus.SERVICE_COMMUNICATION_FAILURE;
  const override = b.control('Kitchen', ServiceIds.override);
  await b.control('Kitchen', ServiceIds.input).handleSetRequest(false, {});
  b.clock.advance(4000);
  b.control('Kitchen', ServiceIds.permission).on('change', ({ oldValue, newValue }) => {
    if (oldValue && !newValue) throw new Error('test failure');
  });
  await assert.rejects(override.handleSetRequest(true, {}), failure);
  assert.equal(override.value, false);
  await assert.rejects(
    b.control('Kitchen', ServiceIds.lighting).handleSetRequest(true, {}),
    failure,
  );
  await assert.rejects(
    b.control('Global Coordination', ServiceIds.away).handleSetRequest(true, {}),
    failure,
  );
  const invalid = bridge({ rooms: [defaultRoom, defaultRoom], cache: b.save() });
  await assert.rejects(
    invalid.control('Kitchen', ServiceIds.override).handleSetRequest(true, {}),
    failure,
  );
  await assert.rejects(
    invalid.control('Global Coordination', ServiceIds.coordination).handleSetRequest(false, {}),
    failure,
  );
});
