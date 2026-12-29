# Changelog

## Unreleased

- Explain the room ID format in the settings form and configuration errors. Clarify that the accessory display name does not select a room in Apple Home.

## 2026-12-29 — Trusted publishing

- Allow time for npm to process uploads before checking the channel and archive integrity. The GitHub release is created after both checks pass.

## 2026-12-29 — Public beta

- Package the Room Light Guard icon and verify the npm archive before publication.
- Add GitHub Actions beta releases and keep stable releases on a separate channel. Room behavior and configuration are unchanged.

## 2026-12-21 — Local beta

- Updated the Homebridge development dependency and locked patched releases of `cross-spawn`, `minimatch` and `semver`. Room behavior and Homebridge compatibility are unchanged.
