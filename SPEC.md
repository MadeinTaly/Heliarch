# Heliarch device contract, version 1 (draft)

MUST, SHOULD and MAY have their usual RFC 2119 meaning.

## 1. Profile

A profile is a JSON file that follows [profile.schema.json](profile.schema.json). It is the single source of truth:
firmware tables, the field list and the UI are all derived from it.

| Section | Content |
|---|---|
| `id`, `name`, `kind` | identity; `id` is the default and MUST be changeable per unit, so two equal devices can share a network |
| `board` | chip |
| `outputs` | what the device drives: `pwm` (0–100 %) or `relay` (on/off), each with a `role` and a `safe` value |
| `sensors` | what it measures, with the valid range and the age after which a reading is stale |
| `controls` | automatic loops: one sensor holds one output between `low` and `high` |
| `protections` | limits that override everything else |
| `schedule` | the day: outputs it drives and default points |
| `year` | optional: day length and intensity through the seasons |

## 2. Fields

Every device exposes a flat list of fields. `tools/heliarch.mjs describe` is the reference derivation.

| Source | Field id | Type | Access |
|---|---|---|---|
| `pwm` output | output id | number, 0–100 % | rw |
| `relay` output | output id | boolean | rw |
| sensor | sensor id | number, sensor unit | r |
| control | `<control>_low`, `<control>_high` | number, within `limits` | rw |
| protection | `<protection>_fault` | boolean | r |
| system | `mode` | `auto`, `manual`, `off` | rw |
| system | `intensity` (only with `light` outputs) | number, 0–100 % | rw |
| system | `rssi`, `uptime` | number | r |

A field has `id`, `label`, `type`, `access`, `role`, and where they apply `unit`, `min`, `max`, `step`, `options`.

- Ids match `^[a-z][a-z0-9_]*$`, are unique within the device and MUST NOT change meaning between firmware versions.
- An unavailable value is `null`, never `0` and never the last known value.
- Output fields report what is really being driven, after protections and `intensity`.
- Clients MUST ignore fields and properties they do not know.

## 3. Who wins

From strongest to weakest, evaluated separately for each output:

1. **Protection.** Nothing overrides it: no manual command, schedule, control or central system.
2. **`off` mode.** Every output goes to its `safe` value.
3. **Manual.** A written output stays manual until its hold expires or it is returned to auto. The `max_on_s` and `min_off_s` of its control still apply.
4. **Control.**
5. **Schedule.** Light outputs are then scaled by `intensity`.

A protection changes only what is driven. When it clears, the previous mode, schedule and manual holds are intact.

## 4. Behaviour

- **Boot.** Outputs start at `safe` before networking begins. PWM outputs then ramp to their target over 60 s.
- **Offline first.** Schedule, controls and protections run on the device. Losing Wi-Fi, broker or central system changes nothing.
- **Time.** NTP with a POSIX timezone rule. Without a valid time, scheduled outputs stay at `safe`; controls and protections keep running.
- **Schedule.** Points repeat every 24 h of local time. A point sets values at `at`, reached by a linear ramp that starts `ramp_min` earlier. Relays switch at `at`.
- **Year.** Between two entries `day_min` and `intensity` are interpolated linearly by date, wrapping at new year. `day_min` stretches or shrinks the schedule around its midpoint; `intensity` multiplies light outputs.
- **Controls.** With `action: "raise"` (heater, mister) the output turns on below `low` and off above `high`; with `"lower"` (cooler, fan) on above `high` and off below `low`. `max_on_s` forces the output off, `min_off_s` keeps it off; both also apply to manual commands, so nobody can flood a tank by forgetting a valve. If the sensor is stale, the output goes to `safe`.
- **Protections.** Trip beyond `above` or `below`, or when the sensor is stale if `on_stale` is true. They release at `clear`. After `latch_after` trips within 24 h they stay tripped until unlocked.
- **Storage.** Configuration, schedule and manual holds survive a restart. An invalid write is rejected whole and leaves the previous state intact.

## 5. HTTP API

JSON over the local network. Every `POST` MUST carry `Content-Type: application/json`. Errors answer 4xx with
`{"error": "readable reason", "field": "id"}`.

| Request | Purpose |
|---|---|
| `GET /api/device` | descriptor: `{heliarch, id, name, kind, fw, fields[]}` |
| `GET /api/state` | current values, see below |
| `POST /api/fields` | `{"values": {"white": 40}, "hold_min": 30}`; all or nothing. `hold_min` applies to outputs, `0` or absent means until returned to auto |
| `POST /api/auto` | `{"outputs": ["white"]}`; an empty object returns every output to auto and sets `mode` to `auto` |
| `GET`, `POST /api/schedule` | `{"points": [{"at": "09:00", "values": {"white": 60}, "ramp_min": 60}]}` |
| `GET`, `POST /api/config` | name, id, timezone, MQTT, token. Secrets are write-only: reads return `true` or `false` |
| `GET /api/history?since=N` | `{seq, next, samples[]}`, paged: repeat with `since=next` while `next < seq` |
| `GET /api/log?since=N` | `{seq, lines[]}` |
| `POST /api/protections/unlock` | `{"id": "overheat"}`; refused while the cause persists |
| `POST /api/time` | `{"epoch": 1700000000}`; used only when the device has no time |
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

When a token is configured, every `POST` MUST carry `Authorization: Bearer <token>`. The device MUST NOT enable CORS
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
