![Heliarch: controllers for aquariums, terrariums and greenhouses](docs/cover.jpg)

# Heliarch

**Created by [MadeinTaly](https://github.com/MadeinTaly)** · Copyright © 2026 MadeinTaly · [AGPL-3.0](LICENSE)

An open source light controller for aquariums, terrariums and greenhouses. An ESP32 runs the day of your lamp: sunrise, sunset, clouds, moon and seasons.
You draw it from the phone, and it goes on without Internet, without a cloud and without an account.

**[Try it now in the simulator](https://madeintaly.github.io/Heliarch/)**: the same app on a pretend device, over a 3D reef, terrarium or planted tank. Nothing to
install, in English and Italian.

![Simulator with a reef tank, its lamp and the control app](docs/preview.png)

And the real one: the author's reef under its Heliarch lamp, about an hour apart on the same afternoon.

![The same reef tank in the afternoon light and in the blue light of the evening](docs/real-tank.jpg)

## Where to start

| You have | Go to |
|---|---|
| an ESP32 and some LEDs | [Your first light](docs/getting-started.md), step by step |
| a strip or a controller with WLED | [From WLED to Heliarch, and back](references/from-wled.md) |
| a lamp that speaks only Bluetooth, such as a Radion | [The Bluetooth gateway](#bluetooth-gateway): nothing to wire |
| a commercial lamp, or several different ones | [Heliarch Commander](https://github.com/MadeinTaly/Heliarch-commander), one page for all of them. Experimental |
| heaters, pumps, sensors: a whole tank to control | [The specification](#more-than-light), and the [guide to build a device](GENERATE.md) |
| just curiosity | [the simulator](https://madeintaly.github.io/Heliarch/) |

## What it does

- **A day drawn on a timeline**, with ramps as long as you like, for 1 to 8 colours. More than one day, to choose from the app.
- **Seasons and moon**: days that get shorter in winter, and a night light that follows the real moon.
- **Weather**: clouds, rain, fog, ripples, storms with lightning, by hand or as part of the day.
- **Programmes that last weeks**: acclimation for new corals, blackout against algae.
- **Care for the animals**: it starts from the dark, comes back gently after a power cut, never plays lightning at night, and turns the lights off if the lamp is too hot.
- **Home Assistant** over MQTT, found by itself. [HTTP](docs/http-api.md) for everything else.
- **One firmware for every device**, updated from the browser. If the new version cannot reach the network, the old one returns by itself.
- **Your tank in 3D** under the real light of your lamp.

Everything is optional: what your device does not have does not show up in the app.

## Supported lamps

| Lamp | How | State |
|---|---|---|
| **Xaqua Utopya**, with a new controller | ESP32-C3 with the Heliarch firmware, inside the lamp | in use every day over the author's reef |
| **Your own LED lamp** | ESP32, C3, S3 or C6 with the Heliarch firmware | yes, one PWM pin for each channel: see the [boards](#compatible-boards-and-controllers) |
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

## Your channels, your pins

**Without writing YAML:** the [configurator](https://madeintaly.github.io/Heliarch/#configure) makes the file from a few choices, or from the backup of WLED.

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

The rest is optional too. The parts people add most often:

```yaml
lamp: {gamma: 2.2, freq_hz: 1000}              # how dimming looks to the eye, and the PWM frequency
year:                                          # seasons
  - {on: 12-21, day_min: 540, intensity: 75}
  - {on: 06-21, day_min: 720, intensity: 100}
moon: {values: {royal_blue: 1}}                # the light at night with a full moon
features: {effects: false, preview: false}     # what you do not want in the app: effects, cycles, preview, photo, updates
firmware: {mqtt: mqtt://192.168.1.10:1883}     # Home Assistant
```

A channel whose driver starts late takes `min_duty`, the duty in % where it starts. Every key is in [SPEC.md](SPEC.md#1-profile).

## One firmware, a YAML to start, then the app

It works like WLED. The YAML goes in with the first flash, or when you want to set the device up from scratch. After that
the device keeps its own configuration:

- **The day** is edited on the timeline of [dayrhythm](https://github.com/MadeinTaly/dayrhythm), whatever the device.
- **Export YAML** gives back what the device is doing now, day included, without passwords: a backup, or a file to edit.
- **Import YAML** replaces configuration and day, after checking them. The device restarts with its outputs off.
- **Updates** come from the releases of this repository. The browser downloads the image and hands it to the device, so a
  lamp on a network without Internet is updated too. If the new version cannot reach the network, the old one returns by
  itself, and one button goes back at any time.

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

## Compatible boards and controllers

| Chip | Runs the firmware | Lights at most | Boards the checker knows |
|---|---|---|---|
| ESP32 | yes | 8 | DOIT DevKit V1, DevKitC V4, D1 mini ESP32, DOMRAEM PWM 5 in 1 |
| ESP32-S3 | yes | 8 | S3-DevKitC-1, XIAO ESP32S3 |
| ESP32-C3 | yes | 6 | C3 Super Mini, C3-DevKitM-1, LOLIN C3 mini, XIAO ESP32C3 |
| ESP32-C6 | yes, from 1.10.0 | 6 | C6-DevKitC-1, XIAO ESP32C6 |
| ESP32-S2, ESP8266 | no | | in the simulator, and in devices you build with [GENERATE.md](GENERATE.md) |

[Every board with its pins drawn](docs/boards.md). Any other board with one of these chips works by giving `chip` and GPIO numbers.

### Bluetooth gateway

Some lamps speak only Bluetooth. An ESP32 near them, without a single wire, runs the day and carries it to the lamp: the profile says `ble_gateway`, then
the device. [How it works](firmware/README.md#bluetooth-gateway).

| Device, and its name in the profile | Runs on | State | Sample to download |
|---|---|---|---|
| EcoTech Radion, of the Mobius app<br>`ecotech-radion` | esp32, esp32s3, esp32c3, esp32c6 | experimental, tried on a simulated lamp | [ecotech-radion.yaml](https://madeintaly.github.io/Heliarch/profiles/ecotech-radion.yaml) |

## Samples for aquariums, terrariums and greenhouses

One profile describes one tank. Download the closest one, open it in the
[simulator](https://madeintaly.github.io/Heliarch/) and adapt it. Pins and thresholds are examples: choose yours for your
wiring, your species and your equipment.

| Habitat | What the profile controls | Runs firmware/ | YAML |
|---|---|---|---|
| <img src="docs/habitats/reef.jpg" width="260" alt="Reef tank"> | **Reef, simple**: three light channels, no sensor | yes | [reef-simple.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-simple.yaml) |
| | **Reef, white and blue**: two channels on a DOMRAEM controller sold with WLED | yes, untested | [domraem-reef.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-reef.yaml) |
| | **EcoTech Radion** over Bluetooth, eight channels, nothing to wire | yes, untested | [ecotech-radion.yaml](https://madeintaly.github.io/Heliarch/profiles/ecotech-radion.yaml) |
| | **Radion demo**, for a first try with the light off the tank: never above 10 % | yes, untested | [radion-demo.yaml](https://madeintaly.github.io/Heliarch/profiles/radion-demo.yaml) |
| | **Reef lamp**: three channels, I²C temperature probe and fan, thermal protection | yes, in daily use | [lamp-tc664.yaml](https://madeintaly.github.io/Heliarch/profiles/lamp-tc664.yaml) |
| | **Reef light**: three channels, heatsink fan, water temperature | not yet | [marine.yaml](https://madeintaly.github.io/Heliarch/profiles/marine.yaml) |
| | **Reef, eight channels**: PWM expander, dosing, top-off, leak detection | not yet | [reef-8ch.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-8ch.yaml) |
| <img src="docs/habitats/planted.jpg" width="260" alt="Planted freshwater tank"> | **Planted tank strip**: RGB and two whites on a DOMRAEM controller | yes, untested | [domraem-pwm5.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-pwm5.yaml) |
| | **Planted tank with seasons**: three channels, shorter winter days, moonlight, a second day to choose | yes, untested | [planted-seasons.yaml](https://madeintaly.github.io/Heliarch/profiles/planted-seasons.yaml) |
| | **Freshwater**: planted-tank light, CO₂ valve, heater | not yet | [freshwater.yaml](https://madeintaly.github.io/Heliarch/profiles/freshwater.yaml) |
| | **Small tank**: light and heater on an ESP8266 | not yet | [d1-mini.yaml](https://madeintaly.github.io/Heliarch/profiles/d1-mini.yaml) |
| <img src="docs/habitats/desert.jpg" width="260" alt="Desert terrarium"> | **Desert terrarium**: daylight, UVB, basking lamp, misting | not yet | [terrarium.yaml](https://madeintaly.github.io/Heliarch/profiles/terrarium.yaml) |
| <img src="docs/habitats/gecko.jpg" width="260" alt="Leopard gecko terrarium"> | **Leopard gecko**: dim daylight, two hours of UVB, a cooler basking spot | not yet | [leopard-gecko.yaml](https://madeintaly.github.io/Heliarch/profiles/leopard-gecko.yaml) |
| <img src="docs/habitats/rainforest.jpg" width="260" alt="Rainforest vivarium"> | **Rainforest**: daylight, UVB, scheduled misting and fog, ventilation | not yet | [rainforest.yaml](https://madeintaly.github.io/Heliarch/profiles/rainforest.yaml) |
| | **Unlit vivarium**: heat mat with a cooler night and misting | not yet | [unlit-vivarium.yaml](https://madeintaly.github.io/Heliarch/profiles/unlit-vivarium.yaml) |
| <img src="docs/habitats/greenhouse.jpg" width="260" alt="Greenhouse bench"> | **Greenhouse**: grow light, ventilation, irrigation, heating | not yet | [greenhouse.yaml](https://madeintaly.github.io/Heliarch/profiles/greenhouse.yaml) |
| | **Monitor**: readings only | not yet | [monitor.yaml](https://madeintaly.github.io/Heliarch/profiles/monitor.yaml) |

"Not yet" means that the simulator and the app run it, while the ready firmware refuses it: relays, automatic controls and
expanders are not there yet. [GENERATE.md](GENERATE.md) says how to build a firmware for them.

## More than light

Heliarch is also an [open specification](SPEC.md) for controllers of temperature, humidity and dosing. One YAML profile declares outputs, sensors, automatic
controls, protections and day; checker, simulator, app and wiring table all come from it. Every device lists its own **fields**, so that a central system can
draw and command a device it has never seen:

```json
{ "id": "water_temp", "label": "Water", "type": "number", "unit": "°C", "access": "r", "role": "temperature" }
```

The firmware in this repository drives lights. For the rest there is a [guide](GENERATE.md) to build a firmware of your own:

1. **Describe** the hardware in a [profile](profiles).
2. **Check** it: `npm install && npm run check -- my-device.yaml`
3. **See its fields**: `npm run describe -- my-device.yaml`
4. **Build** firmware and UI by following [GENERATE.md](GENERATE.md), against the contract in [SPEC.md](SPEC.md).

## With Claude Code

The repository is also a skill. Install it, then describe the device to build:

```
git clone https://github.com/MadeinTaly/Heliarch ~/.claude/skills/heliarch
cd ~/.claude/skills/heliarch && npm install
```

> I keep a leopard gecko. I have an ESP32-C3, a heat mat and a small LED strip. Build me the controller.

The skill collects the missing details, writes the profile, builds and tests firmware and UI, and lists what remains to
be verified on the bench. The same steps can be followed by hand, as described above.

## Documentation

| | |
|---|---|
| [Your first light](docs/getting-started.md) | from a bare board to a light over the tank |
| [The app](docs/app.md) | every page, the seasons, the days kept, the options |
| [Home Assistant and MQTT](docs/home-assistant.md) | entities, topics, ready-made automations |
| [Something does not work](docs/troubleshooting.md) | from the USB cable to the wrong hour |
| [HTTP interface](docs/http-api.md) | for scripts and other programs |
| [Boards](docs/boards.md) and [hardware traps](references/hardware.md) | pins, drivers, sensors |
| [What to ask, by habitat](references/habitats.md) | reef, planted, reptiles, plants |
| [Firmware](firmware/README.md) | how to flash it, build it and change it |
| [SPEC.md](SPEC.md) and [GENERATE.md](GENERATE.md) | the contract, and how to build a device of your own |
| [What changed](CHANGELOG.md) and [how to help](CONTRIBUTING.md) | |

## Status

The specification is version 0.1, a draft: expect the contract to change before 1.0. The firmware has its own versions, in the
[releases](https://github.com/MadeinTaly/Heliarch/releases). Each says what was tried on a real device.

- **In use on real tanks:** the author's reef lamp, on an ESP32-C3 with 1.8.0, and a white strip with 1.9.1, on an ESP32
  controller [that ran WLED before](references/from-wled.md).
- **Tested on a computer only:** everything new in 1.10.0, seasons and moon included; the Bluetooth gateway; ESP32-S3 and C6. Keep a serial cable at hand.
- **Not there yet:** heaters, pumps and the other controls of the specification.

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
