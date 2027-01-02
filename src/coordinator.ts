import type { GuardConfig, RoomConfig } from './config.js';

export interface Clock {
  now(): number;
  schedule(delayMs: number, callback: () => void): () => void;
}

export type Occupancy = 'unknown' | 'occupied' | 'vacant';
export type Lighting = 'unknown' | 'on' | 'off';

export interface RoomSnapshot {
  readonly id: string;
  readonly occupancy: Occupancy;
  readonly lighting: Lighting;
  readonly permission: boolean;
  readonly overrideUntil: number | undefined;
}

interface Vacancy {
  readonly stableAt: number;
  readonly evidenceDeadline: number;
  relatedPresenceSeen: boolean;
  authorized: boolean;
}

interface RoomState {
  readonly config: RoomConfig;
  vacancy: Vacancy | undefined;
  inputExpiresAt: number | undefined;
  occupancy: Occupancy;
  lighting: Lighting;
  permission: boolean;
  overrideUntil: number | undefined;
  suspended: boolean;
  availableSince: number;
  published: RoomSnapshot;
}

export interface CoordinatorChange {
  readonly enabled: boolean | undefined;
  readonly rooms: readonly { previous: RoomSnapshot; current: RoomSnapshot }[];
}

interface InitialControls {
  enabled?: boolean;
  overrides?: ReadonlyMap<string, number>;
}

function absenceDelay(config: RoomConfig, since: number): number {
  const night = config.night;
  if (!night) return config.absenceDelayMs;
  const local = new Date(since);
  const minute = local.getHours() * 60 + local.getMinutes();
  const duringNight =
    night.start < night.end
      ? minute >= night.start && minute < night.end
      : minute >= night.start || minute < night.end;
  return duringNight ? night.delayMs : config.absenceDelayMs;
}

function snapshot(room: RoomState): RoomSnapshot {
  return {
    id: room.config.id,
    occupancy: room.occupancy,
    lighting: room.lighting,
    permission: room.permission,
    overrideUntil: room.overrideUntil,
  };
}

function changed(previous: RoomSnapshot, current: RoomSnapshot): boolean {
  return (
    previous.occupancy !== current.occupancy ||
    previous.lighting !== current.lighting ||
    previous.permission !== current.permission ||
    previous.overrideUntil !== current.overrideUntil
  );
}

export class Coordinator {
  private readonly rooms = new Map<string, RoomState>();
  private readonly orderedRooms: RoomState[];
  private enabled: boolean;
  private publishedEnabled: boolean;
  private timer: { deadline: number; cancel: () => void } | undefined;
  private stopped = false;
  private readonly awayModeEnabled: boolean;
  private away = false;

  constructor(
    config: GuardConfig,
    private readonly clock: Clock,
    private readonly publish: (change: CoordinatorChange) => void,
    initial: InitialControls = {},
  ) {
    const now = clock.now();
    this.awayModeEnabled = config.awayModeEnabled;
    this.enabled = this.publishedEnabled = initial.enabled ?? true;
    for (const room of config.rooms) {
      const saved = initial.overrides?.get(room.id);
      const overrideUntil =
        room.manualOverrideEnabled && saved !== undefined && saved > now ? saved : undefined;
      const published: RoomSnapshot = {
        id: room.id,
        occupancy: 'unknown',
        lighting: 'unknown',
        permission: false,
        overrideUntil,
      };
      this.rooms.set(room.id, {
        config: room,
        vacancy: undefined,
        inputExpiresAt: undefined,
        occupancy: 'unknown',
        lighting: 'unknown',
        permission: false,
        overrideUntil,
        suspended: !this.enabled || overrideUntil !== undefined,
        availableSince: now,
        published,
      });
    }
    this.orderedRooms = [...this.rooms.values()].sort(
      (left, right) =>
        right.config.priority - left.config.priority ||
        left.config.id.localeCompare(right.config.id, 'en'),
    );
    this.reconcile(now);
  }

  get coordinationEnabled(): boolean {
    return this.enabled;
  }

  get running(): boolean {
    return !this.stopped;
  }

  // A read can precede a delayed timer. Never grant a new permission from a read.
  isPermitted(id: string): boolean {
    const room = this.room(id);
    return (
      !this.stopped &&
      room.permission &&
      (room.inputExpiresAt === undefined || this.clock.now() < room.inputExpiresAt)
    );
  }

  getRoom(id: string): RoomSnapshot {
    return snapshot(this.room(id));
  }

  observeOccupancy(id: string, occupied: boolean): void {
    if (this.stopped) return;
    const now = this.clock.now();
    const room = this.room(id);
    this.expireInput(room, now);
    room.inputExpiresAt =
      room.config.maxInputAgeMs === 0 ? undefined : now + room.config.maxInputAgeMs;
    if (occupied) {
      room.occupancy = 'occupied';
      room.vacancy = undefined;
    } else {
      room.vacancy ??= {
        stableAt: now + room.config.debounceMs,
        evidenceDeadline:
          room.config.relatedPresenceWindowMs === 0
            ? Infinity
            : now + room.config.relatedPresenceWindowMs,
        relatedPresenceSeen: false,
        authorized: false,
      };
    }
    this.reconcile(now);
  }

  observeLighting(id: string, on: boolean): void {
    if (this.stopped) return;
    const room = this.room(id);
    if (!room.config.lightingFeedbackEnabled) return;
    const now = this.clock.now();
    this.expireInput(room, now);
    if (room.config.protectRelighting && room.vacancy && room.lighting === 'off' && on) {
      this.startHold(room, now);
    }
    room.lighting = on ? 'on' : 'off';
    this.reconcile(now);
  }

  setOverride(id: string, active: boolean): void {
    if (this.stopped) return;
    const room = this.room(id);
    if (!room.config.manualOverrideEnabled) return;
    const now = this.clock.now();
    if (!active) {
      room.overrideUntil = undefined;
    } else {
      this.startHold(room, now);
    }
    this.reconcile(now);
  }

  private startHold(room: RoomState, now: number): void {
    if (room.overrideUntil === undefined || room.overrideUntil <= now) {
      room.overrideUntil = now + room.config.manualOverrideMs;
    }
  }

  setAway(active: boolean): void {
    if (this.stopped || !this.awayModeEnabled) return;
    this.away = active;
    this.reconcile(this.clock.now());
  }

  setCoordination(enabled: boolean): void {
    if (this.stopped) return;
    this.enabled = enabled;
    this.reconcile(this.clock.now());
  }

  stop(): void {
    this.stopped = true;
    this.timer?.cancel();
    this.timer = undefined;
  }

  private room(id: string): RoomState {
    const room = this.rooms.get(id);
    if (!room) throw new Error(`Unknown room ${id}`);
    return room;
  }

  private expireInput(room: RoomState, now: number): void {
    if (room.inputExpiresAt !== undefined && room.inputExpiresAt <= now) {
      room.inputExpiresAt = undefined;
      room.occupancy = 'unknown';
      room.vacancy = undefined;
      room.permission = false;
    }
  }

  private reconcile(now: number): void {
    let deadline = Infinity;
    const schedule = (at: number | undefined) => {
      if (at !== undefined && at > now) deadline = Math.min(deadline, at);
    };

    for (const room of this.orderedRooms) {
      this.expireInput(room, now);
      schedule(room.inputExpiresAt);
      if (room.vacancy && room.vacancy.stableAt <= now) room.occupancy = 'vacant';
      if (room.overrideUntil !== undefined && room.overrideUntil <= now) {
        room.overrideUntil = undefined;
      }
      schedule(room.overrideUntil);
      const suspended = !this.enabled || room.overrideUntil !== undefined;
      if (room.suspended && !suspended) room.availableSince = now;
      room.suspended = suspended;
    }

    const changes: CoordinatorChange['rooms'][number][] = [];
    for (const room of this.orderedRooms) {
      const vacancy = room.vacancy;
      if (vacancy) {
        schedule(vacancy.stableAt);
        vacancy.relatedPresenceSeen ||=
          room.config.strategy === 'independent' ||
          (now < vacancy.evidenceDeadline &&
            room.config.relatedRoomIds.some((id) => {
              const related = this.room(id);
              return related.occupancy === 'occupied' && related.vacancy === undefined;
            }));
      }

      // Away is temporary and must never count as a linked sensor report.
      if (!vacancy || room.suspended || (!vacancy.relatedPresenceSeen && !this.away)) {
        room.permission = false;
      } else if (!vacancy.authorized) {
        const since = Math.max(vacancy.stableAt, room.availableSince);
        const readyAt = since + absenceDelay(room.config, since);
        if (now >= readyAt) {
          vacancy.authorized = room.permission = true;
        } else {
          schedule(readyAt);
        }
      }

      const current = snapshot(room);
      if (changed(room.published, current)) {
        changes.push({ previous: room.published, current });
        room.published = current;
      }
    }

    this.arm(deadline, now);
    const enabled = this.enabled === this.publishedEnabled ? undefined : this.enabled;
    this.publishedEnabled = this.enabled;
    if (enabled !== undefined || changes.length) this.publish({ enabled, rooms: changes });
  }

  private arm(deadline: number, now: number): void {
    if (this.timer?.deadline === deadline) return;
    this.timer?.cancel();
    this.timer = undefined;
    if (!Number.isFinite(deadline)) return;
    const delay = Math.min(2_147_483_647, Math.ceil(deadline - now));
    const cancel = this.clock.schedule(delay, () => {
      if (this.stopped) return;
      this.timer = undefined;
      this.reconcile(this.clock.now());
    });
    this.timer = { deadline, cancel };
  }
}
