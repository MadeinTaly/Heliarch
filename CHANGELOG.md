# What changed

The firmware has these versions. App and simulator follow `main` and change without a number.

## In the app, 30 December 2026

- **Thin slots open.** In the day, a slot narrower than the grips of its edges could not be touched. A touch that drags nothing now opens the nearest one, and a trembling finger no longer moves its time.

## 1.10.0, 29 December 2026

**New**

- **Seasons.** `year` in the profile makes the day longer and stronger towards summer, as in the simulator.
- **Moon.** `moon` in the profile gives each colour a night light that follows the real moon.
- **`min_duty`**, for LED drivers that start only above a certain level.
- **ESP32-C6**, with and without Bluetooth.
- **Single colours in Home Assistant**, one number each, and one message for everything on `<id>/set`, with an end: `hold_min`. The answer is on `<id>/result`.
- **`POST /api/fields`**, the same over HTTP.
- A profile without `cycles` is accepted, and so is one with only an acclimation or only a treatment.
- **Import only the day**: slots, presets, moon, seasons, weather and cycles, on a device that keeps its pins and network. The app exports it too.
- **Weather, only what you want**: `effects` may list some of it, or none with `[]`. New files from the configurator start with none.
- **More in the YAML**: `slider_step`, the light for pictures, and how clouds, ripples and lightning move each channel.

**Files and lamps you already have work as before**: whatever a file does not say stays as it was.

**Changed**

- The last colour keeps its decimals across a restart: moonlight at 0.3 % is no longer saved as 0.
- Commands retained by the broker are ignored: one of them came back at every connection.
- A profile with `year`, `moon` or `min_duty` is refused by older firmware, instead of losing them without a word.

**In the app, with firmware from before too**

- The other days of the profile, `presets`, can be chosen from **Options**.
- **Days kept**: give a day a name, and come back to it later.
- Home and the parts of the day follow the season.
- **A slider moved during an acclimation no longer ends it.** Before, the light came back at full strength.
- The log of the device, from **Options**.
- The sliders move by 0.1 whatever the number of channels: it was so only on lamps with three.

**Documentation:** [how to write the YAML](docs/yaml.md), a shorter README, and guides for the [first light](docs/getting-started.md), [the app](docs/app.md), [Home Assistant](docs/home-assistant.md),
[HTTP](docs/http-api.md) and [what does not work](docs/troubleshooting.md).

## 1.9.1, 26 December 2026

- Complete images for a new board, the files that end in `-usb`.
- The profile decides what the image becomes: a device with pins, or a Bluetooth gateway.
- A more careful Bluetooth gateway, and a sample for a first try with the light off the tank.
- 24 KB less in every image.

## 1.9.0, 26 December 2026

- **Security: update if you use 1.6.1 to 1.8.0.** Someone on the same network could install firmware or replace the configuration without the password.
- **Bluetooth gateway** for lamps without Wi-Fi. The first is the EcoTech Radion, tried only on a simulated lamp.
- **Optional password**: others may do everything, only change the light, or only look.
- The log no longer shows the credentials of the broker nor the name of the network.

## 1.8.0, 24 December 2026

- One path from the profile to the lamp, clearer days, pages that fit a phone.
- `features` in the profile turns off what you do not use.

## 1.7.1, 24 December 2026

- The curve of the lights is in the profile. Two points of a day are at least 30 minutes apart.

## 1.7.0, 24 December 2026

- Nickname, themes and your own tank. Any PWM frequency from 100 Hz to 40 kHz. A relay that feeds the lights.

## 1.6.1, 24 December 2026

- Pins that a new profile forgets stay low. Updates over the network ask for the password.

## 1.6.0, 24 December 2026

- One image for every device: the configuration is read at run time, imported and exported as YAML. Updates from the browser.
