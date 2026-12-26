![Heliarch: controllers for aquariums, terrariums and greenhouses](docs/cover.jpg)

# Heliarch

**Created by [MadeinTaly](https://github.com/MadeinTaly)** · Copyright © 2026 MadeinTaly · [AGPL-3.0](LICENSE)

Open specification for ESP32 and ESP8266 controllers that manage lighting, temperature, humidity and dosing in
aquariums, terrariums and greenhouses.

A single YAML profile declares outputs, sensors, automatic controls, protections and the daily schedule. Firmware,
control app and wiring table are derived from it, and every device exposes the same self-describing interface over HTTP
and MQTT. One [firmware](firmware/README.md) image serves every lighting device: it reads the profile at run time.
The Italian interface of the lamp it was born on is in [lamp-ui/](lamp-ui/README.md).

**[Open the simulator](https://madeintaly.github.io/Heliarch/)**: edit a profile with real-time validation, run its
24-hour schedule on a 3D reef, terrarium or planted tank, play ten days in nature prepared from published sources, operate the control app on a virtual device and verify how the protections respond to a sensor
failure. It runs in the browser, in English and Italian.

![Simulator with a reef tank, its lamp and the control app](docs/preview.png)

And the real one: the author's reef under its Heliarch lamp, about an hour apart on the same afternoon.

![The same reef tank in the afternoon light and in the blue light of the evening](docs/real-tank.jpg)

All components are optional: any number of light channels, or none, with or without fans, sensors, pumps and heaters.

## Supported lamps

| Lamp | How | State |
|---|---|---|
| **Xaqua Utopya**, with a new controller | ESP32-C3 with the Heliarch firmware, inside the lamp | in use every day over the author's reef |
| **Your own LED lamp** | ESP32, C3 or S3 with the Heliarch firmware | yes, one PWM pin for each channel: see the [boards](#compatible-boards-and-controllers) |
| **A controller that runs WLED**, on a classic ESP32 | this same firmware, installed over WLED from its own `/update` page: no cable, nothing to open. [How, and how to go back](references/from-wled.md) | done on one, the author's white strip, in use since |
| **EcoTech Radion** of the Mobius app | an ESP32, C3 or S3 as a [Bluetooth gateway](#bluetooth-gateway): nothing to wire. Or a computer with a Bluetooth adapter, with [Commander](https://github.com/MadeinTaly/Heliarch-commander#bluetooth-lamps) | experimental, tried on a simulated lamp |
| **Xaqua Utopya**, with its original firmware | [Commander](https://github.com/MadeinTaly/Heliarch-commander) | experimental: its commands were used for months on the author's lamp, by an earlier program; the day run by Commander was not |
| **WLED** left as it is, white strips with adjustable temperature | Commander, which finds it by itself | experimental, tried on simulated lamps |
| **WLED** left as it is, RGB strips | Commander, which finds it by itself | experimental, tried on simulated lamps |
| **Kessil AP700** | Commander | experimental, tried on simulated lamps |
| **Red Sea ReefLED** 50, 90, 160, 60, 115, 170 | Commander | experimental, tried on simulated lamps |
| **AI Prime HD, Hydra 26 HD, Hydra 52 HD** | Commander | experimental, tried on simulated lamps |
| **A lamp its maker abandoned** | a small driver for Commander: there is a [guide](https://github.com/MadeinTaly/Heliarch-commander/blob/main/skills/heliarch-driver/SKILL.md) | the next one can be yours |

**[Heliarch Commander](https://github.com/MadeinTaly/Heliarch-commander)** is one page for all the lamps of a house, also those without Heliarch: [here it moves the colours of a real reef](https://madeintaly.github.io/Heliarch/commander-reef.mp4).
It is a first experimental version: not over animals yet.

| Repository | Holds |
|---|---|
| **Heliarch**, this one | the ESP32 firmware, the app, the YAML profiles and their checks, the simulator |
| [Heliarch-commander](https://github.com/MadeinTaly/Heliarch-commander) | the page with all the lamps, and the drivers for lamps without Heliarch. It takes the app from here as a dependency |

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

## Compatible boards and controllers

The profile names the board, and the checker knows its pins: which exist, which are safe at boot, which can read analog
signals and how many PWM channels there are. Every light channel takes one PWM pin. Any other board with one of these
chips works by giving `chip` and GPIO numbers.

| Pins | Board, and its name in the profile | Chip | PWM channels | Runs [firmware/](firmware/README.md) | Sample to download |
|---|---|---|---|---|---|
| <img src="docs/boards/domraem-pwm5.svg" width="300" alt="Pins of DOMRAEM ESP32 PWM 5 in 1 (DOM-WLE-ACLE)"> | DOMRAEM ESP32 PWM 5 in 1 (DOM-WLE-ACLE)<br>`domraem-pwm5` | esp32 | 16 | yes | [domraem-pwm5.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-pwm5.yaml) |
| <img src="docs/boards/nodemcu-v2.svg" width="300" alt="Pins of NodeMCU ESP8266 v2, v3"> | NodeMCU ESP8266 v2, v3<br>`nodemcu-v2` | esp8266 | 8 | not yet |  |
| <img src="docs/boards/d1-mini.svg" width="300" alt="Pins of Wemos / LOLIN D1 mini"> | Wemos / LOLIN D1 mini<br>`d1-mini` | esp8266 | 8 | not yet | [d1-mini.yaml](https://madeintaly.github.io/Heliarch/profiles/d1-mini.yaml) |
| <img src="docs/boards/esp32-devkit-v1.svg" width="300" alt="Pins of DOIT ESP32 DevKit V1, 30 pins"> | DOIT ESP32 DevKit V1, 30 pins<br>`esp32-devkit-v1` | esp32 | 16 | yes |  |
| <img src="docs/boards/esp32-devkitc.svg" width="300" alt="Pins of Espressif ESP32-DevKitC V4, 38 pins"> | Espressif ESP32-DevKitC V4, 38 pins<br>`esp32-devkitc` | esp32 | 16 | yes |  |
| <img src="docs/boards/d1-mini32.svg" width="300" alt="Pins of Wemos D1 mini ESP32"> | Wemos D1 mini ESP32<br>`d1-mini32` | esp32 | 16 | yes |  |
| <img src="docs/boards/lolin-s2-mini.svg" width="300" alt="Pins of LOLIN S2 mini"> | LOLIN S2 mini<br>`lolin-s2-mini` | esp32s2 | 8 | not yet |  |
| <img src="docs/boards/esp32-s3-devkitc-1.svg" width="300" alt="Pins of Espressif ESP32-S3-DevKitC-1"> | Espressif ESP32-S3-DevKitC-1<br>`esp32-s3-devkitc-1` | esp32s3 | 8 | yes |  |
| <img src="docs/boards/xiao-esp32s3.svg" width="300" alt="Pins of Seeed XIAO ESP32S3"> | Seeed XIAO ESP32S3<br>`xiao-esp32s3` | esp32s3 | 8 | yes |  |
| <img src="docs/boards/esp32-c3-devkitm-1.svg" width="300" alt="Pins of Espressif ESP32-C3-DevKitM-1"> | Espressif ESP32-C3-DevKitM-1<br>`esp32-c3-devkitm-1` | esp32c3 | 6 | yes |  |
| <img src="docs/boards/esp32-c3-supermini.svg" width="300" alt="Pins of ESP32-C3 Super Mini"> | ESP32-C3 Super Mini<br>`esp32-c3-supermini` | esp32c3 | 6 | yes | [reef-simple.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-simple.yaml) |
| <img src="docs/boards/lolin-c3-mini.svg" width="300" alt="Pins of LOLIN C3 mini"> | LOLIN C3 mini<br>`lolin-c3-mini` | esp32c3 | 6 | yes |  |
| <img src="docs/boards/xiao-esp32c3.svg" width="300" alt="Pins of Seeed XIAO ESP32C3"> | Seeed XIAO ESP32C3<br>`xiao-esp32c3` | esp32c3 | 6 | yes |  |
| <img src="docs/boards/esp32-c6-devkitc-1.svg" width="300" alt="Pins of Espressif ESP32-C6-DevKitC-1"> | Espressif ESP32-C6-DevKitC-1<br>`esp32-c6-devkitc-1` | esp32c6 | 6 | not yet |  |
| <img src="docs/boards/xiao-esp32c6.svg" width="300" alt="Pins of Seeed XIAO ESP32C6"> | Seeed XIAO ESP32C6<br>`xiao-esp32c6` | esp32c6 | 6 | not yet |  |

The first row is a ready-made controller sold with WLED: [how to install Heliarch over it, and how to go back](references/from-wled.md).
**Its profile and firmware image have never been tried on the real device.**

ESP8266 suits small devices: few safe pins, one analog input, software PWM and no automatic rollback after an update.

### Bluetooth gateway

Some lamps speak only Bluetooth. An ESP32 near them, without a single wire, runs the day and carries it to the lamp: the profile says `ble_gateway`, then
the device. [How it works](firmware/README.md#bluetooth-gateway).

| Device, and its name in the profile | Runs on | State | Sample to download |
|---|---|---|---|
| EcoTech Radion, of the Mobius app<br>`ecotech-radion` | esp32, esp32s3, esp32c3 | experimental, tried on a simulated lamp | [ecotech-radion.yaml](https://madeintaly.github.io/Heliarch/profiles/ecotech-radion.yaml) |

## Aquariums, terrariums and greenhouses

One profile describes one tank. Download the closest one, open it in the
[simulator](https://madeintaly.github.io/Heliarch/) and adapt it. Pins and thresholds are examples: choose yours for your
wiring, your species and your equipment.

| Habitat | What the profile controls | Runs firmware/ | YAML |
|---|---|---|---|
| <img src="docs/habitats/reef.jpg" width="260" alt="Reef tank"> | **Reef, simple**: three light channels, no sensor | yes | [reef-simple.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-simple.yaml) |
| | **EcoTech Radion** over Bluetooth, eight channels, nothing to wire | yes, untested | [ecotech-radion.yaml](https://madeintaly.github.io/Heliarch/profiles/ecotech-radion.yaml) |
| | **Radion demo**, for a first try with the light off the tank: never above 10 % | yes, untested | [radion-demo.yaml](https://madeintaly.github.io/Heliarch/profiles/radion-demo.yaml) |
| | **Reef lamp**: three channels, I²C temperature probe and fan, thermal protection | yes, in daily use | [lamp-tc664.yaml](https://madeintaly.github.io/Heliarch/profiles/lamp-tc664.yaml) |
| | **Reef light**: three channels, heatsink fan, water temperature | not yet | [marine.yaml](https://madeintaly.github.io/Heliarch/profiles/marine.yaml) |
| | **Reef, eight channels**: PWM expander, dosing, top-off, leak detection | not yet | [reef-8ch.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-8ch.yaml) |
| <img src="docs/habitats/planted.jpg" width="260" alt="Planted freshwater tank"> | **Planted tank strip**: RGB and two whites on a DOMRAEM controller | yes, untested | [domraem-pwm5.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-pwm5.yaml) |
| | **Freshwater**: planted-tank light, CO₂ valve, heater | not yet | [freshwater.yaml](https://madeintaly.github.io/Heliarch/profiles/freshwater.yaml) |
| | **Small tank**: light and heater on an ESP8266 | not yet | [d1-mini.yaml](https://madeintaly.github.io/Heliarch/profiles/d1-mini.yaml) |
| <img src="docs/habitats/desert.jpg" width="260" alt="Desert terrarium"> | **Desert terrarium**: daylight, UVB, basking lamp, misting | not yet | [terrarium.yaml](https://madeintaly.github.io/Heliarch/profiles/terrarium.yaml) |
| <img src="docs/habitats/gecko.jpg" width="260" alt="Leopard gecko terrarium"> | **Leopard gecko**: dim daylight, two hours of UVB, a cooler basking spot | not yet | [leopard-gecko.yaml](https://madeintaly.github.io/Heliarch/profiles/leopard-gecko.yaml) |
| <img src="docs/habitats/rainforest.jpg" width="260" alt="Rainforest vivarium"> | **Rainforest**: daylight, UVB, scheduled misting and fog, ventilation | not yet | [rainforest.yaml](https://madeintaly.github.io/Heliarch/profiles/rainforest.yaml) |
| | **Unlit vivarium**: heat mat with a cooler night and misting | not yet | [unlit-vivarium.yaml](https://madeintaly.github.io/Heliarch/profiles/unlit-vivarium.yaml) |
| <img src="docs/habitats/greenhouse.jpg" width="260" alt="Greenhouse bench"> | **Greenhouse**: grow light, ventilation, irrigation, heating | not yet | [greenhouse.yaml](https://madeintaly.github.io/Heliarch/profiles/greenhouse.yaml) |
| | **Monitor**: readings only | not yet | [monitor.yaml](https://madeintaly.github.io/Heliarch/profiles/monitor.yaml) |

"Not yet" means that the simulator and the app run it, while the ready firmware refuses it: relays, automatic controls and
expanders come next. [GENERATE.md](GENERATE.md) says how to build a firmware for them.

## Your channels, your pins

A light needs one line for each channel: the pin it is wired to and the colour of its LEDs. Put as many as you have.

```yaml
heliarch: 1
id: my-light
name: My light
kind: marine
board: {model: esp32-c3-supermini}
nickname: Marine       # next to the Heliarch name in the app and in the browser tab, to tell your devices apart
theme: marine          # heliarch, marine or discus
habitat: reef          # the sample tank drawn in the app, or none
channels:
  - {pin: 0, color: royal blue}
  - {pin: 1, color: 10000K}
  - {pin: 3, color: 420nm, name: Violet}
```

`color` is a name (red, orange, amber, green, cyan, blue, royal blue, violet, warm white, white, cold white), a wavelength
such as `660nm` or a white such as `4000K`. The day is drawn in the app. Fans, probes, relays and protections have their own
sections: see [SPEC.md](SPEC.md) and the examples above.

## Only what you use

Everything the app offers is on. Turn off what you do not need, and import the profile again:

```yaml
features:
  effects: false       # clouds, storms... those of the day stop too
  cycles: false        # acclimation, algae blackout
  preview: false       # the tank in 3D
  photo: false         # the light for pictures
  updates: false       # the search for new firmware
```

## Your own tank in the app

The app draws a tank under the real light of your lamp. It can be yours: a `tank` section lists sand, background, wood, rocks,
plants, corals and fish, with their colours, sizes and places. You do not have to write it: give a photo or a
description to the [heliarch-tank](skills/heliarch-tank/SKILL.md) skill, then load the file from `Options > Your tank`.

The nickname, the theme and the icon are in `Options` too. The icon can be a picture of yours: it goes next to the nickname
and on the app icon of the phone, in front of the Heliarch brand.

```
ln -s ~/.claude/skills/heliarch/skills/heliarch-tank ~/.claude/skills/heliarch-tank
```

> Here is a photo of my discus tank. Draw it in the app.

## One firmware, a YAML to start, then the app

It works like WLED. The YAML goes in with the first flash, or when you want to set the device up from scratch. After that
the device keeps its own configuration:

- **The day** is edited on the timeline of [dayrhythm](https://github.com/MadeinTaly/dayrhythm), whatever the device.
- **Export YAML** gives back what the device is doing now, day included, without passwords: a backup, or a file to edit.
- **Import YAML** replaces configuration and day, after checking them. The device restarts with its outputs off.
- **Updates** come from the releases of this repository. The browser downloads the image and hands it to the device, so a
  lamp on a network without Internet is updated too. If the new version cannot reach the network, the old one returns by
  itself, and one button goes back at any time.

## Every device exposes its fields

This is the contract of [SPEC.md](SPEC.md), and today's firmware does not follow it yet: its HTTP and MQTT interfaces are fixed, with
Home Assistant discovery for the light, its effects and its sensors. See [what it supports today](firmware/README.md#what-it-supports-today).

Each output, sensor and adjustable threshold becomes a **field** with an id, type, unit, limits and access mode.
Fields are listed at `GET /api/device` and published over MQTT, so a central system can discover a device it has
never seen, draw its controls and command it without device-specific code. Home Assistant discovery is derived
from the same list.

```json
{ "id": "water_temp", "label": "Water", "type": "number", "unit": "°C", "access": "r", "role": "temperature" }
```

## Status

The specification is version 0.1, a draft: expect the contract to change before 1.0. The firmware has its own versions, in the
[releases](https://github.com/MadeinTaly/Heliarch/releases): each says what was tried on real devices.

- **In use on real tanks:** the author's reef lamp, on an ESP32-C3 with 1.8.0, and a white strip with 1.9.1, on an ESP32
  controller [that ran WLED before](references/from-wled.md).
- **Tested on a computer only:** the Bluetooth gateway, the ESP32-S3 and every other board. Keep a serial cable at hand.
- **Not there yet:** heaters, pumps and the other controls of the specification. The firmware drives lights.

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
