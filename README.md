![Heliarch: controllers for aquariums, terrariums and greenhouses](docs/cover.jpg)

# Heliarch

**Created by [MadeinTaly](https://github.com/MadeinTaly)** · Copyright © 2026 MadeinTaly · [AGPL-3.0](LICENSE)

**A beautiful light for your aquarium, made your way.** Sunrise, sunset, moonlight and coral acclimation, set from your phone.
Bring an ESP32 and your LEDs. **One YAML file decides everything**: pins, colours, day, moon. The online configurator, or an AI skill, writes it for you.
Nothing to compile, no cloud, no account.

**[Try it now in the simulator](https://madeintaly.github.io/Heliarch/)** · **[Make yours in the configurator](https://madeintaly.github.io/Heliarch/#configure)**

![Simulator with a reef tank, its lamp and the control app](docs/preview.png)

## Running on real tanks

| The author's tank | Light | Controller |
|---|---|---|
| Reef | Xaqua Utopya | ESP32-C3, inside the lamp |
| Discus | white LED strip | DOMRAEM, [installed over WLED](references/from-wled.md) |
| Marine | two 30 W clip lamps from AliExpress, modified | DOMRAEM, one channel white and one blue |

The reef, about an hour apart on the same afternoon:

![The same reef tank in the afternoon light and in the blue light of the evening](docs/real-tank.jpg)

<a id="your-channels-your-pins"></a>

## Make it yours

| | How |
|---|---|
| **In the browser** | The [configurator](https://madeintaly.github.io/Heliarch/#configure): choose habitat, board, colours and hours, or load the backup of WLED. Try the result at once, then download the YAML |
| **With the AI skill** | Describe your lamp and your animals to Claude Code. It asks what is missing, then writes and checks the profile |
| **In the app** | Day, seasons, theme, nickname and icon, from the phone, whenever you like |
| **By hand** | [How to write the YAML](docs/yaml.md), starting from nine lines |

To install the skill:

```
git clone https://github.com/MadeinTaly/Heliarch ~/.claude/skills/heliarch
cd ~/.claude/skills/heliarch && npm install
```

> I have a small reef, an ESP32-C3 and a lamp with white and blue LEDs. Build me the controller.

### Your own tank in the app

The app draws a tank under the real light of your lamp, and it can be yours. Give a photo or a description to the
[heliarch-tank](skills/heliarch-tank/SKILL.md) skill, then load the file from `Options > Your tank`.

```
ln -s ~/.claude/skills/heliarch/skills/heliarch-tank ~/.claude/skills/heliarch-tank
```

> Here is a photo of my discus tank. Draw it in the app.

## Where to start

| You have | Go to |
|---|---|
| an ESP32 and some LEDs | [Your first light](docs/getting-started.md), step by step |
| a strip or a controller with WLED | [From WLED to Heliarch, and back](references/from-wled.md) |
| a lamp that speaks only Bluetooth, such as a Radion | [The Bluetooth gateway](#bluetooth-gateway): nothing to wire |
| a commercial lamp, or several different ones | [Heliarch Commander](https://github.com/MadeinTaly/Heliarch-commander), one page for all of them. Experimental |
| a terrarium, a greenhouse, heaters or pumps | [Samples and specification](docs/samples.md) |

## What it does

- **A day drawn on a timeline**, with ramps as long as you like, for 1 to 8 colours. More than one day, to choose from the app.
- **Seasons and moon**, from 1.10.0: days that get shorter in winter, and a night light that follows the real moon.
- **Weather, only if you want it**: clouds, rain, fog, ripples, storms. Your YAML lists what the lamp may do, or nothing at all.
- **Programmes that last weeks**: acclimation for new corals, blackout against algae.
- **Care for the animals**: it starts from the dark, comes back gently after a power cut, never plays lightning at night, and turns the lights off if the lamp is too hot.
- **Home Assistant** over MQTT, found by itself. [HTTP](docs/http-api.md) for everything else.
- **One firmware for every device**, updated from the browser. If the new version cannot reach the network, the old one returns by itself.
- **Your tank in 3D** under the real light of your lamp.

Everything is optional: what your device does not have does not show up in the app.

**Heliarch or WLED?** WLED is the better choice for decorative strips and effects. Heliarch is for light that animals and plants live under:
acclimation, a gentle return after a power cut, protection from heat and, from 1.10.0, seasons and moon.

## Supported lamps

**On real tanks**

| Lamp | How |
|---|---|
| **Xaqua Utopya**, with a new controller | ESP32-C3 with the Heliarch firmware, inside the lamp |
| **A controller that runs WLED**, on a classic ESP32 | this firmware, installed over WLED from its own `/update` page: no cable. Done on a DOMRAEM. [How](references/from-wled.md) |
| **Your own LED lamp**, or one you modify | ESP32, C3, S3 or C6, one PWM pin for each channel: [boards](docs/boards.md) |

**Experimental**

| Lamp | How | State |
|---|---|---|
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

### Bluetooth gateway

Some lamps speak only Bluetooth. An ESP32 near them, without a single wire, runs the day and carries it to the lamp: the profile says `ble_gateway`, then
the device. [How it works](firmware/README.md#bluetooth-gateway).

| Device, and its name in the profile | Runs on | State | Sample to download |
|---|---|---|---|
| EcoTech Radion, of the Mobius app<br>`ecotech-radion` | esp32, esp32s3, esp32c3, esp32c6 | experimental, tried on a simulated lamp | [ecotech-radion.yaml](https://madeintaly.github.io/Heliarch/profiles/ecotech-radion.yaml) |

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
| [How to write the YAML](docs/yaml.md) | from the smallest file to presets, moon and seasons |
| [Samples](docs/samples.md) | reef, planted, reptiles, greenhouse, and more than light |

## Status

The specification is version 0.1, a draft: expect the contract to change before 1.0. The firmware has its own versions, in the
[releases](https://github.com/MadeinTaly/Heliarch/releases). Each says what was tried on a real device.

- **In use on real tanks:** the author's reef lamp, on an ESP32-C3 with 1.8.0, a white strip over discus with 1.9.1, on a
  DOMRAEM controller [that ran WLED before](references/from-wled.md), and two modified clip lamps over a marine tank, on another DOMRAEM.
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
