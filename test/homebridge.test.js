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

function bridge({ rooms = [defaultRoom], cache = [], clock = new FakeClock(), hap = true } = {}) {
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
    platform = new Platform(log, { platform: PLATFORM_NAME, rooms }, api, clock);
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

test('registers actual HAP services and publishes a single permission edge on stable vacancy', async () => {
  const { clock, registered, control, sensor, api, HAPStatus } = bridge();
  assert.equal(registered.length, 2);
  const { OccupancyDetected, StatusFault } = api.hap.Characteristic;
  const occupancy = sensor('Kitchen').getCharacteristic(OccupancyDetected);
  const fault = sensor('Kitchen').getCharacteristic(StatusFault);
  const input = control('Kitchen', ServiceIds.input);
  const permission = control('Kitchen', ServiceIds.permission);
  const edges = [];
  permission.on('change', ({ oldValue, newValue }) => {
    if (oldValue !== newValue) edges.push(newValue);
  });
  assert.deepEqual(occupancy.props.perms.sort(), ['ev', 'pr']);
  assert.equal(fault.value, StatusFault.GENERAL_FAULT);
  await assert.rejects(
    occupancy.handleGetRequest(),
    (status) => status === HAPStatus.SERVICE_COMMUNICATION_FAILURE,
  );
  assert.equal(await permission.handleGetRequest(), false);

  await input.handleSetRequest(1, {});
  assert.equal(await occupancy.handleGetRequest(), OccupancyDetected.OCCUPANCY_DETECTED);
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
  const { OccupancyDetected } = second.api.hap.Characteristic;
  await assert.rejects(
    second.sensor('Cuisine').getCharacteristic(OccupancyDetected).handleGetRequest(),
    (status) => status === second.HAPStatus.SERVICE_COMMUNICATION_FAILURE,
  );
  second.clock.advance(900_000);
  assert.equal(await second.control('Cuisine', ServiceIds.override).handleGetRequest(), false);
  assert.equal(await second.control('Cuisine', ServiceIds.permission).handleGetRequest(), false);

  const fresh = bridge({ cache: staleCache, rooms: [defaultRoom] });
  assert.equal(await fresh.control('Kitchen', ServiceIds.permission).handleGetRequest(), false);
  fresh.clock.advance(10_000);
  assert.equal(await fresh.control('Kitchen', ServiceIds.permission).handleGetRequest(), false);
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
  const { clock, control, logs } = bridge({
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
  assert.equal(await kitchen.handleGetRequest(), false);
  assert.equal(await office.handleGetRequest(), false);
  assert.equal(clock.timers.size, 0);
  await control('Office', ServiceIds.input).handleSetRequest(true);
  await control('Office', ServiceIds.input).handleSetRequest(false);
  clock.advance(4000);
  assert.equal(await office.handleGetRequest(), false);
});
