# Room Light Guard

[Settings](#configuration) · [Apple Home automations](#apple-home-automations) · [Guide en français](https://github.com/deadbone/homebridge-room-light-guard/blob/main/docs/guide-fr.md)

<img src="https://raw.githubusercontent.com/deadbone/homebridge-room-light-guard/main/assets/icon.png" width="112" alt="Room Light Guard" />

Room Light Guard coordinates when Apple Home may turn off lighting in multiple rooms. A native presence sensor reports to a virtual input, the plugin checks the room's absence timer and other safeguards, and an Apple Home automation controls the lamps. Existing Hue lights, Aqara presence sensors, and other suitable HomeKit accessories stay paired to the same Apple Home.

## Features

- Independent room states for homes with multiple occupants.
- Configurable absence delay and debounce. A reported return cancels pending shutoff immediately.
- Optional time window for presence in a related room and a separate Away Mode for an empty home.
- Optional night delays per room and temporary protection when a light comes back on.
- A timed manual override per room and a global switch that pauses all plugin-driven shutoffs.
- At most one permission grant per continuous known vacancy. A restart requires a new occupancy report.
- Standard Homebridge UI setup, with local processing and no plugin cloud, telemetry, or device polling.

## Requirements

- Enable bridged HAP in Homebridge.
- Check `engines` in [`package.json`](package.json) for supported Homebridge and Node.js releases. Use a Node.js release supported by your Homebridge installation. For development, also check the Node.js requirements of ESLint.
- A HomePod, HomePod mini, or Apple TV configured as an Apple home hub, and permission to edit automations in that home. [Apple home hub setup](https://support.apple.com/en-us/102557)
- For every room, a sensor that exposes both presence and absence events in Apple Home, and lights that Apple Home can control. Eve is optional for configuring rules with conditions.

## Installation

Install the beta on the Homebridge host with `npm install -g homebridge-room-light-guard@beta`, then restart Homebridge. If using the Homebridge UI, choose the beta version. The beta channel is separate from stable releases.

Open the plugin's **Settings** in Homebridge UI, add the rooms, save, and restart Homebridge. Use one `RoomLightGuard` platform block per Homebridge installation. The plugin stays inactive until you configure at least one room. Ensure the bridge publishing its accessories is paired with the same Apple Home as the sensors and lights. If using a dedicated Homebridge child bridge, pair that bridge as well. Rename rooms by changing their display name while keeping the room ID. Changing the ID or removing a room removes the old HomeKit accessory and can require rebuilding its automations.

## Configuration

Start with one room and the [three basic automations](#apple-home-automations). Add optional controls once you have seen both presence and absence reach the plugin. Existing installations can keep their IDs and working automations.

### Platform settings

For manual configuration, put one object with `"platform": "RoomLightGuard"` in the `platforms` array of `config.json`. If Homebridge manages a child bridge, leave its `_bridge` block in place.

| Homebridge UI             | JSON key          | Default            | What to set                                                                                                                                 |
| ------------------------- | ----------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform name             | `name`            | `Room Light Guard` | Label for this platform in Homebridge. Each room has its own display name.                                                                  |
| Detailed logs             | `debug`           | `false`            | Enable while troubleshooting to log occupancy, lighting and permission when a room changes.                                                 |
| Show the Away Mode switch | `awayModeEnabled` | `false`            | Adds a switch to the global accessory. Set up both departure and arrival rules below. Enabling the setting only makes the switch available. |
| Rooms                     | `rooms`           | `[]`               | One entry per room. Saving an empty list or omitting it removes all plugin accessories on restart.                                          |

### Room settings

Enter whole seconds from 0 to 2,147,483, except that a manual override lasts at least one second. In JSON use numbers and booleans without quotes. Unknown keys, duplicate IDs and invalid values suspend coordination for the entire platform. Check the field path in the Homebridge log before restarting.

| Homebridge UI                         | JSON key                       | Default       | What to set                                                                                                                                                    |
| ------------------------------------- | ------------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Room ID (lowercase, e.g. cuisine)     | `id`                           | Required      | Unique ID of 1–64 lowercase letters (a–z) or digits. Hyphens and underscores are also allowed after the first character. Keep the ID when renaming.            |
| Accessory display name                | `name`                         | Required      | Nonblank label such as `Cuisine`. It prefixes the service names. Assign the room in Apple Home yourself.                                                       |
| Coordination strategy                 | `strategy`                     | `independent` | **Local vacancy and delay** uses only this room. **Also require presence in a related room** (`related-presence`) adds a check on at least one linked room.    |
| Related room IDs                      | `relatedRoomIds`               | `[]`          | Leave empty for independent rooms. Otherwise enter at least one other room ID, one per row. All entries must exist and be distinct. Links can be one-way.      |
| Related presence window (seconds)     | `relatedPresenceWindowSeconds` | `0`           | Time to observe linked presence from the first absence report. Zero allows the entire vacancy.                                                                 |
| Absence debounce (seconds)            | `debounceSeconds`              | `2`           | How long absence must remain uninterrupted before confirmation. Zero confirms it immediately. A return cancels the pending shutoff.                            |
| Absence delay (seconds)               | `absenceDelaySeconds`          | `120`         | Countdown after confirmation. Zero removes this wait. The default total is 2 + 120 = 122 seconds if all conditions are met.                                    |
| Use a different delay at night        | `nightDelayEnabled`            | `false`       | Enable to use the night delay within the interval below. Otherwise the regular delay applies all day.                                                          |
| Night starts at                       | `nightStart`                   | `22:00`       | Inclusive start in 24-hour `HH:mm` format, local to the Homebridge host.                                                                                       |
| Night ends at                         | `nightEnd`                     | `07:00`       | Exclusive end in the same format. The period may cross midnight. Use different start and end times when enabled.                                               |
| Night absence delay (seconds)         | `nightAbsenceDelaySeconds`     | `120`         | Replaces the regular countdown at night. Debounce still applies.                                                                                               |
| Priority                              | `priority`                     | `0`           | Integer from −2,147,483,648 to 2,147,483,647. Higher values publish first for simultaneous decisions, then room ID breaks ties. The hub controls action order. |
| Show the Manual Override switch       | `manualOverrideEnabled`        | `true`        | Adds a per-room switch to pause automatic shutoff. Required for relighting protection.                                                                         |
| Manual override duration (seconds)    | `manualOverrideSeconds`        | `900`         | Hold for 15 minutes by default. A repeated ON keeps the original deadline. Use OFF to release early, then ON to start a new hold.                              |
| Maximum occupancy input age (seconds) | `maxInputAgeSeconds`           | `0`           | Leave at zero for sensors reporting only changes. For periodic reports, allow more than debounce plus the longest enabled delay. Expiry blocks shutoff.        |
| Show the Lighting Feedback switch     | `lightingFeedbackEnabled`      | `false`       | Adds an input for lamp ON and OFF reports. Informational by default.                                                                                           |
| Protect lights switched back on       | `protectRelighting`            | `false`       | Requires Lighting Feedback and Manual Override. A reported OFF → ON during absence starts the same timed hold.                                                 |

### Two-room example

Use this as a single platform block for a new setup. For an existing installation, copy only the options you need and keep your own room IDs. Here **Cuisine** links to **Salon** by its ID `living-room`. Each room needs its own physical sensor reports.

```json
{
  "platform": "RoomLightGuard",
  "name": "Room Light Guard",
  "debug": false,
  "awayModeEnabled": true,
  "rooms": [
    { "id": "living-room", "name": "Salon" },
    {
      "id": "kitchen",
      "name": "Cuisine",
      "strategy": "related-presence",
      "relatedRoomIds": ["living-room"],
      "relatedPresenceWindowSeconds": 30,
      "absenceDelaySeconds": 90,
      "debounceSeconds": 2,
      "nightDelayEnabled": true,
      "nightStart": "22:00",
      "nightEnd": "07:00",
      "nightAbsenceDelaySeconds": 30,
      "priority": 10,
      "manualOverrideEnabled": true,
      "manualOverrideSeconds": 900,
      "maxInputAgeSeconds": 0,
      "lightingFeedbackEnabled": true,
      "protectRelighting": true
    }
  ]
}
```

If Cuisine reports absence at 18:00:00 and Salon reports presence at 18:00:12, the earliest permission is 18:01:32. The 30-second window runs alongside the countdown. At 23:00:00, the same sequence allows shutoff at 23:00:32. A return to Cuisine before permission cancels it.

### Optional controls

**Linked rooms.** With a 30-second related presence window, the first OFF opens the window. A linked room already occupied at the first OFF counts unless it has begun reporting absence. A new presence report 12 seconds later also counts. The first detection at 30 seconds or later is too late. Repeated OFF reports do not extend the window. A detection within the window still counts if the absence delay is longer. Set the window to zero to keep the original behavior.

**Day and night.** For a hallway, try a 180-second absence delay and a 30-second night delay. Enable the night delay and set the times in the host's time zone, for example 22:00 to 07:00. The plugin selects the delay when absence is confirmed or when a pause ends, whichever comes later. Crossing a time boundary during the countdown does not change it.

**Relighting.** Enable **Lighting Feedback**, **Manual Override** and **Protect lights switched back on**. Create two automations to mirror the same lamp or group to Lighting Feedback, one for OFF and one for ON. An actual OFF followed by ON after the room reports absence, including during debounce, starts the configured override. The initial switch display and a first ON alone do not count. Automated relighting also qualifies. An active override keeps its deadline. Turn it OFF to release it early. After a grant, relighting withdraws permission and the same vacancy cannot receive a second grant.

**Away Mode.** Enable **Show the Away Mode switch**. In Apple Home, set **Away Mode** ON when the last person leaves and OFF when the first person arrives. Keep **Global Coordination** ON. Away Mode temporarily waives the linked room requirement, even after the related presence window closes. A vacant room whose delay has passed can qualify immediately. Fresh local occupancy after startup, debounce, the delay, input expiry and overrides still apply. Returning home withdraws permissions that still depend on Away Mode. The switch starts OFF after every restart. If the home is still empty, confirm that before setting it ON again.

### HomeKit services

| Service                 | Use                                                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Occupancy Input**     | Native sensor automations write **ON for presence** and **OFF for absence**. This switch is an input only. Its startup OFF display is a default switch value.                                                       |
| **Occupancy Status**    | Read-only calculated sensor. Inactive until the first confirmed reading. A configured input timeout or a failure can signal a fault.                                                                                |
| **Lighting Permission** | Use **turns ON** as the shutoff trigger. The plugin calculates the switch and rejects writes. ON authorizes an automation and says nothing about whether the lights are already on or whether the action succeeded. |
| **Manual Override**     | ON temporarily blocks automatic shutoff for this room. OFF releases the block early.                                                                                                                                |
| **Lighting Feedback**   | Optional input. Use separate light-state automations to report **ON for lights on** and **OFF for lights off**. Its internal state is unknown until it receives a write.                                            |
| **Global Coordination** | Pauses all shutoffs when OFF, including independent rooms and Away Mode.                                                                                                                                            |
| **Away Mode**           | Optional switch on the global accessory. ON allows local vacancy to suffice while the home is empty.                                                                                                                |

The room services are grouped under one HomeKit accessory. In your app, select the specific service in the trigger, condition, or action picker. If Apple Home displays a composite tile, try showing the services as separate tiles where the app offers that option, or select the service in Eve. HomeKit has a [150-accessory limit per bridge](https://developers.homebridge.io/homebridge/index.html#limitations).

### Identifying the switches in Eve

The plugin supplies both `Name` and `ConfiguredName` for each service. For example, on **Cuisine**, send the sensor state to **Cuisine Occupancy Input**, use **Cuisine Lighting Permission** to trigger shutoff and turn on **Cuisine Manual Override** to keep lights on temporarily. Eve may still label the on/off value **Power** under each heading. Avoid identifying switches by their order or number.

After updating, restart Homebridge and reopen Eve. Existing services keep their identifiers. Generated labels follow changes to the accessory display name, and custom configured names saved in the Homebridge cache are preserved. If generic labels persist, check the services in Apple Home before assigning any rules. Keep the same room ID and pairing.

**Waiting for the first reading.** On startup, **Occupancy Status** is inactive without a fault. HomeKit has only two occupancy values. Apps may show the default or the last cached value while the sensor is inactive. The plugin ignores that value and keeps **Lighting Permission** OFF. An ON report to **Occupancy Input** activates the sensor immediately. An OFF report activates it once the debounce period has passed. A restart alone never signals a departure.

**General fault (code 1).** Check the Homebridge log for a configuration or service failure, or a report older than `maxInputAgeSeconds`. After a timeout, a fresh confirmed reading clears the fault. For a sensor automation that reports only changes, keep the default age limit of zero.

When a manual override starts or coordination is paused, pending permission is withdrawn. When permission can be evaluated again, a still-vacant room that has yet to receive a grant starts a full absence delay. Previously granted vacancies are not granted again just because a control was toggled. After a restart, Homebridge restores Global Coordination and active manual holds from its accessory cache. Away Mode starts OFF. Occupancy, lamp feedback and in-progress absence timers are discarded. A room stays protected until Homebridge receives a new occupancy write.

## Four rooms with Aqara and Hue

Use the provided [four-room platform block](examples/four-rooms.platform.json) for **Salon (Living Room)**, **Cuisine (Kitchen)**, **Chambre (Bedroom)** and **Bureau (Office)**. The Kitchen example requires vacancy plus presence observed in the Living Room or Office. The other rooms use their own absence timers.

Add the Hue lights through the Hue Bridge in Apple Home. Add the corresponding Aqara presence sensors to the same home. Aqara FP2 zones can be exposed as presence sensors in Apple Home after you configure the zones in the Aqara app. Use one appropriate physical sensor or zone per configured room. [Philips Hue setup](https://www.philips-hue.com/en-ca/explore-hue/works-with/apple-homekit/set-up) · [Aqara FP2 zones](https://www.aqara.com/eu/news-eu/aqara-adds-presence-sensor-fp2-to-its-smart-sensor-portfolio/)

## Apple Home automations

In Apple Home choose **+ → Add Automation**. Use **A Sensor Detects Something** for the physical sensor and **An Accessory Is Controlled** for a switch or lamp. Select the specific service under the room accessory. Leave automatic turn-off timers disabled on virtual inputs. See [Apple's automation guide](https://support.apple.com/en-us/102313).

| Scope                            | Trigger                              | Action                                                           |
| -------------------------------- | ------------------------------------ | ---------------------------------------------------------------- |
| Each room                        | Physical sensor detects presence     | Set **Occupancy Input** ON.                                      |
| Each room                        | Physical sensor reports no presence  | Set **Occupancy Input** OFF.                                     |
| Each room                        | **Lighting Permission** turns ON     | Run the two checks below, then turn off only this room's lights. |
| Each room using feedback         | The selected lamp or group turns OFF | Set **Lighting Feedback** OFF.                                   |
| Each room using feedback         | The same lamp or group turns ON      | Set **Lighting Feedback** ON.                                    |
| Once per home if using Away Mode | Last resident leaves home            | Set **Away Mode** ON.                                            |
| Once per home if using Away Mode | First resident arrives home          | Set **Away Mode** OFF.                                           |

For arrival and departure rules, select your home and include everyone whose presence should count. Check location sharing on each participating device. Keep **Global Coordination** ON. No additional rules are needed for night hours, linked rooms or the expiry of a hold. The [two-room example](#two-room-example) uses ten automations (six basic rules, two feedback rules in Cuisine and two for Away Mode). Reuse existing rules that already do the same job.

### Why convert the shutoff rule to a shortcut?

**Lighting Permission** turning ON tells the hub when to start the rule. Someone might return before the hub runs the action. The physical sensor may already show presence while its separate automation is still updating the plugin. A manual override can also have revoked permission. Checking both values just before shutoff covers these two cases.

1. For the third rule only, choose **Cuisine Lighting Permission** turning ON. On the action selection screen, scroll down and choose **Convert To Shortcut** if available. Use a home automation. [Apple's shortcut instructions](https://support.apple.com/en-gu/guide/shortcuts/apd2a290f633/9.0/ios/26)
2. Add an **If** that reads the current state of **Cuisine Lighting Permission**. Continue only if it is ON.
3. Inside that branch, add another **If** that checks the **physical** kitchen sensor for an explicit absence. **Occupancy Status** is the plugin's own reading and cannot provide this independent check.
4. Put the action to turn off the kitchen lights inside the second **If**. Leave both **Otherwise** branches empty. If a read fails or the result is unknown, leave the lights alone.

The plugin already handles the delay. Do not add a wait. If an existing rule checks both conditions, keep it. If Apple Home cannot read both values, use the [Eve rule](#eve-rules) instead. Use only one shutoff rule per room. A cached reading can still be stale, and the plugin cannot recall a command already issued.

### Check the setup

1. Before enabling shutoff, walk into and out of each room. Check that **Occupancy Input** follows the sensor and **Occupancy Status** clears after debounce. Only the physical sensor rules should write to **Occupancy Input**. Never feed **Lighting Permission** or **Occupancy Status** back into it.
2. Walk back in before the countdown ends. **Lighting Permission** should stay OFF. Leave again and meet the linked condition if enabled. Expect one ON event after the full delay.
3. With feedback enabled, verify that an actual OFF then ON during absence activates **Manual Override** when protection is enabled. Check that the two feedback rules control only the virtual input.
4. After a restart, trigger a fresh sensor cycle. Verify **Away Mode** is OFF and check the restored **Global Coordination** and **Manual Override** switches.

### Eve rules

Use the two Aqara-to-input automations above, or create equivalent Eve rules with scenes that set the respective virtual input to ON or OFF. For shutoff, create a rule triggered by **Lighting Permission = ON**. Add value conditions for **Lighting Permission = ON** and for **no presence on the physical Aqara sensor**. Set the action to a scene that turns that room's Hue lights off. Where useful, also require the target Hue light or group to be on. Use a single shutoff rule per room, even if you edit it from both apps. [Eve rules and scenes](https://www.evehome.com/en-us/eve-app)

## Troubleshooting and FAQ

**Why did a lamp stay on after restarting Homebridge?** An automation that reports only changes may send no input until the physical sensor changes. Trigger a real presence-to-absence cycle, or use a Home automation that reads the physical sensor and reports its current state when you run it. Keep the room protected if that read fails.

**Why was my switch command rejected?** If the platform cannot start or publish its state, it blocks shutoff and rejects commands. Check the Homebridge logs, fix the configuration or service error and restart. A normal pause using Global Coordination still accepts inputs.

**Why did the light stay on after I left?** Check the input OFF event, the debounce and absence delays, both override switches and any linked room requirement. Confirm that the permission changed from OFF to ON and that the hub ran the rule. Enable detailed logging when checking reports. If the room remains vacant after one grant and you turn the light on manually, there is no second grant for that vacancy.

**Why did the light go out with someone in the room?** Check which automation ran. An older Hue, Aqara or HomeKit rule can still control the light. Remove overlapping shutoff rules for that room. A motion sensor may report clear while someone sits still, and even a presence sensor can miss events. Check the sensor and the last-minute shutoff conditions before re-enabling that room's rule.

**Can the plugin detect a disconnected Aqara sensor?** A silent transition-only input cannot distinguish a stable state from a missed report. `maxInputAgeSeconds` applies when a source reliably refreshes the plugin with real readings. Refreshing only a cached switch value cannot prove the source is alive. When the timeout expires, the engine revokes permission and reports unknown. HomeKit or an automation may also return cached data. Rechecking in the hub reduces timing races, and commands already issued by the hub cannot be cancelled by this plugin.

**Does Room Light Guard turn lights on or need Home Assistant?** Apple Home or Eve can keep the user's existing turn-on rules. Room Light Guard only coordinates its automatic shutoff permissions. It requires no Home Assistant, cloud account, or extra pairing for native HomeKit devices. The Homebridge bridge and Apple's hub still communicate over the home network.

**Can it detect a manual lamp change?** Use Manual Override before a period when the light should stay untouched. Optional Lighting Feedback can start an override on an observed OFF to ON change during absence if you enable relighting protection. HomeKit light-state changes alone do not identify a manual change versus an automated one.

**Does it support direct device control?** This release uses HAP services and HomeKit automations. Future work could add an explicitly configured local bridge adapter, such as Hue, and periodic input adapters with source timestamps and availability information. Direct control of accessories paired to Apple Home requires a separate supported mechanism. [HomeKit authorization](https://developer.apple.com/documentation/homekit/enabling-homekit-in-your-app) · [Philips Hue local API](https://developers.meethue.com/support/)

## Development

Run `npm ci --engine-strict`, then `npm run validate` for linting, formatting, TypeScript compilation and tests. The decision engine uses a simulated clock in tests. Homebridge integration tests exercise the actual Homebridge API, HAP characteristic reads and writes, accessory identity, and cache restoration. Use `npm run verify:pack` to build and inspect the actual package archive. A real HomePod or Apple TV with Apple Home or Eve is required to verify client presentation and end-to-end execution of the physical-device automations.

## Publishing

GitHub Actions runs lint, formatting, compilation, tests and archive checks on every supported Node.js line. The publication workflow uses npm Trusted Publishing with `publish.yml` and creates a GitHub release after verifying the npm package.

- For a beta, push the matching `vX.Y.Z-beta.N` tag or run **Publish to npm** on `main` with an exact beta version. In-repository, non-draft pull requests to `main` publish a uniquely numbered beta.
- For a stable release, update the manifest and lockfile, then push the matching `vX.Y.Z` tag. Only stable tags target `latest`.
- Keep the changelog up to date. Beta tags create prereleases without changing the latest GitHub release.
