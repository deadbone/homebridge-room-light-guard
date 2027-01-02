# Room Light Guard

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

In `config.json`, place the platform block in `platforms`. `debug` enables detailed decisions in the Homebridge log. The `rooms` array is editable in Homebridge UI. Set `awayModeEnabled` at platform level to add **Away Mode** to the global accessory. The default is `false`.

Enter durations directly in whole seconds. The plugin accepts up to 2,147,483 seconds per field. Existing configurations keep their settings and service identifiers. All new options are off by default.

For example, enter `cuisine` as the **Room ID** and `Cuisine` as the **Accessory display name**. Uppercase letters in an ID such as `CuisineID` cause a validation error. The display name gives you controls such as **Cuisine Occupancy Input**. It can differ from the room name in Apple Home. Assign the accessory to a room in the Home app. Matching names do not link sensors or lights automatically.

| Room setting                   | Default          | Behavior                                                                                                                                                                                            |
| ------------------------------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                           | Required         | Unique, stable ID. Use up to 64 lowercase ASCII letters, digits, hyphens or underscores, starting with a letter or digit.                                                                           |
| `name`                         | Required         | Display name for the accessory and its controls. It does not select a room in Apple Home.                                                                                                           |
| `strategy`                     | `independent`    | `independent` uses the room's own vacancy and delay. `related-presence` also requires presence reported in at least one related room.                                                               |
| `relatedRoomIds`               | `[]`             | Existing room IDs, excluding this room. Required for `related-presence`.                                                                                                                            |
| `relatedPresenceWindowSeconds` | `0`              | Time to observe a linked room from the first absence report. Zero allows any time during that vacancy.                                                                                              |
| `nightDelayEnabled`            | `false`          | Use a separate absence delay during the configured night period.                                                                                                                                    |
| `nightStart`, `nightEnd`       | `22:00`, `07:00` | Local 24-hour times on the Homebridge host. Include the start and exclude the end. Use different times.                                                                                             |
| `nightAbsenceDelaySeconds`     | `120`            | Delay for a countdown that starts at night when enabled.                                                                                                                                            |
| `absenceDelaySeconds`          | `120`            | Full delay after the vacancy has passed debounce.                                                                                                                                                   |
| `debounceSeconds`              | `2`              | How long the input must remain OFF before the engine reports vacancy and begins the absence delay.                                                                                                  |
| `priority`                     | `0`              | Higher values publish first if permissions become ready in the same evaluation, with room ID as the tie-break. The home hub determines scene execution order.                                       |
| `manualOverrideEnabled`        | `true`           | Exposes the Manual Override switch for this room.                                                                                                                                                   |
| `manualOverrideSeconds`        | `900`            | Duration of the override. An ON write during an active hold leaves its deadline intact. Use OFF and then ON to start another hold.                                                                  |
| `maxInputAgeSeconds`           | `0`              | Optional timeout for a source that regularly writes its current state. Set it above debounce plus the longer of the enabled day and night delays. A value of `0` accepts transition-only reporting. |
| `lightingFeedbackEnabled`      | `false`          | Adds an optional switch for reporting observed lamp changes. Informational by default.                                                                                                              |
| `protectRelighting`            | `false`          | Start a manual override when a light comes back on during vacancy. Requires both `lightingFeedbackEnabled` and `manualOverrideEnabled`.                                                             |

For `related-presence`, presence in a linked room can be ongoing when the vacancy begins or received while that vacancy is pending. A brief confirmed presence counts for that same vacancy. The room's own absence delay still applies, and any return to that room ends the vacancy. If nobody goes to a linked room, for example when everyone leaves the home directly, the lights can remain on. Use `independent` in rooms where local vacancy alone should suffice.

### Optional controls

**Linked rooms.** With a 30-second related presence window, the first OFF opens the window. An occupied room already counts, as does a presence report 12 seconds later. The first detection at 30 seconds or later is too late. Repeated OFF reports do not extend the window. A detection within the window still counts if the absence delay is longer. Set the window to zero to keep the original behavior.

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

The room services are grouped under one HomeKit accessory. In your app, select the specific service in the trigger, condition, or action picker. If Maison displays a composite tile, try showing the services as separate tiles where the app offers that option, or select the service in Eve. HomeKit has a [150-accessory limit per bridge](https://developers.homebridge.io/homebridge/index.html#limitations).

### Identifying the switches in Eve

The plugin supplies both `Name` and `ConfiguredName` for each service. For example, on **Cuisine**, send the sensor state to **Cuisine Occupancy Input**, use **Cuisine Lighting Permission** to trigger shutoff and turn on **Cuisine Manual Override** to keep lights on temporarily. Eve may still label the on/off value **Power** under each heading. Avoid identifying switches by their order or number.

After updating, restart Homebridge and reopen Eve. Existing services keep their identifiers. Generated labels follow changes to the accessory display name, and custom configured names saved in the Homebridge cache are preserved. If generic labels persist, check the services in Apple Home before assigning any rules. Keep the same room ID and pairing.

**Waiting for the first reading.** On startup, **Occupancy Status** is inactive without a fault. HomeKit has only two occupancy values. Apps may show the default or the last cached value while the sensor is inactive. The plugin ignores that value and keeps **Lighting Permission** OFF. An ON report to **Occupancy Input** activates the sensor immediately. An OFF report activates it once the debounce period has passed. A restart alone never signals a departure.

**General fault (code 1).** Check the Homebridge log for a configuration or service failure, or a report older than `maxInputAgeSeconds`. After a timeout, a fresh confirmed reading clears the fault. For a sensor automation that reports only changes, keep the default age limit of zero.

When a manual override starts or coordination is paused, pending permission is withdrawn. When permission can be evaluated again, a still-vacant room that has yet to receive a grant starts a full absence delay. Previously granted vacancies are not granted again just because a control was toggled. After a restart, the global switch and active manual holds are restored from Homebridge's accessory cache. Occupancy, lamp feedback and in-progress absence timers are discarded. A room stays protected until Homebridge receives a new occupancy write.

## Four rooms with Aqara and Hue

Use the provided [four-room platform block](examples/four-rooms.platform.json) for **Salon (Living Room)**, **Cuisine (Kitchen)**, **Chambre (Bedroom)** and **Bureau (Office)**. The Kitchen example requires vacancy plus presence observed in the Living Room or Office. The other rooms use their own absence timers.

Add the Hue lights through the Hue Bridge in Apple Home. Add the corresponding Aqara presence sensors to the same home. Aqara FP2 zones can be exposed as presence sensors in Apple Home after you configure the zones in the Aqara app. Use one appropriate physical sensor or zone per configured room. [Philips Hue setup](https://www.philips-hue.com/en-ca/explore-hue/works-with/apple-homekit/set-up) · [Aqara FP2 zones](https://www.aqara.com/eu/news-eu/aqara-adds-presence-sensor-fp2-to-its-smart-sensor-portfolio/)

### Apple Home automations

1. In **Automation**, add a sensor automation for the room's physical Aqara sensor. Select the event for detected presence and set that room's **Occupancy Input** to **ON**.
2. Add a second automation for the same sensor when presence stops. Set the same **Occupancy Input** to **OFF**. Verify both transitions reach the plugin before attaching any lights. A motion-only input can miss an occupant who is still.
3. Add a single shutoff automation triggered when the room's **Lighting Permission** turns **ON**. If the necessary states are available on your setup, choose **Convert To Shortcut** and use a condition to check that permission is still ON and the **physical Aqara sensor** reports no presence. Only inside that branch, turn off that room's Hue lights. If the accessory state cannot be obtained, leave the lights alone. If those conditions are unavailable in Maison, use the Eve rule below. [Apple Home automations](https://support.apple.com/guide/iphone/use-automations-iph6d50ec543/ios) · [Home automations in Shortcuts](https://support.apple.com/guide/shortcuts/create-a-new-home-automation-apd2a290f633/ios)

For example, when a person leaves the Cuisine for the Salon, the Cuisine input must report OFF and the Salon input ON. The Cuisine permission is granted only after its full delay. The Salon stays protected. The Chambre and Bureau are evaluated from their own inputs. Repeat the setup for all four rooms and keep each shutoff action scoped to its own lights.

Only source automations should write Occupancy Input. Keep Lighting Permission and Occupancy Status out of rules that write back to that input. The plugin deduplicates repeated states and acts on the order in which reports arrive. HomeKit switch writes provide no sensor timestamp, so the plugin cannot reconstruct a delayed or misordered report.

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

Run `npm ci --engine-strict`, then `npm run validate` for linting, formatting, TypeScript compilation and tests. The decision engine uses a simulated clock in tests. Homebridge integration tests exercise the actual Homebridge API, HAP characteristic reads and writes, accessory identity, and cache restoration. Use `npm run verify:pack` to build and inspect the actual package archive. A real HomePod or Apple TV with Maison or Eve is required to verify client presentation and end-to-end execution of the physical-device automations.

## Publishing

GitHub Actions runs lint, formatting, compilation, tests and archive checks on every supported Node.js line. The publication workflow uses npm Trusted Publishing with `publish.yml` and creates a GitHub release after verifying the npm package.

- For a beta, push the matching `vX.Y.Z-beta.N` tag or run **Publish to npm** on `main` with an exact beta version. In-repository, non-draft pull requests to `main` publish a uniquely numbered beta.
- For a stable release, update the manifest and lockfile, then push the matching `vX.Y.Z` tag. Only stable tags target `latest`.
- Keep the changelog up to date. Beta tags create prereleases without changing the latest GitHub release.
