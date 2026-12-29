# Heliarch device contract, version 1 (draft)

MUST, SHOULD and MAY have their usual RFC 2119 meaning.

## 1. Profile

A profile is a YAML or JSON file that follows [profile.schema.json](profile.schema.json). It is the single source of truth:
firmware tables, the field list and the UI are all derived from it. A device receives it with its first flash or when it is
imported, and stores it. From then on its own memory is the truth: thresholds, schedule and the active preset, effect and
cycle change at run time, and an export returns the profile with the values in use.

Only the identity, `board` and at least one output or sensor are required. A device may have no lamp, no fan, no
sensor or no output. What is absent from the profile MUST be absent from fields, API and UI.

The sections answer five questions, in this order. An export always writes them so.

| Section | Content |
|---|---|
| | **Who it is** |
| `id`, `name`, `nickname`, `kind` | identity, see [Names](#names); `id` is the default and MUST be changeable per unit, so two equal devices can share a network |
| | **How it looks in the app** |
| `habitat` | optional: the sample tank the app draws, or `none` |
| `tank` | optional: the keeper's own tank, drawn instead of the sample one. A drawing: it moves no output. Its words are in [skills/heliarch-tank](skills/heliarch-tank/SKILL.md) |
| `theme` | optional: colours and emblem, `heliarch`, `marine` or `discus` |
| `tank.icon` | optional: the emblem without the theme: `none`, `marine`, `discus` or a small picture as a data URI, up to 4096 characters |
| `features` | optional: `effects`, `cycles`, `preview`, `photo`, `updates`. All on; `false` takes one out of the app, and stops effects and cycles in the device too. `photo` also takes the level of each light. `slider_step`, 0.1 if missing, is how far the sliders of the outputs move in the app |
| | **What is wired** |
| `board` | `model`, one of [boards.json](boards.json), or just `chip` for a board not listed there. With a model, pins may be written as printed on the board: `pin: D5` |
| `channels` | the lights, the short way: one `{pin, color}` for each PWM channel, as many as are wired. `color` is a name (`red`, `royal blue`, `warm white`…), a wavelength (`660nm`) or a white (`4000K`); `name`, `max_w`, `min_duty` and how weather moves it, `shade`, `ripple` and `flash` in %, are optional. Each becomes an entry of `outputs`, and a missing schedule becomes a plain day to start from. Behind a Bluetooth gateway each takes `ble`, a colour of the lamp or up to 4, in place of `pin` |
| `ble_gateway` | optional: `{device}`, a lamp of [ble.json](ble.json) that speaks only Bluetooth, commanded without wires; `tank` picks one of several Mobius tanks. What the lamp cannot do, `without` in ble.json, is neither accepted in the profile nor offered by the app |
| `outputs` | everything the device drives, the long way: `pwm` (0–100 %) or `relay` (on/off), each with a `role` and a `safe` value, on a `pin` or on an expander `channel` |
| `lamp` | optional: what all the lights share, see [The lamp](#the-lamp) |
| `expanders` | optional: I²C PWM boards for more channels than the chip has |
| `sensors` | what it measures, with the valid range and the age after which a reading is stale |
| `cooling` | optional: the fan that cools the lamp, and the temperature of its heatsink. Role `fan` means this one; ventilation of an enclosure is role `other` |
| `controls` | automatic loops: one sensor holds one output between `low` and `high` |
| `protections` | limits that override everything else |
| `buttons` | optional: push buttons to ground. Short press: lights off, or back to the day. Held 10 s: Wi-Fi and password are forgotten and the setup network opens |
| `watch` | optional: pins only listened to, never driven |
| | **What it does** |
| `schedule` | the day: outputs it drives and default points |
| `presets` | optional: named light days |
| `effects` | optional: the weather the lights can play: only what is listed, `[]` for none. Left out with `channels`, all of it. The `moon` of a point is not weather and needs no mention |
| `moon` | optional: night light that follows the lunar phase, as each light's value at full moon |
| `year` | optional: day length and intensity through the seasons |
| `cycles` | optional: intensity programmes lasting days, such as acclimation or blackout |
| | **How it connects** |
| `firmware` | optional: network, broker, time zone, and the names Home Assistant shows |

### The lamp

```yaml
lamp: {freq_hz: 19531, gamma: 2.45, relay: {pin: 12}}
```

| Key | Content | If missing |
|---|---|---|
| `freq_hz` | PWM frequency, 100 to 40000. How to choose it: [hardware.md](references/hardware.md#chips) | 1000 |
| `gamma` | exponent between a value and its power: 1 is straight, 2.2 to 2.5 looks even to the eye | 1 |
| `max_duty` | highest duty in %, for drivers that switch off near 100 | 100 |
| `relay` | `{pin, active_low}`: the relay or transistor that feeds all the lights, as on many WLED controllers. It closes with the first light and opens 10 s after the last one | none |

One light may say otherwise on its own line, where the firmware can do it; [firmware/](firmware/README.md) has one timer and
one curve for all, and refuses it. Older profiles repeat these on every light, or have `relay` on its own: they are read as before and exported in this form.

### Names

Each name has one reader. When two seem to say the same thing, this table decides.

| Key | Example | Who reads it | Later |
|---|---|---|---|
| `id` | `reef-light` | machines: file name, saved settings, default network name | never change it: settings and history follow it |
| `name` | `Living room reef light` | Home Assistant and lists of devices | freely, with an import |
| `nickname` | `Marine` | people: browser tab and every page of the app, in capitals, next to the Heliarch brand. Up to 16 characters | from the app |
| `firmware.topic`, `hostname`, `access_point` | `reef` | MQTT, the local network, the setup Wi-Fi; `id` when missing | changing `topic` breaks the history in Home Assistant |
| `firmware.title` | `Reef` | title of the emergency page, only without a `nickname` | rarely needed |

### From the file to the lights

Each step is one file of [profile/](profile), used by the command line, the apps and the simulator alike.

| Step | File | What happens |
|---|---|---|
| read | `read.mjs` | the short forms are spelled out: every light an output, every default filled in, every label a GPIO |
| check | `check.mjs` | an unknown key or a wrong type is an error, never ignored; then pins free and safe for the chip, protections, points of the day |
| compile | `compile.mjs` | a small `config` of numbers and pins: the only part the firmware interprets |
| describe | `describe.mjs` | the fields that apps and Home Assistant see |
| write | `yaml.mjs` | the export, always in the same order |

The profile itself travels next to `config`, stored as it is and handed back to the app: drawing, labels and notes are for the app
alone. The device checks `config` again by itself, for its own chip, and changes nothing if anything is wrong.

**What people change later** is listed once, in `profile/settings.mjs`: name, limits, usual value, place in the profile. The
firmware, the export and the pretend devices all come from that table. A change is stored on the device and wins over the profile
until the next import, which replaces it; an export merges the two. The day and the drawing follow the same rule.

Optional output properties, `min_duty` in the short form too: `min_duty`, the duty in % at which the load starts, onto which values above 0 are mapped; `max_on_s`, the longest continuous time on, whatever turned it on. `max_w` is the power at 100 %. A `heater` MUST name in
`cutoff` the independent device that stops it, and needs a protection with `on_stale`. `note` is free text for driver,
voltage and fuse. Several `ds18b20` may share a pin when each has its `rom`.

Switches are sensors with driver `switch`, unit `0/1`, range 0 to 1. `1` means water present for `level` and `leak`, and
open for a door. Wire them so that a broken wire reads as the side that stops the pump.

## 2. Fields

Every device exposes a flat list of fields. `tools/heliarch.mjs describe` is the reference derivation.

| Source | Field id | Type | Access |
|---|---|---|---|
| `pwm` output | output id | number, 0–100 % | rw |
| `relay` output | output id | boolean | rw |
| sensor | sensor id | number, sensor unit | r |
| control | `<control>_low`, `<control>_high` | number, within `limits` | rw |
| protection | `<protection>_fault` | boolean | r |
| control with night thresholds | `<control>_night_low`, `<control>_night_high` | number, within `limits` | rw |
| `presets` | `preset` | `default`, preset ids, `custom` | rw |
| `effects` | `effect` | `none`, effect names | rw |
| `cycles` | `cycle` | `none`, cycle ids | rw |
| outputs with `max_w` | `est_power` | number, W: sum of `max_w` × driven value | r |
| system | `mode` (only with outputs) | `auto`, `manual`, `off` | rw |
| system | `intensity` (only with `light` outputs) | number, 0–100 % | rw |
| system | `rssi`, `uptime` | number | r |

A field has `id`, `label`, `type`, `access`, `role`, and where they apply `unit`, `min`, `max`, `step`, `options`.
Lights also carry their `peak_nm` or `cct_k`, and outputs their `max_w`, so that a client can draw the real colour of a day.

- Ids match `^[a-z][a-z0-9_]*$`, are unique within the device and MUST NOT change meaning between firmware versions.
- An unavailable value is `null`, never `0` and never the last known value.
- Output fields report what is really being driven, after protections and `intensity`.
- Clients MUST ignore fields and properties they do not know.

## 3. Who wins

From strongest to weakest, evaluated separately for each output:

1. **Protection.** Nothing overrides it: no manual command, schedule, control or central system.
2. **`off` mode.** Every output goes to its `safe` value.
3. **Manual.** A written output stays manual until its hold expires or it is returned to auto. The `max_on_s` of the output and the `max_on_s` and `min_off_s` of its control still apply.
4. **Control.**
5. **Schedule.** Light outputs are then multiplied by `year`, `cycle` and `intensity`, and the effect is applied last.
   `moon` is the least value of the lights it names, so there is no dark gap at dawn; `cycle` and `intensity` scale it too.

Writing `mode: manual` holds every output at its present value. A protection that forces an output on ignores `max_on_s`.

A protection changes only what is driven. When it clears, the previous mode, schedule and manual holds are intact.

## 4. Behaviour

- **Without a configuration** no output is driven. The device opens its setup network and waits for a profile.
- **Boot.** Outputs start at `safe` before networking begins. PWM outputs then ramp to their target over 60 s.
- **Offline first.** Schedule, controls and protections run on the device. Losing Wi-Fi, broker or central system changes nothing.
- **Time.** NTP with a POSIX timezone rule. Without a valid time, scheduled outputs stay at `safe`; controls and protections keep running.
- **Schedule.** Points repeat every 24 h of local time. A point sets values at `at`, reached by a linear ramp that starts `ramp_min` earlier,
  or at the previous point of the same output if that is later. An output a point does not name is not affected by it. Two points may share a time if they name different outputs;
  otherwise they are at least 30 minutes apart, and the checker refuses closer ones: a fast change is a ramp, a short one a pulse with `for_s`.
  `name` is a label for people. `effect` plays from that point to the next; `moon` scales the light by tonight's phase.
  When clocks change, a time that does not exist is skipped and a time that repeats counts once. Relays switch at `at`; with `for_s` they
  switch back off after that many seconds. A pulse missed while the device was off or had no time is skipped, never
  replayed: a late dose could double the next one.
- **Year.** Between two entries `day_min` and `intensity` are interpolated linearly by date, wrapping at new year. The
  longest stretch of the schedule with a `light` on, from a tenth of its brightest level and from 2 %, which may cross midnight, becomes `day_min` long around the same
  midpoint; the rest of the day fills what remains. Only `light` and `uv` outputs move, everything else keeps its clock
  time. `intensity` multiplies `pwm` lights, not the moon.
- **Controls.** With `action: "raise"` (heater, mister) the output turns on below `low` and off above `high`; with `"lower"` (cooler, ventilation) on above `high` and off below `low`. `max_on_s` limits continuous time on: when it expires the output goes off for `min_off_s`, then may start again if still
  called for (`min_off_s: 0` means no real limit). For an output without a control, it stays off until the next command
  or schedule point, even with the same value. Both also apply to manual commands, so nobody can flood a tank by forgetting a valve. If the sensor is stale, the output goes to `safe`.
- **Night.** Between `from` and `to` a control uses its night `low` and `high`; without them its output stays at `safe`,
  so a basking lamp does not heat a sleeping animal. Without a valid time the day thresholds apply.
- **Protections.** Trip beyond `above` or `below`, or when the sensor is stale if `on_stale` is true. They release at `clear`.
  From boot to the first reading the forced values apply without counting as a trip, until `stale_s` has passed. After `latch_after` trips within 24 h they stay tripped until unlocked.
- **Presets.** A preset replaces the light values of the schedule and nothing else: pumps and valves keep their points.
  An export made while one is active keeps the schedule of the profile.
  Lights a preset does not name are 0. Editing the light points sets `preset` to `custom`, which cannot be written directly; `default` restores the profile's.
- **Effects.** They play on `pwm` lights only, never on role `uv`, and only darken the scheduled light. Lightning alone may
  exceed it, for less than 300 ms at a time and never while a protection is active, a light is manual or the schedule is
  dark. An effect stops after 2 h unless started with a longer `hold_min`. Clients MUST warn that lightning flashes.
- **Cycles.** Writing `cycle` starts it today; each step moves linearly over its `days`, one value per
  local day: `from` % on its first day, `to` % on its last (`to` if it lasts one day). After the last step the field returns to `none`. The start date survives a restart.
- **Storage.** Configuration, schedule, manual holds, latched protections and the last pulse fired survive a restart;
  `min_off_s` counts again from boot. An invalid write is rejected whole and leaves the previous state intact.

## 5. HTTP API

JSON over the local network. Every `POST` MUST carry `Content-Type: application/json`. Errors answer 4xx with
`{"error": "readable reason", "field": "id"}`.

| Request | Purpose |
|---|---|
| `GET /api/device` | descriptor: `{heliarch, id, name, nickname, kind, theme, fw, fields[]}`, plus `habitat`, `tank`, `features`, `year` and `moon` when there are. Without `nickname` the device cannot store one |
| `GET /api/state` | current values, see below |
| `POST /api/fields` | `{"values": {"white": 40}, "hold_min": 30}`; all or nothing. `hold_min` applies to outputs and `effect`, `0` or absent means until returned to auto, or 2 h for `effect` |
| `POST /api/auto` | `{"outputs": ["white"]}`; an empty object returns every output to auto and sets `mode` to `auto` |
| `GET`, `POST /api/schedule` | `{"points": [{"at": "09:00", "values": {"white": 60}, "ramp_min": 60}]}`; points may carry `for_s` |
| `GET`, `POST /api/days` | optional: days kept for later, `{"days": [], "mine": [{"name", "points"}]}`. The device only stores them, an import clears them. A client keeps the keys it does not know |
| `GET`, `POST /api/config` | name, id, nickname, theme, timezone, MQTT, token. An empty nickname or theme removes it. Secrets are write-only: reads return `true` or `false` |
| `GET`, `POST /api/tank` | `{"tank": {…}}`, up to 6 KB, no restart; `null` goes back to the one of the profile |
| `GET /api/history?since=N` | `{seq, next, samples[]}`, paged: repeat with `since=next` while `next < seq` |
| `GET /api/log?since=N` | `{seq, lines[]}` |
| `POST /api/protections/unlock` | `{"id": "overheat"}`; refused while the cause persists |
| `POST /api/time` | `{"epoch": 1700000000}`; used only when the device has no time |
| `GET /api/profile` | `{configured, fw, chip, revert, profile}`: the profile in use, never with a password |
| `POST /api/profile` | a new configuration, always authenticated. Checked whole before anything changes; then the device restarts with its outputs at `safe` |
| `POST /api/revert` | back to the previous firmware image, always authenticated; refused when there is none |
| `POST /update` | firmware image, always authenticated |

```json
{
  "id": "reef-light", "fw": "1.0.0", "time": 1700000000, "time_ok": true, "mode": "auto",
  "fields": { "white": 60, "blue": 100, "water_temp": 25.4, "overheat_fault": false },
  "manual": { "white": 1700001800 },
  "faults": [{ "id": "overheat", "since": 1700000000, "latched": false }],
  "schedule_hash": "5f1c2a90"
}
```

`manual` maps each held output to its expiry, or to `0` when it has none.

Access is open unless the owner protects it with `firmware.access`: `light` leaves only light and effects to whoever has no password, for 2 hours at most,
and `look` leaves nothing. Then a refused request gets `401`, `POST /api/login {password}` answers `{token}`, and the owner's requests carry
`Authorization: Bearer <token>`. `GET /api/state` says `access` and `owner`. Secrets are not read back by whoever is not the owner. The device MUST NOT enable CORS
for arbitrary origins and MUST NOT be exposed directly to the internet.

## 6. MQTT

Optional, off until a broker is configured. Root topic: `heliarch/<id>`.

| Topic | Direction | Retained | Content |
|---|---|---|---|
| `…/status` | out | yes | `online`, or `offline` as last will |
| `…/device` | out | yes | same as `GET /api/device` |
| `…/state` | out | yes | same as `GET /api/state`; on change, at most once per second, and every 30 s |
| `…/event` | out | no | `{"time", "level", "code", "text"}` |
| `…/set` | in | no | same body as `POST /api/fields` |
| `…/auto` | in | no | same body as `POST /api/auto` |
| `…/result` | out | no | `{"ok": true}` or `{"ok": false, "error", "field"}` after each command |

Retained commands MUST be ignored: a stale one would replay at every reconnection.

## 7. Discovery and central systems

- mDNS service `_heliarch._tcp` with TXT records `id`, `kind`, `v` (contract version) and `fw`.
- MQTT: subscribe to `heliarch/+/device`.

A central system reads the descriptor, builds its controls from `fields`, follows `…/state` and writes through
`…/set`. It MUST treat the device as the authority: show the reported value, not the requested one. It SHOULD use
`hold_min` for temporary commands, so the device returns to its own schedule if the central system disappears.

### Home Assistant

Discovery messages are derived from the field list, with availability from `…/status`:

| Field | Entity |
|---|---|
| number, `r` | `sensor`, with `device_class` from the role where Home Assistant has one |
| number, `rw` | `number` |
| boolean, `r` | `binary_sensor`, `device_class: problem` for role `fault` |
| boolean, `rw` | `switch` |
| enum, `rw` | `select` |

Commands use a template that wraps the value, for example `{"values": {"white": {{ value }}}}`.

## 8. Versions

`heliarch` in the descriptor is the contract version. New fields, optional properties and endpoints do not change
it; removing or redefining any of them does. Firmware uses its own semantic version in `fw`.
