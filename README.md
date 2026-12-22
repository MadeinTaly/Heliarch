<p align="center"><img src="brand/icon.svg" width="160" alt="Heliarch"></p>

# Heliarch

**Decide the sun.** A blueprint for building ESP32 controllers, firmware and web UI together, for enclosed
living worlds: reef tanks, planted freshwater tanks, terrariums, greenhouses.

Heliarch is not a ready-made firmware. It is a set of precise instructions: describe your device in one JSON
file, follow the guide, and you get a controller that behaves and speaks like every other Heliarch device.

## How it works

1. **Describe** the hardware in a [profile](profiles): outputs, sensors, automatic controls, protections, daily schedule.
2. **Check** it: `npm install && npm run check -- profiles/my-device.json`
3. **See its fields**: `npm run describe -- profiles/my-device.json`
4. **Build** firmware and UI by following [GENERATE.md](GENERATE.md), against the contract in [SPEC.md](SPEC.md).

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
| [marine](profiles/marine.json) | three-channel reef light, heatsink fan, water temperature |
| [freshwater](profiles/freshwater.json) | planted-tank light, CO₂ valve, heater |
| [terrarium](profiles/terrarium.json) | daylight, UVB, basking lamp, misting |
| [greenhouse](profiles/greenhouse.json) | grow light, ventilation, irrigation, heating |

Pins and thresholds are examples. Choose yours for your wiring, your species and your equipment.

## Status

Version 0.1, a draft. The behaviour comes from a lamp controller in daily use on a reef tank, generalised to other
devices. No device has been built from these example profiles yet, so expect the contract to change before 1.0.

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
