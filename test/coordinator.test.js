import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig } from '../dist/config.js';
import { Coordinator } from '../dist/coordinator.js';
import { FakeClock } from './helpers/fake-clock.js';

function room(id, settings = {}) {
  return { id, name: id, absenceDelaySeconds: 5, debounceSeconds: 1, ...settings };
}

function fixture(rooms = [room('a')], clock = new FakeClock(), initial, awayModeEnabled = false) {
  const changes = [];
  const coordinator = new Coordinator(
    parseConfig({ rooms, awayModeEnabled }),
    clock,
    (change) => changes.push(change),
    initial,
  );
  return {
    clock,
    changes,
    coordinator,
    input: (id, occupied) => coordinator.observeOccupancy(id, occupied),
    state: (id = 'a') => coordinator.getRoom(id),
    granted: () =>
      changes.flatMap(({ rooms }) =>
        rooms
          .filter(({ previous, current }) => !previous.permission && current.permission)
          .map(({ current }) => current.id),
      ),
  };
}

test('starts unknown and protects one occupied room until an explicit stable absence', () => {
  const { clock, changes, input, state, granted } = fixture();
  assert.equal(state().occupancy, 'unknown');
  clock.advance(60_000);
  assert.deepEqual(changes, []);
  input('a', true);
  clock.advance(60_000);
  assert.equal(state().occupancy, 'occupied');
  assert.equal(state().permission, false);
  input('a', false);
  clock.advance(999);
  assert.equal(state().occupancy, 'occupied');
  clock.advance(1);
  assert.equal(state().occupancy, 'vacant');
  clock.advance(4999);
  assert.equal(state().permission, false);
  clock.advance(1);
  assert.deepEqual(granted(), ['a']);
});

test('protects two occupied rooms and only grants the one explicitly vacated', () => {
  const { clock, input, state, granted } = fixture([room('a'), room('b', { priority: 100 })]);
  input('a', true);
  input('b', true);
  clock.advance(60_000);
  assert.deepEqual(granted(), []);
  input('a', false);
  clock.advance(6000);
  assert.deepEqual(granted(), ['a']);
  assert.equal(state('b').occupancy, 'occupied');
  assert.equal(state('b').permission, false);
});

test('a related room can confirm a move after the full absence delay', () => {
  const { clock, input, state, granted } = fixture([
    room('a', { strategy: 'related-presence', relatedRoomIds: ['b'] }),
    room('b'),
    room('c'),
  ]);
  input('a', true);
  input('a', false);
  input('c', true);
  clock.advance(6000);
  assert.deepEqual(granted(), []);
  input('b', true);
  assert.deepEqual(granted(), ['a']);
  assert.equal(state('b').permission, false);
  assert.equal(state('c').permission, false);
});

test('remembers a brief related presence during a fast move across three rooms', () => {
  const { clock, input, granted } = fixture([
    room('a', { strategy: 'related-presence', relatedRoomIds: ['b'] }),
    room('b', { strategy: 'related-presence', relatedRoomIds: ['c'] }),
    room('c'),
  ]);
  input('a', true);
  input('a', false);
  clock.advance(100);
  input('b', true);
  clock.advance(100);
  input('b', false);
  input('c', true);
  clock.advance(5799);
  assert.deepEqual(granted(), []);
  clock.advance(201);
  assert.deepEqual(granted(), ['a', 'b']);
});

test('returning presence cancels a pending shutoff, including an overdue callback', () => {
  const { clock, input, state, granted } = fixture();
  input('a', true);
  input('a', false);
  clock.advance(1500);
  clock.elapseWithoutCallbacks(5000);
  input('a', true);
  clock.advance(8000);
  assert.equal(state().occupancy, 'occupied');
  assert.deepEqual(granted(), []);
  assert.equal(clock.timers.size, 0);
});

test('manual override does not extend on a duplicate, then allows a fresh full delay', () => {
  const { clock, coordinator, input, state, granted } = fixture([
    room('a', { manualOverrideSeconds: 8 }),
  ]);
  input('a', true);
  input('a', false);
  clock.advance(1000);
  coordinator.setOverride('a', true);
  assert.equal(state().overrideUntil, 9000);
  clock.advance(5000);
  coordinator.setOverride('a', true);
  assert.equal(state().overrideUntil, 9000);
  clock.advance(3000);
  assert.equal(state().overrideUntil, undefined);
  clock.advance(4999);
  assert.deepEqual(granted(), []);
  clock.advance(1);
  assert.deepEqual(granted(), ['a']);
  coordinator.setOverride('a', true);
  assert.equal(state().permission, false);
  coordinator.setOverride('a', false);
  clock.advance(30_000);
  assert.deepEqual(granted(), ['a']);
});

test('global disable blocks all strategies and re-enabling does not repeat a prior grant', () => {
  const { clock, coordinator, input, state, granted } = fixture([room('a'), room('b')]);
  input('a', false);
  clock.advance(6000);
  input('b', false);
  coordinator.setCoordination(false);
  assert.equal(state().permission, false);
  clock.advance(20_000);
  assert.deepEqual(granted(), ['a']);
  coordinator.setCoordination(true);
  clock.advance(4999);
  assert.deepEqual(granted(), ['a']);
  clock.advance(1);
  assert.deepEqual(granted(), ['a', 'b']);
});

test('debounces contradictory writes and deduplicates repeated occupancy and authorizations', () => {
  const { clock, input, state, changes, granted } = fixture();
  input('a', true);
  input('a', false);
  clock.advance(200);
  input('a', false);
  clock.advance(200);
  input('a', true);
  assert.equal(changes.length, 1);
  clock.advance(6000);
  assert.equal(state().permission, false);
  input('a', false);
  clock.advance(5500);
  input('a', false);
  clock.advance(500);
  input('a', false);
  clock.advance(6000);
  assert.deepEqual(granted(), ['a']);
  input('a', true);
  input('a', false);
  clock.advance(6000);
  assert.deepEqual(granted(), ['a', 'a']);
});

test('restart during a delay forgets occupancy and keeps the manual controls', () => {
  const clock = new FakeClock();
  const rooms = [room('a'), room('b')];
  const first = fixture(rooms, clock);
  first.input('a', false);
  first.coordinator.setOverride('b', true);
  clock.advance(3000);
  const hold = first.state('b').overrideUntil;
  first.coordinator.stop();
  assert.equal(clock.timers.size, 0);
  const second = fixture(rooms, clock, { enabled: false, overrides: new Map([['b', hold]]) });
  clock.advance(6000);
  assert.deepEqual(first.granted(), []);
  assert.deepEqual(second.granted(), []);
  assert.equal(second.state().occupancy, 'unknown');
  assert.equal(second.state('b').overrideUntil, hold);
  second.coordinator.setCoordination(true);
  clock.advance(6000);
  assert.deepEqual(second.granted(), []);
  second.input('a', false);
  clock.advance(6000);
  assert.deepEqual(second.granted(), ['a']);
});

test('a source that stops refreshing expires to unknown without granting permission', () => {
  const { clock, input, state, granted } = fixture([room('a', { maxInputAgeSeconds: 8 })]);
  input('a', true);
  clock.advance(7000);
  input('a', true);
  clock.advance(7999);
  assert.equal(state().occupancy, 'occupied');
  clock.advance(1);
  assert.equal(state().occupancy, 'unknown');
  assert.deepEqual(granted(), []);
});

test('expires stale absence before granting if the event loop misses the deadline', () => {
  const { clock, input, state, granted } = fixture([room('a', { maxInputAgeSeconds: 8 })]);
  input('a', false);
  clock.elapseWithoutCallbacks(8000);
  clock.advance(0);
  assert.equal(state().occupancy, 'unknown');
  assert.deepEqual(granted(), []);
});

test('a stale vacancy withdraws an existing permission', () => {
  const { clock, input, state, granted } = fixture([room('a', { maxInputAgeSeconds: 8 })]);
  input('a', false);
  clock.advance(6000);
  assert.equal(state().permission, true);
  clock.advance(2000);
  assert.equal(state().occupancy, 'unknown');
  assert.equal(state().permission, false);
  assert.deepEqual(granted(), ['a']);
});

test('an edge-only source stays protected when its last report was presence', () => {
  const { clock, input, state, granted } = fixture();
  input('a', true);
  clock.advance(10_000_000);
  assert.equal(state().occupancy, 'occupied');
  assert.deepEqual(granted(), []);
});

test('simultaneous permissions follow priority with a stable ID tie-break and one timer', () => {
  const { clock, input, granted } = fixture([
    room('z', { priority: 7 }),
    room('a'),
    room('b', { priority: 7 }),
  ]);
  input('z', false);
  input('a', false);
  input('b', false);
  assert.equal(clock.timers.size, 1);
  clock.advance(6000);
  assert.deepEqual(granted(), ['b', 'z', 'a']);
  assert.equal(clock.timers.size, 0);
});

test('feedback changes reported lamp state without starting or renewing a vacancy', () => {
  const { clock, coordinator, input, state, granted } = fixture([
    room('a', { lightingFeedbackEnabled: true }),
  ]);
  assert.equal(state().lighting, 'unknown');
  coordinator.observeLighting('a', true);
  assert.equal(state().lighting, 'on');
  clock.advance(6000);
  assert.deepEqual(granted(), []);
  input('a', false);
  clock.advance(6000);
  coordinator.observeLighting('a', false);
  coordinator.observeLighting('a', true);
  clock.advance(6000);
  assert.deepEqual(granted(), ['a']);
});

const linked = [
  room('a', {
    strategy: 'related-presence',
    relatedRoomIds: ['b'],
    relatedPresenceWindowSeconds: 3,
  }),
  room('b'),
];

test('the first OFF opens one linked window, even across repeated OFF reports', () => {
  const { clock, input, granted } = fixture(linked);
  input('a', false);
  clock.advance(2500);
  input('a', false);
  clock.advance(500);
  input('b', true);
  clock.advance(3600_000);
  assert.deepEqual(granted(), []);
  input('a', true);
  input('a', false);
  clock.advance(6000);
  assert.deepEqual(granted(), ['a']);
});

test('evidence received inside the window survives a longer absence countdown', () => {
  const { clock, input, granted } = fixture(linked);
  input('a', false);
  clock.advance(2999);
  input('b', true);
  input('b', false);
  clock.advance(3000);
  assert.deepEqual(granted(), []);
  clock.advance(1);
  assert.deepEqual(granted(), ['a']);
});

test('away mode is opt-in and never replaces an occupancy reading, a delay or an override', () => {
  const disabled = fixture(linked);
  disabled.coordinator.setAway(true);
  disabled.input('a', false);
  disabled.clock.advance(6000);
  assert.deepEqual(disabled.granted(), []);
  const { clock, input, granted, coordinator, state } = fixture(
    linked,
    new FakeClock(),
    undefined,
    true,
  );
  coordinator.setAway(true);
  clock.advance(6000);
  input('a', true);
  clock.advance(6000);
  assert.deepEqual(granted(), []);
  coordinator.setOverride('a', true);
  input('a', false);
  clock.advance(6000);
  coordinator.setCoordination(false);
  coordinator.setOverride('a', false);
  clock.advance(6000);
  coordinator.setCoordination(true);
  clock.advance(4999);
  assert.deepEqual(granted(), []);
  clock.advance(1);
  assert.deepEqual(granted(), ['a']);
  coordinator.setAway(false);
  assert.equal(state().permission, false);
  coordinator.setAway(true);
  assert.deepEqual(granted(), ['a']);
});

test('ending away mode before the deadline leaves no linked evidence', () => {
  const { clock, input, granted, coordinator } = fixture(linked, new FakeClock(), undefined, true);
  input('a', false);
  coordinator.setAway(true);
  clock.advance(5999);
  coordinator.setAway(false);
  clock.advance(10000);
  assert.deepEqual(granted(), []);
});

test('night delay follows local time at stable absence, including midnight and both boundaries', () => {
  for (const [hour, minute, seconds, delay] of [
    [21, 59, 58, 5],
    [21, 59, 59, 2],
    [0, 0, 0, 2],
    [6, 59, 59, 5],
    [7, 0, 0, 5],
  ]) {
    const clock = new FakeClock();
    clock.time = new Date(2026, 0, 10, hour, minute, seconds).getTime();
    const { input, granted } = fixture(
      [room('a', { nightDelayEnabled: true, nightAbsenceDelaySeconds: 2 })],
      clock,
    );
    input('a', false);
    clock.advance(1000 + delay * 1000 - 1);
    input('a', false);
    assert.deepEqual(granted(), []);
    clock.advance(1);
    assert.deepEqual(granted(), ['a']);
  }
});

test('resuming a room selects the current delay, including a same-day night interval', () => {
  const clock = new FakeClock();
  clock.time = new Date(2026, 0, 10, 1, 59, 57).getTime();
  const { input, coordinator, granted } = fixture(
    [
      room('a', {
        nightDelayEnabled: true,
        nightStart: '02:00',
        nightEnd: '06:00',
        nightAbsenceDelaySeconds: 0,
      }),
    ],
    clock,
  );
  input('a', false);
  clock.advance(1000);
  coordinator.setCoordination(false);
  clock.advance(2000);
  coordinator.setCoordination(true);
  assert.deepEqual(granted(), ['a']);
});

const protectedRoom = room('a', {
  lightingFeedbackEnabled: true,
  protectRelighting: true,
  manualOverrideSeconds: 10,
});

test('only an observed relight during absence starts a hold and duplicate reports never extend it', () => {
  const { clock, input, coordinator, state, granted } = fixture([protectedRoom]);
  const light = (on) => coordinator.observeLighting('a', on);
  input('a', false);
  light(true);
  assert.equal(state().overrideUntil, undefined);
  input('a', true);
  light(false);
  light(true);
  assert.equal(state().overrideUntil, undefined);
  light(false);
  input('a', false);
  clock.advance(5999);
  light(true);
  assert.equal(state().overrideUntil, 15999);
  clock.advance(5000);
  light(false);
  light(true);
  assert.equal(state().overrideUntil, 15999);
  clock.advance(9999);
  assert.deepEqual(granted(), []);
  clock.advance(1);
  assert.deepEqual(granted(), ['a']);
  light(false);
  light(true);
  assert.equal(state().permission, false);
  clock.advance(30000);
  assert.deepEqual(granted(), ['a']);
});

test('relighting after an input deadline cannot start a hold from stale absence', () => {
  const { clock, input, coordinator, state } = fixture([
    { ...protectedRoom, maxInputAgeSeconds: 8 },
  ]);
  input('a', false);
  coordinator.observeLighting('a', false);
  clock.elapseWithoutCallbacks(8000);
  coordinator.observeLighting('a', true);
  assert.equal(state().overrideUntil, undefined);
  assert.equal(state().occupancy, 'unknown');
});
