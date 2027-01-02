export type Strategy = 'independent' | 'related-presence';

export interface RoomConfig {
  readonly id: string;
  readonly name: string;
  readonly strategy: Strategy;
  readonly relatedRoomIds: readonly string[];
  readonly relatedPresenceWindowMs: number;
  readonly priority: number;
  readonly absenceDelayMs: number;
  readonly night: { start: number; end: number; delayMs: number } | undefined;
  readonly debounceMs: number;
  readonly manualOverrideEnabled: boolean;
  readonly manualOverrideMs: number;
  readonly maxInputAgeMs: number;
  readonly lightingFeedbackEnabled: boolean;
  readonly protectRelighting: boolean;
}

export interface GuardConfig {
  readonly debug: boolean;
  readonly awayModeEnabled: boolean;
  readonly rooms: readonly RoomConfig[];
}

const ROOM_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MAX_SECONDS = Math.floor(2_147_483_647 / 1000);
const PLATFORM_KEYS = ['platform', 'name', '_bridge', 'debug', 'awayModeEnabled', 'rooms'];
const ROOM_KEYS = [
  'id',
  'name',
  'strategy',
  'relatedRoomIds',
  'relatedPresenceWindowSeconds',
  'priority',
  'absenceDelaySeconds',
  'nightDelayEnabled',
  'nightStart',
  'nightEnd',
  'nightAbsenceDelaySeconds',
  'debounceSeconds',
  'manualOverrideEnabled',
  'manualOverrideSeconds',
  'maxInputAgeSeconds',
  'lightingFeedbackEnabled',
  'protectRelighting',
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

function timeOfDay(value: unknown, fallback: string, path: string): number {
  const time = value === undefined ? fallback : value;
  if (typeof time !== 'string' || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) {
    throw new ConfigError(path, 'expected a 24-hour time such as 22:00');
  }
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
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
  const nightEnabled = readBoolean(room.nightDelayEnabled, false, `${path}.nightDelayEnabled`);
  const start = timeOfDay(room.nightStart, '22:00', `${path}.nightStart`);
  const end = timeOfDay(room.nightEnd, '07:00', `${path}.nightEnd`);
  const nightSeconds = seconds('nightAbsenceDelaySeconds', 120);
  if (nightEnabled && start === end) {
    throw new ConfigError(`${path}.nightEnd`, 'must differ from nightStart');
  }
  const longestDelay = nightEnabled
    ? Math.max(absenceDelaySeconds, nightSeconds)
    : absenceDelaySeconds;
  const debounceSeconds = seconds('debounceSeconds', 2);
  const maxInputAgeSeconds = seconds('maxInputAgeSeconds', 0);
  if (maxInputAgeSeconds > 0 && maxInputAgeSeconds <= longestDelay + debounceSeconds) {
    throw new ConfigError(
      `${path}.maxInputAgeSeconds`,
      'must exceed the longest enabled absence delay plus debounce',
    );
  }
  const manualOverrideEnabled = readBoolean(
    room.manualOverrideEnabled,
    true,
    `${path}.manualOverrideEnabled`,
  );
  const lightingFeedbackEnabled = readBoolean(
    room.lightingFeedbackEnabled,
    false,
    `${path}.lightingFeedbackEnabled`,
  );
  const protectRelighting = readBoolean(room.protectRelighting, false, `${path}.protectRelighting`);
  if (protectRelighting && (!lightingFeedbackEnabled || !manualOverrideEnabled)) {
    throw new ConfigError(
      `${path}.protectRelighting`,
      'enable Lighting Feedback and Manual Override first',
    );
  }

  return {
    id,
    name: room.name.trim(),
    strategy,
    relatedRoomIds,
    relatedPresenceWindowMs: seconds('relatedPresenceWindowSeconds', 0) * 1000,
    priority: readInteger(room.priority, 0, -2_147_483_648, 2_147_483_647, `${path}.priority`),
    absenceDelayMs: absenceDelaySeconds * 1000,
    night: nightEnabled ? { start, end, delayMs: nightSeconds * 1000 } : undefined,
    debounceMs: debounceSeconds * 1000,
    manualOverrideEnabled,
    manualOverrideMs: seconds('manualOverrideSeconds', 900, 1) * 1000,
    maxInputAgeMs: maxInputAgeSeconds * 1000,
    lightingFeedbackEnabled,
    protectRelighting,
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
  return {
    debug: readBoolean(config.debug, false, 'debug'),
    awayModeEnabled: readBoolean(config.awayModeEnabled, false, 'awayModeEnabled'),
    rooms,
  };
}
