# HTTP interface of the firmware

What the firmware in [firmware/](../firmware/README.md) answers today, version 1.10.0. The [contract](../SPEC.md#5-http-api) describes where it is going:
`POST /api/fields`, `GET /api/days` and what concerns the profile are already the same, the rest is older.

JSON, on port 80 of the local network. **Plain HTTP: never expose it to the Internet.** Errors answer 4xx with `{"error": "reason"}`, sometimes with the
`field` that is wrong, and change nothing.

```
curl http://my-light.local/api/state
curl -X POST http://my-light.local/api/fields -d '{"values": {"white": 20}, "hold_min": 30}'
curl -X POST http://my-light.local/api/auto -d '{}'
```

## Light

| Request | Body | What it does |
|---|---|---|
| `POST /api/fields` | `{"values": {"white": 40, "effect": "clouds"}, "hold_min": 30}` | lights by id, `intensity`, `mode` (`auto`, `manual`, `off`), `effect`. All or nothing. Without `hold_min` lights stay, an effect lasts 2 h. A running cycle goes on underneath. From 1.10.0 |
| `POST /api/color` | `{"white": 40, "fade_ms": 800, "hold_min": 30}` | lights by key, with a fade of up to 10 minutes. Without `hold_min` it ends a running cycle, unless `keep_exp: true` |
| `POST /api/auto` | `{}` | back to the day |
| `POST /api/effect` | `{"name": "storm", "intensity": 60, "speed": 50, "duration_s": 1200}` | `clouds`, `rain`, `lightning`, `storm`, `ripple`, `fog`. `duration_s: 0` goes on until stopped |
| `POST /api/effect/stop` | `{}` | fades the effect out |
| `GET /api/effects` | | the effects, with a description |

`key` and `id` of a light are the same thing in most profiles. They differ only where an output has a `key` of its own.

## Day

| Request | What it does |
|---|---|
| `GET /api/schedule` | the day as steps: `From`, `To`, `DeltaSeconds`, `Time` |
| `GET /api/schedule?src=1` | the text it was last sent, with names and effects |
| `POST /api/schedule` | a new day. It ends a running cycle |
| `GET`, `POST /api/days` | days kept for later. The device only stores them: `{"days": [], "mine": [{"name", "points"}]}`, up to 3.8 KB |
| `GET /api/experimental` | the state of the cycles |
| `POST /api/experimental/acclimation` | `{"active": true, "weeks": 4, "startPct": 50, "day": 1}` |
| `POST /api/experimental/treatment` | `{"active": true, "type": "blackout"}`, one of the cycles of the profile |

The short way to send a day, at most 32 points. The light reaches a point in the `ramp_min` minutes **after** `at`: in a profile it is the
opposite, `ramp_min` ends at `at`.

```json
{"points": [
  {"at": "09:00", "white": 60, "red": 40, "ramp_min": 60, "fx": {"name": "clouds", "intensity": 40, "speed": 50}},
  {"at": "20:00", "white": 0, "red": 0, "ramp_min": 45}
]}
```

## State

`GET /api/state` is what the app reads every two seconds. The parts that matter most:

| Key | Content |
|---|---|
| `mode` | `AUTO` or `MANUAL`; `manual_left_s` is how long by hand still lasts, 0 = no end |
| `time`, `time_ok` | local time, and whether it is the real one |
| `base` | the level of each light before effects and intensity |
| `out` | the same with intensity |
| `duty` | what each pin is given, after curve, effects and protections |
| `effect` | `null`, or name, intensity, seconds left and who started it |
| `temp`, `thermal`, `fan`, `cooling` | probe on the lamp, protection from overheating and the fan that cools the lamp; `temp` is `null` without a reading |
| `exp` | the cycle: `active`, light in %, minutes taken from the day |
| `ble` | only on a gateway: state of the connection, model, colours the lamp does not have |
| `uptime`, `reset_reason`, `heap`, `rssi` | health |

| Request | Content |
|---|---|
| `GET /api/history?since=N` | `{seq, next, samples[]}`, one every 10 minutes for 3 days, 40 at a time: ask again with `since=next` while `next < seq` |
| `GET /api/log?since=N` | `{seq, lines[]}`; `/log` is the same as plain text |
| `GET /api/gpio` | the pins in `watch` |
| `GET /api/i2c` | what answers on the I²C bus |

## Configuration

| Request | What it does |
|---|---|
| `GET`, `POST /api/config` | what can change without an import: `masterPower`, `gamma`, `effects_enabled`, `effects_cap`, `pwm_hz`, `mqtt`, `ui_url`, `tz` with `tz_name`, `access`, `nickname`, `theme`, and `cal`, 0 to 100 for each light |
| `GET /api/profile` | `{configured, fw, chip, revert, profile}`, without passwords |
| `POST /api/profile` | a new configuration, then a restart. The app prepares its body: import from there |
| `GET`, `POST /api/tank` | the drawing of the tank, up to 6 KB; `null` goes back to the one of the profile |
| `POST /api/fan` | mode, margin and calibration of the fan that cools the lamp |
| `POST /api/thermal/unlock` | releases the thermal lock, once it is cool |
| `POST /api/time` | `{"epoch": 1700000000}`, for a network without Internet |
| `POST /update` | a firmware image, as a form: `curl -u admin:PASSWORD -F image=@heliarch-1.10.0-esp32.bin http://my-light.local/update` |
| `POST /api/revert` | starts the previous image again |

`/api/profile`, `/api/revert` and `/update` always want the user `admin` and the password.

## Password

While `access` is `open` nothing else asks for it. With `light` or `look`:

```
curl -X POST http://my-light.local/api/login -d '{"password": "mine"}'        # {"token": "..."}
curl -X POST http://my-light.local/api/fields -H 'Authorization: Bearer TOKEN' -d '{"values": {"white": 20}}'
```

With `light`, whoever has no password may use `/api/color`, `/api/auto` and the two of effects, for 2 hours at most; `/api/fields` is for the owner. One wrong
password a second is all it accepts. A new password, `POST /api/password`, cancels the tokens given before.
