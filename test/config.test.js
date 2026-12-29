import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { ConfigError, parseConfig } from '../dist/config.js';
import { PLATFORM_NAME } from '../dist/settings.js';

const room = { id: 'living-room', name: 'Living Room' };

test('applies documented defaults and accepts a Homebridge child bridge block', () => {
  const config = parseConfig({
    platform: PLATFORM_NAME,
    _bridge: { username: 'child' },
    rooms: [room],
  });
  assert.equal(config.debug, false);
  assert.deepEqual(config.rooms[0], {
    ...room,
    priority: 0,
    strategy: 'independent',
    relatedRoomIds: [],
    absenceDelayMs: 120_000,
    debounceMs: 2000,
    manualOverrideEnabled: true,
    manualOverrideMs: 900_000,
    maxInputAgeMs: 0,
    lightingFeedbackEnabled: false,
  });
  assert.deepEqual(parseConfig({ rooms: [] }).rooms, []);
});

test('the UI schema and the four-room sample use the registered platform and runtime fields', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../config.schema.json', import.meta.url), 'utf8'),
  );
  const example = JSON.parse(
    readFileSync(new URL('../examples/four-rooms.platform.json', import.meta.url), 'utf8'),
  );
  assert.equal(schema.pluginAlias, PLATFORM_NAME);
  assert.equal(schema.pluginType, 'platform');
  assert.equal(schema.singular, true);
  assert.equal(example.platform, PLATFORM_NAME);
  assert.deepEqual(
    parseConfig(example).rooms.map(({ name }) => name),
    ['Salon', 'Cuisine', 'Chambre', 'Bureau'],
  );

  const controls = schema.schema.properties.rooms.items.properties;
  const defaults = Object.fromEntries(
    Object.entries(controls)
      .filter(([, control]) => 'default' in control)
      .map(([key, control]) => [key, control.default]),
  );
  assert.deepEqual(
    parseConfig({ rooms: [{ ...room, ...defaults }] }),
    parseConfig({ rooms: [room] }),
  );
});

const invalid = [
  [{ debug: 'true' }, /debug.*boolean/],
  [{ rooms: null }, /rooms.*array/],
  [{ rooms: [null] }, /rooms\[0\].*object/],
  [{ rooms: [{ ...room, id: 'Invalid ID' }] }, /rooms\[0\]\.id/],
  [{ rooms: [{ ...room, name: ' ' }] }, /rooms\[0\]\.name/],
  [{ rooms: [room, room] }, /duplicate ID/],
  [{ rooms: [{ ...room, strategy: 'other' }] }, /strategy/],
  [{ rooms: [{ ...room, strategy: 'related-presence' }] }, /requires at least one/],
  [{ rooms: [{ ...room, relatedRoomIds: [room.id] }] }, /exclude this room/],
  [{ rooms: [{ ...room, relatedRoomIds: ['office', 'office'] }] }, /unique/],
  [{ rooms: [{ ...room, relatedRoomIds: ['office'] }] }, /unknown room ID office/],
  [{ rooms: [{ ...room, absenceDelaySeconds: -1 }] }, /absenceDelaySeconds/],
  [{ rooms: [{ ...room, debounceSeconds: 0.5 }] }, /debounceSeconds/],
  [{ rooms: [{ ...room, manualOverrideSeconds: 0 }] }, /manualOverrideSeconds/],
  [{ rooms: [{ ...room, maxInputAgeSeconds: 122 }] }, /must exceed/],
  [{ rooms: [{ ...room, priority: 2147483648 }] }, /priority/],
  [{ rooms: [{ ...room, typo: true }] }, /typo.*unknown setting/],
];

for (const [value, message] of invalid) {
  test(`rejects invalid configuration matching ${message}`, () => {
    assert.throws(() => parseConfig(value), { name: ConfigError.name, message });
  });
}
