# Home Assistant and MQTT

The day runs in the device. Home Assistant watches it, lends a hand and raises the alarm: if it stops, the light goes on as before.

## Connect it

Put the address of your broker in the profile, and import it:

```yaml
firmware:
  mqtt: mqtt://user:password@192.168.1.10:1883
```

Without a user it is `mqtt://192.168.1.10:1883`. TLS is not supported: keep the broker on your own network. The device appears by itself in
**Settings > Devices & services > MQTT**. If it does not, see [troubleshooting](troubleshooting.md#home-assistant-does-not-see-it).

**Whoever can write to the broker commands the light**, also when the app asks for a password: protect the broker.

## What you get

| Entity | What it does |
|---|---|
| Light | on and off, brightness of all the lights together, effects |
| One number for each colour, from 1.10.0 | holds that colour at the level you set, until **Back to schedule** |
| Back to schedule | a button: everything returns to the day |
| Effect, Mode, Light output, one sensor for each colour | what the device is really driving |
| Temperature, Fan, Fan speed, Cooling health, Fan mode, Fan margin | only for a lamp with its own cooling fan and probe: they are about the lamp, not the tank |
| Overheating, Thermal lock | only with a probe: use them for an alarm |
| Bluetooth | only for a [gateway](../firmware/README.md#bluetooth-gateway): whether the lamp is reachable |
| Wi-Fi signal, Last event | health, and the last line of the log |

The names can be yours: `firmware.names` in the profile. Bluetooth lamps have no effects, so none are offered.

**Brightness is not a light of the moment**: it is the `Intensity` of the app. It lowers the whole day, and stays until you raise it again. For
something temporary use the message below, which ends by itself.

## One message for everything

From 1.10.0 the device listens on `<id>/set`, where `<id>` is `firmware.topic`, or the `id` of the profile with `_` in place of `-`, cut at 15 characters.

```json
{"values": {"white": 20, "blue": 40}, "hold_min": 120}
```

- `values` takes the lights by their id, `intensity` (0 to 100), `mode` (`auto`, `manual`, `off`) and `effect`. A light you do not name stays as it is.
- `hold_min` is how long lights and effects last, then the day returns. Without it lights stay until **Back to schedule**, an effect for 2 hours.
- All or nothing: with one mistake nothing changes. The answer is on `<id>/result`, `{"ok": true}` or what is wrong.
- Do not retain it: the device ignores retained commands, or the last one would come back at every connection.

- `mode: auto` and `mode: off` do not go together with a light. At most 511 bytes: a longer message gets no answer.

A running cycle goes on underneath: when the light returns to the day, it is that of the cycle.

## Examples

Replace `my_light` with your topic, and the entities with yours.

Softer light during a film, and it comes back by itself:

```yaml
alias: Tank, film
triggers:
  - {trigger: state, entity_id: media_player.living_room, to: playing}
conditions:
  - {condition: time, after: "20:00:00"}
actions:
  - action: mqtt.publish
    data:
      topic: my_light/set
      payload: '{"values": {"white": 0, "blue": 8}, "hold_min": 150}'
```

A storm, now and then:

```yaml
alias: Tank, Saturday storm
triggers:
  - {trigger: time, at: "15:00:00"}
conditions:
  - {condition: time, weekday: [sat]}
actions:
  - action: mqtt.publish
    data: {topic: my_light/set, payload: '{"values": {"effect": "storm"}, "hold_min": 20}'}
```

An alarm when the lamp is too hot, or has been silent for ten minutes. **A controller that is dead cannot warn you: this one does.**

```yaml
alias: Tank, alarm
triggers:
  - {trigger: state, entity_id: binary_sensor.my_light_overheating, to: "on"}
  - {trigger: state, entity_id: sensor.my_light_mode, to: unavailable, for: "00:10:00"}
actions:
  - action: notify.notify
    data: {message: "The light of the tank needs a look: {{ trigger.to_state.name }} is {{ trigger.to_state.state }}."}
```

## Topics

| Topic | Way | Content |
|---|---|---|
| `<id>/status` | out, retained | `online`, or `offline` when it disappears |
| `<id>/state` | out, retained | what it drives, temperature, fan, faults; in `set` the levels asked for, before intensity and effects |
| `<id>/light/state` | out, retained | the light as Home Assistant wants it |
| `<id>/log` | out | each new line of the log |
| `<id>/history` | out, retained | three days of samples in binary form, read back after a restart. Do not touch it |
| `<id>/result` | out | the answer to `<id>/set` |
| `<id>/set` | in | the message above |
| `<id>/light/set` | in | `{"state": "OFF"}`, `{"brightness": 128}`, `{"effect": "clouds"}` |
| `<id>/auto` | in | anything: back to the day |
| `<id>/fan_mode/set`, `<id>/fan_margin/set` | in | `auto` or `margin`; 0 to 60 |

These are the topics of today's firmware. Those of the [contract](../SPEC.md#6-mqtt) start with `heliarch/`: they will come with a version that says so.
