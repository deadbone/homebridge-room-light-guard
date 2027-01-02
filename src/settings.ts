export const PLUGIN_NAME = 'homebridge-room-light-guard';
export const PLATFORM_NAME = 'RoomLightGuard';

export const ServiceIds = {
  input: 'occupancy-input',
  status: 'occupancy-status',
  permission: 'lighting-permission',
  override: 'manual-override',
  lighting: 'lighting-feedback',
  coordination: 'global-coordination',
  away: 'away-mode',
} as const;
