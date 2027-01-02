# Changelog

## 2027-01-02 — Setup guides

- Document each Homebridge setting, a two-room configuration and Apple Home automations in English and French. Explain when to use a shortcut for the final shutoff checks. No change to plugin behavior or settings.

## 2027-01-02 — Room timing and relighting

- Enter all durations as whole seconds in Homebridge UI.
- Optionally limit when a related room can confirm a departure and set a separate night delay per room.
- Add an optional Away Mode switch for last-person departure and first-person arrival automations.
- Optionally start a manual override on reported relighting during absence. All new options default to off.
- Check occupancy expiry when reading permission and reject commands if the platform fails.

## 2026-12-29 — Waiting for presence

- Mark the virtual occupancy sensor inactive without a fault until the first confirmed reading, including on upgrade. Keep automatic shutoff blocked during that wait.
- Keep fault reporting for expired inputs and configuration or service failures.

## 2026-12-29 — HomeKit service names

- Supply distinct configured names for the room switches, occupancy sensor and global switch. Upgrade existing accessories in place and preserve custom configured names from the cache.
- Explain how to identify each switch in Eve and clear the virtual sensor's initial fault with a fresh presence report.
- Explain the room ID format in the settings form and configuration errors. Clarify that the accessory display name does not select a room in Apple Home.

## 2026-12-29 — Trusted publishing

- Allow time for npm to process uploads before checking the channel and archive integrity. The GitHub release is created after both checks pass.

## 2026-12-29 — Public beta

- Package the Room Light Guard icon and verify the npm archive before publication.
- Add GitHub Actions beta releases and keep stable releases on a separate channel. Room behavior and configuration are unchanged.

## 2026-12-21 — Local beta

- Updated the Homebridge development dependency and locked patched releases of `cross-spawn`, `minimatch` and `semver`. Room behavior and Homebridge compatibility are unchanged.
