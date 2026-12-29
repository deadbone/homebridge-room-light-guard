export type Strategy = 'independent' | 'related-presence';

export interface RoomConfig {
  readonly id: string;
  readonly name: string;
  readonly strategy: Strategy;
  readonly relatedRoomIds: readonly string[];
  readonly priority: number;
  readonly absenceDelayMs: number;
  readonly debounceMs: number;
  readonly manualOverrideEnabled: boolean;
  readonly manualOverrideMs: number;
  readonly maxInputAgeMs: number;
  readonly lightingFeedbackEnabled: boolean;
}

export interface GuardConfig {
  readonly debug: boolean;
  readonly rooms: readonly RoomConfig[];
}

const ROOM_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MAX_SECONDS = Math.floor(2_147_483_647 / 1000);
const PLATFORM_KEYS = ['platform', 'name', '_bridge', 'debug', 'rooms'];
const ROOM_KEYS = [
  'id',
  'name',
  'strategy',
  'relatedRoomIds',
  'priority',
  'absenceDelaySeconds',
  'debounceSeconds',
  'manualOverrideEnabled',
  'manualOverrideSeconds',
  'maxInputAgeSeconds',
  'lightingFeedbackEnabled',
];

export class ConfigError extends Error {
  constructor(path: string, problem: string) {
    super(`${path}: ${problem}`);
    this.name = 'ConfigError';
  }
}

function readObject(value: unknown, path: string, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError(path, 'expected an object');
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      throw new ConfigError(`${path}.${key}`, 'unknown setting');
    }
  }
  return value as Record<string, unknown>;
}

function readBoolean(value: unknown, fallback: boolean, path: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new ConfigError(path, 'expected a boolean');
  return value;
}

function readInteger(value: unknown, fallback: number, min: number, max: number, path: string) {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(path, `expected an integer between ${min} and ${max}`);
  }
  return value;
}

function readId(value: unknown, path: string): string {
  if (typeof value !== 'string' || !ROOM_ID.test(value)) {
    throw new ConfigError(
      path,
      'use 1 to 64 characters starting with a lowercase letter (a-z) or digit (0-9). Hyphens and underscores are allowed after the first character. Example: cuisine-2.',
    );
  }
  return value;
}

function readRoom(value: unknown, index: number): RoomConfig {
  const path = `rooms[${index}]`;
  const room = readObject(value, path, ROOM_KEYS);
  const id = readId(room.id, `${path}.id`);
  if (typeof room.name !== 'string' || room.name.trim().length === 0) {
    throw new ConfigError(`${path}.name`, 'expected a non-empty name');
  }
  const strategy = room.strategy === undefined ? 'independent' : room.strategy;
  if (strategy !== 'independent' && strategy !== 'related-presence') {
    throw new ConfigError(`${path}.strategy`, 'expected independent or related-presence');
  }
  const related = room.relatedRoomIds === undefined ? [] : room.relatedRoomIds;
  if (!Array.isArray(related)) {
    throw new ConfigError(`${path}.relatedRoomIds`, 'expected an array of room IDs');
  }
  const relatedRoomIds = related.map((ref: unknown, i) =>
    readId(ref, `${path}.relatedRoomIds[${i}]`),
  );
  if (relatedRoomIds.includes(id) || new Set(relatedRoomIds).size !== relatedRoomIds.length) {
    throw new ConfigError(
      `${path}.relatedRoomIds`,
      'references must be unique and exclude this room',
    );
  }
  if (strategy === 'related-presence' && relatedRoomIds.length === 0) {
    throw new ConfigError(
      `${path}.relatedRoomIds`,
      'this strategy requires at least one related room',
    );
  }

  const seconds = (key: string, fallback: number, min = 0) =>
    readInteger(room[key], fallback, min, MAX_SECONDS, `${path}.${key}`);
  const absenceDelaySeconds = seconds('absenceDelaySeconds', 120);
  const debounceSeconds = seconds('debounceSeconds', 2);
  const maxInputAgeSeconds = seconds('maxInputAgeSeconds', 0);
  if (maxInputAgeSeconds > 0 && maxInputAgeSeconds <= absenceDelaySeconds + debounceSeconds) {
    throw new ConfigError(
      `${path}.maxInputAgeSeconds`,
      'must exceed the absence and debounce delays combined',
    );
  }

  return {
    id,
    name: room.name.trim(),
    strategy,
    relatedRoomIds,
    priority: readInteger(room.priority, 0, -2_147_483_648, 2_147_483_647, `${path}.priority`),
    absenceDelayMs: absenceDelaySeconds * 1000,
    debounceMs: debounceSeconds * 1000,
    manualOverrideEnabled: readBoolean(
      room.manualOverrideEnabled,
      true,
      `${path}.manualOverrideEnabled`,
    ),
    manualOverrideMs: seconds('manualOverrideSeconds', 900, 1) * 1000,
    maxInputAgeMs: maxInputAgeSeconds * 1000,
    lightingFeedbackEnabled: readBoolean(
      room.lightingFeedbackEnabled,
      false,
      `${path}.lightingFeedbackEnabled`,
    ),
  };
}

export function parseConfig(value: unknown): GuardConfig {
  const config = readObject(value, 'platform', PLATFORM_KEYS);
  const rawRooms = config.rooms === undefined ? [] : config.rooms;
  if (!Array.isArray(rawRooms)) throw new ConfigError('rooms', 'expected an array');
  const ids = new Set<string>();
  const rooms = rawRooms.map((room: unknown, index) => {
    const parsed = readRoom(room, index);
    if (ids.has(parsed.id))
      throw new ConfigError(`rooms[${index}].id`, `duplicate ID ${parsed.id}`);
    ids.add(parsed.id);
    return parsed;
  });
  rooms.forEach((room, index) => {
    for (const id of room.relatedRoomIds) {
      if (!ids.has(id))
        throw new ConfigError(`rooms[${index}].relatedRoomIds`, `unknown room ID ${id}`);
    }
  });
  return { debug: readBoolean(config.debug, false, 'debug'), rooms };
}
