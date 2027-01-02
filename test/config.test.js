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
  assert.equal(config.awayModeEnabled, false);
  assert.deepEqual(config.rooms[0], {
    ...room,
    priority: 0,
    strategy: 'independent',
    relatedRoomIds: [],
    relatedPresenceWindowMs: 0,
    night: undefined,
    protectRelighting: false,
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
  assert.equal(schema.schema.properties.awayModeEnabled.default, false);
  const durations = Object.keys(controls).filter((key) => key.endsWith('Seconds'));
  assert.equal(durations.length, 6);
  for (const key of durations) {
    assert.equal(controls[key].type, 'integer', key);
    assert.equal(controls[key].maximum, undefined, key);
    assert.throws(() => parseConfig({ rooms: [{ ...room, [key]: 2147484 }] }), /2147483/);
  }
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

test('room IDs use lowercase letters while accessory names can use capitals', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../config.schema.json', import.meta.url), 'utf8'),
  );
  const fields = schema.schema.properties.rooms.items.properties;
  const kitchen = { id: 'cuisine', name: 'Cuisine' };
  for (const field of [fields.id, fields.relatedRoomIds.items]) {
    const pattern = new RegExp(field.pattern);
    assert.match(kitchen.id, pattern);
    assert.doesNotMatch('CuisineID', pattern);
    assert.match(field.validationMessages.pattern, /lowercase/);
  }
  assert.equal(parseConfig({ rooms: [kitchen] }).rooms[0].name, 'Cuisine');
  assert.throws(() => parseConfig({ rooms: [{ ...kitchen, id: 'CuisineID' }] }), {
    name: ConfigError.name,
    message: /rooms\[0\]\.id.*lowercase.*cuisine-2/,
  });
});

const invalid = [
  [{ awayModeEnabled: 1 }, /awayModeEnabled.*boolean/],
  [{ rooms: [{ ...room, relatedPresenceWindowSeconds: -1 }] }, /relatedPresenceWindowSeconds/],
  [{ rooms: [{ ...room, nightStart: '24:00' }] }, /nightStart/],
  [{ rooms: [{ ...room, nightEnd: '7:60' }] }, /nightEnd/],
  [{ rooms: [{ ...room, nightDelayEnabled: true, nightEnd: '22:00' }] }, /must differ/],
  [
    {
      rooms: [
        {
          ...room,
          nightDelayEnabled: true,
          nightAbsenceDelaySeconds: 180,
          maxInputAgeSeconds: 182,
        },
      ],
    },
    /must exceed/,
  ],
  [{ rooms: [{ ...room, protectRelighting: true }] }, /protectRelighting/],
  [
    {
      rooms: [
        {
          ...room,
          protectRelighting: true,
          lightingFeedbackEnabled: true,
          manualOverrideEnabled: false,
        },
      ],
    },
    /protectRelighting/,
  ],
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
