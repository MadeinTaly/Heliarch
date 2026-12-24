![Heliarch: controllers for aquariums, terrariums and greenhouses](docs/cover.jpg)

# Heliarch

**Created by [MadeinTaly](https://github.com/MadeinTaly)** · Copyright © 2026 MadeinTaly · [AGPL-3.0](LICENSE)

Open specification for ESP32 and ESP8266 controllers that manage lighting, temperature, humidity and dosing in
aquariums, terrariums and greenhouses.

A single YAML profile declares outputs, sensors, automatic controls, protections and the daily schedule. Firmware,
control app and wiring table are derived from it, and every device exposes the same self-describing interface over HTTP
and MQTT. Heliarch does not distribute prebuilt firmware.
A first firmware, configured only by the profile, is in [firmware/](firmware/README.md); the Italian
interface of the lamp it runs on is in [lamp-ui/](lamp-ui/README.md).

**[Open the simulator](https://madeintaly.github.io/Heliarch/)**: edit a profile with real-time validation, run its
24-hour schedule on a 3D reef, terrarium or planted tank, play ten days in nature prepared from published sources, operate the control app on a virtual device and verify how the protections respond to a sensor
failure. It runs in the browser, in English and Italian.

![Simulator with a reef tank, its lamp and the control app](docs/preview.png)

All components are optional: any number of light channels, or none, with or without fans, sensors, pumps and heaters.

## With Claude Code

The repository is also a skill. Install it, then describe the device to build:

```
git clone https://github.com/MadeinTaly/Heliarch ~/.claude/skills/heliarch
cd ~/.claude/skills/heliarch && npm install
```

> I keep a leopard gecko. I have an ESP32-C3, a heat mat and a small LED strip. Build me the controller.

The skill collects the missing details, writes the profile, builds and tests firmware and UI, and lists what remains to
be verified on the bench. The same steps can be followed manually, as described below.

## How it works

1. **Describe** the hardware in a [profile](profiles): outputs, sensors, automatic controls, protections, daily schedule.
2. **Check** it: `npm install && npm run check -- my-device.yaml`
3. **See its fields**: `npm run describe -- my-device.yaml`
4. **Build** firmware and UI by following [GENERATE.md](GENERATE.md), against the contract in [SPEC.md](SPEC.md).

## Supported boards

The profile names the board, and the checker knows its pins: which exist, which are safe at boot, which can read analog
signals and how many PWM channels there are. Any other board with one of these chips works by giving `chip` and GPIO numbers.

| Chip | Models |
|---|---|
| esp8266 | `nodemcu-v2`, `d1-mini` |
| esp32 | `esp32-devkit-v1`, `esp32-devkitc`, `d1-mini32` |
| esp32s2 | `lolin-s2-mini` |
| esp32s3 | `esp32-s3-devkitc-1`, `xiao-esp32s3` |
| esp32c3 | `esp32-c3-devkitm-1`, `esp32-c3-supermini`, `lolin-c3-mini`, `xiao-esp32c3` |
| esp32c6 | `esp32-c6-devkitc-1`, `xiao-esp32c6` |

ESP8266 suits small devices: few safe pins, one analog input, software PWM and no automatic rollback after an update.

## Every device exposes its fields

Each output, sensor and adjustable threshold becomes a **field** with an id, type, unit, limits and access mode.
Fields are listed at `GET /api/device` and published over MQTT, so a central system can discover a device it has
never seen, draw its controls and command it without device-specific code. Home Assistant discovery is derived
from the same list.

```json
{ "id": "water_temp", "label": "Water", "type": "number", "unit": "°C", "access": "r", "role": "temperature" }
```

## Example profiles

| Profile | Controls |
|---|---|
| [marine](profiles/marine.yaml) | three-channel reef light, heatsink fan, water temperature |
| [lamp-tc664](profiles/lamp-tc664.yaml) | three-channel reef lamp with an I2C fan, the one the [firmware](firmware/README.md) runs today |
| [reef-8ch](profiles/reef-8ch.yaml) | eight light channels on an expander, dosing, top-off, leak detection |
| [freshwater](profiles/freshwater.yaml) | planted-tank light, CO₂ valve, heater |
| [terrarium](profiles/terrarium.yaml) | daylight, UVB, basking lamp, misting |
| [leopard-gecko](profiles/leopard-gecko.yaml) | dim daylight, two hours of UVB, a cooler basking spot |
| [rainforest](profiles/rainforest.yaml) | daylight, UVB, scheduled misting and fog, ventilation |
| [greenhouse](profiles/greenhouse.yaml) | grow light, ventilation, irrigation, heating |
| [d1-mini](profiles/d1-mini.yaml) | light and heater on an ESP8266, pins named as on the board |
| [unlit-vivarium](profiles/unlit-vivarium.yaml) | heat mat with a cooler night and misting, no lamp |
| [monitor](profiles/monitor.yaml) | readings only |

Pins and thresholds are examples. Choose yours for your wiring, your species and your equipment.

## Status

Version 0.1, a draft. The behaviour comes from a lamp controller in daily use on a reef tank, generalised to other
devices. The checker, app and simulator are tested; no device has been built from these example profiles yet, so expect the contract to change before 1.0.

## Working on the app and the simulator

`npm run device -- profiles/terrarium.yaml` opens the [app](app) against a simulated device.

In the simulator, the three-channel reef light runs the production interface of the original lamp, loaded unchanged and
connected to the simulated device by [web/lamp.mjs](web/lamp.mjs). The other habitats use the generic app.

The 3D habitat lives in [scene/](scene/models/README.md). The app and the lamp interface load the same one to preview light and effects.

`npm run site` builds the simulator into `dist`, to be served by any static server. It runs the same checker as the command line.

## Safety

These devices switch heat, water and mains power next to living animals. Software protections are a second line of
defence: always fit an independent thermostat or thermal cut-off on heaters, a fuse on every supply, and a
residual-current device on mains circuits. Leave mains wiring to someone qualified.

## License and credit

Copyright © 2026 **MadeinTaly**. Specification, guide, schema, profiles, brand and code are free software under the
[GNU Affero General Public License, version 3](LICENSE).

- You may use, change and sell what you build from them.
- If you distribute it, or let people use a modified version over a network, you must give them the
  complete source code under the same license.
- As an additional term (section 7(b)), you must keep this line, in the documentation or on the device's
  information page:

> Based on [Heliarch](https://github.com/MadeinTaly/Heliarch) by MadeinTaly, AGPL-3.0

If you changed the specification, say so. The full terms and the third-party notices are in [NOTICE](NOTICE).
