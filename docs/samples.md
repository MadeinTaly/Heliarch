# Samples for aquariums, terrariums and greenhouses

One profile describes one tank. Download the closest one, open it in the
[simulator](https://madeintaly.github.io/Heliarch/) and adapt it. Pins and thresholds are examples: choose yours for your
wiring, your species and your equipment.

| Habitat | What the profile controls | Runs firmware/ | YAML |
|---|---|---|---|
| <img src="habitats/reef.jpg" width="260" alt="Reef tank"> | **Reef, simple**: three light channels, no sensor | yes | [reef-simple.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-simple.yaml) |
| | **Reef, white and blue**: two channels on a DOMRAEM controller sold with WLED | yes, wired like the author's marine tank | [domraem-reef.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-reef.yaml) |
| | **EcoTech Radion** over Bluetooth, eight channels, nothing to wire | yes, untested | [ecotech-radion.yaml](https://madeintaly.github.io/Heliarch/profiles/ecotech-radion.yaml) |
| | **Radion demo**, for a first try with the light off the tank: never above 10 % | yes, untested | [radion-demo.yaml](https://madeintaly.github.io/Heliarch/profiles/radion-demo.yaml) |
| | **Reef lamp**: three channels, the fan that cools the lamp, a probe on its heatsink, protection from overheating | yes, in daily use | [lamp-tc664.yaml](https://madeintaly.github.io/Heliarch/profiles/lamp-tc664.yaml) |
| | **Reef light**: three channels, the fan that cools the lamp, water temperature | not yet | [marine.yaml](https://madeintaly.github.io/Heliarch/profiles/marine.yaml) |
| | **Reef, eight channels**: PWM expander, dosing, top-off, leak detection | not yet | [reef-8ch.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-8ch.yaml) |
| <img src="habitats/planted.jpg" width="260" alt="Planted freshwater tank"> | **Planted tank strip**: RGB and two whites on a DOMRAEM controller | yes, untested | [domraem-pwm5.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-pwm5.yaml) |
| | **One white light** on a DOMRAEM controller sold with WLED | yes, wired like the author's discus tank | [domraem-white.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-white.yaml) |
| | **Planted tank with seasons**: three channels, shorter winter days, moonlight, a second day to choose | yes, untested | [planted-seasons.yaml](https://madeintaly.github.io/Heliarch/profiles/planted-seasons.yaml) |
| | **Freshwater**: planted-tank light, CO₂ valve, heater | not yet | [freshwater.yaml](https://madeintaly.github.io/Heliarch/profiles/freshwater.yaml) |
| | **Small tank**: light and heater on an ESP8266 | not yet | [d1-mini.yaml](https://madeintaly.github.io/Heliarch/profiles/d1-mini.yaml) |
| <img src="habitats/desert.jpg" width="260" alt="Desert terrarium"> | **Desert terrarium**: daylight, UVB, basking lamp, misting | not yet | [terrarium.yaml](https://madeintaly.github.io/Heliarch/profiles/terrarium.yaml) |
| <img src="habitats/gecko.jpg" width="260" alt="Leopard gecko terrarium"> | **Leopard gecko**: dim daylight, two hours of UVB, a cooler basking spot | not yet | [leopard-gecko.yaml](https://madeintaly.github.io/Heliarch/profiles/leopard-gecko.yaml) |
| <img src="habitats/rainforest.jpg" width="260" alt="Rainforest vivarium"> | **Rainforest**: daylight, UVB, scheduled misting and fog, ventilation | not yet | [rainforest.yaml](https://madeintaly.github.io/Heliarch/profiles/rainforest.yaml) |
| | **Unlit vivarium**: heat mat with a cooler night and misting | not yet | [unlit-vivarium.yaml](https://madeintaly.github.io/Heliarch/profiles/unlit-vivarium.yaml) |
| <img src="habitats/greenhouse.jpg" width="260" alt="Greenhouse bench"> | **Greenhouse**: grow light, ventilation, irrigation, heating | not yet | [greenhouse.yaml](https://madeintaly.github.io/Heliarch/profiles/greenhouse.yaml) |
| | **Monitor**: readings only | not yet | [monitor.yaml](https://madeintaly.github.io/Heliarch/profiles/monitor.yaml) |

"Not yet" means that the simulator and the app run it, while the ready firmware refuses it: relays, automatic controls and
expanders are not there yet. [GENERATE.md](../GENERATE.md) says how to build a firmware for them.

## More than light

Heliarch is also an [open specification](../SPEC.md) for controllers of temperature, humidity and dosing. One YAML profile declares outputs, sensors, automatic
controls, protections and day; checker, simulator, app and wiring table all come from it. Every device lists its own **fields**, so that a central system can
draw and command a device it has never seen:

```json
{ "id": "water_temp", "label": "Water", "type": "number", "unit": "°C", "access": "r", "role": "temperature" }
```

The firmware in this repository drives lights. For the rest there is a [guide](../GENERATE.md) to build a firmware of your own:

1. **Describe** the hardware in a [profile](../profiles).
2. **Check** it: `npm install && npm run check -- my-device.yaml`
3. **See its fields**: `npm run describe -- my-device.yaml`
4. **Build** firmware and UI by following [GENERATE.md](../GENERATE.md), against the contract in [SPEC.md](../SPEC.md).
