<p align="center"><img src="brand/icon.svg" width="160" alt="Heliarch"></p>

# Heliarch

**Decide the sun.** A blueprint for building ESP32 and ESP8266 controllers, firmware and web UI together, for enclosed
living worlds: reef tanks, planted freshwater tanks, terrariums, greenhouses.

Heliarch is not a ready-made firmware. It is a set of precise instructions: describe your device in one YAML
file, follow the guide, and you get a controller that behaves and speaks like every other Heliarch device.

**[Try it in the browser](https://madeintaly.github.io/Heliarch/)**: write a profile, watch its day in 3D, use its app
on a simulated phone, tablet or computer, unplug a sensor and see what the protections do, share it all with a link.
No hardware and nothing to install.

![A reef tank lit by its profile, with the lamp above it](docs/preview.png)

Everything is optional: any number of light channels or no lamp at all, with or without fans, sensors, pumps and
heaters.

## With Claude Code

The repository is also a skill. Install it, then describe what you want in your own words:

```
git clone https://github.com/MadeinTaly/Heliarch ~/.claude/skills/heliarch
cd ~/.claude/skills/heliarch && npm install
```

> I keep a leopard gecko. I have an ESP32-C3, a heat mat and a small LED strip. Build me the controller.

It asks for the facts it cannot guess, writes the profile, builds and tests firmware and UI, and tells you what is left
to verify on the bench. Without it, the steps below are the same.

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
| [reef-8ch](profiles/reef-8ch.yaml) | eight light channels on an expander, dosing, top-off, leak detection |
| [freshwater](profiles/freshwater.yaml) | planted-tank light, CO₂ valve, heater |
| [terrarium](profiles/terrarium.yaml) | daylight, UVB, basking lamp, misting |
| [greenhouse](profiles/greenhouse.yaml) | grow light, ventilation, irrigation, heating |
| [d1-mini](profiles/d1-mini.yaml) | light and heater on an ESP8266, pins named as on the board |
| [unlit-vivarium](profiles/unlit-vivarium.yaml) | heat mat with a cooler night and misting, no lamp |
| [monitor](profiles/monitor.yaml) | readings only |

Pins and thresholds are examples. Choose yours for your wiring, your species and your equipment.

## Status

Version 0.1, a draft. The behaviour comes from a lamp controller in daily use on a reef tank, generalised to other
devices. The checker, app and playground are tested; no device has been built from these example profiles yet, so expect the contract to change before 1.0.

## Working on the app and the playground

`npm run device -- profiles/terrarium.yaml` opens the [app](app) with a pretend device behind it.

`npm run site` builds it into `dist`, to be served by any static server. It runs the same checker as the command line.

## Safety

These devices switch heat, water and mains power next to living animals. Software protections are a second line of
defence: always fit an independent thermostat or thermal cut-off on heaters, a fuse on every supply, and a
residual-current device on mains circuits. Leave mains wiring to someone qualified.

## License and attribution

Specification, guide, schema, profiles and brand are licensed under [CC BY 4.0](LICENSE). You may use, change and sell
what you build from them, as long as you credit the source. This line is enough, in the documentation or on the
device's information page:

> Based on [Heliarch](https://github.com/MadeinTaly/Heliarch) by MadeinTaly, CC BY 4.0

If you changed the specification, say so. The code in `tools` is under the [MIT license](tools/LICENSE).
