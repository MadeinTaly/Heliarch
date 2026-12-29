# Firmware

One image for every device with the same chip. Nothing in the code belongs to a single device: pins, lights, sensor, names
and day are a JSON configuration that the device keeps in its own memory.

## First flash with a profile

```
cp profiles/lamp-tc664.yaml my-device.yaml   # then edit it
npm run check -- my-device.yaml
npm run -s header -- my-device.yaml > firmware/heliarch/profile.h
arduino-cli compile --fqbn esp32:esp32:esp32c3:CDCOnBoot=cdc,PartitionScheme=min_spiffs --output-dir build firmware/heliarch
```

It needs the `esp32:esp32` 3.3.7 core and ArduinoJson 7.2.1. For a classic ESP32 use
`esp32:esp32:esp32:FlashMode=dio,PartitionScheme=min_spiffs`.

The first boot copies the configuration of `profile.h` into memory. From then on **the memory wins**: flashing again with
another `profile.h` changes nothing, unless the whole flash is erased first. An image that arrives as an update copies it only once it is confirmed, after a minute of
Wi-Fi, so one that is rolled back leaves nothing behind.

## The code

| File | What it holds |
|---|---|
| `core.h` | pure logic, without Arduino: configuration and its checks, effects, cycles, failsafe. Tested on a computer |
| `settings.h` | the table of what people may change later. Written by `npm run settings` from [profile/settings.mjs](../profile/settings.mjs): add a row there, nowhere else |
| `config.h` | reads `config` and settings from JSON |
| `state.h` | what the parts share: libraries, version, the state of the device |
| `heliarch.ino` | start and loop |
| `light.ino` | the day, cycles, effects, manual, the last step before the pins |
| `settings.ino`, `memory.ino` | settings in use; what survives a restart, import and export |
| `ble.ino`, `mobius.h` | the Bluetooth gateway, not in the small image: the radio, and all the rest for the Radion: messages, search, when to send. The second is tested on a computer over whole simulated days |
| `cooling.ino`, `panel.ino` | temperature of the lamp, the fan that cools it and failsafe; buttons and watched pins |
| `api.ino`, `mqtt.ino`, `history.ino`, `wifi.ino`, `clock.ino`, `log.ino` | HTTP, broker and Home Assistant, charts, network, time, log |

## A new board, over USB

From the [releases](https://github.com/MadeinTaly/Heliarch/releases) take the image of your chip that ends in `-usb`: it also holds the bootloader and the
partitions, without which a new board does not start. There is one for each chip, whatever the device will be: [the profile decides](#the-profile-decides). It erases everything on the board. With Chrome or Edge open
[esptool-js](https://espressif.github.io/esptool-js/), connect, and write it at address `0x0`. Or:

```
pip install esptool
esptool write-flash 0x0 heliarch-<version>-esp32-usb.bin
```

If it does not connect, put the board in download mode: hold BOOT while you press RESET. On an M5Stack AtomS3 hold the side button until the green light comes on.
Then:

1. Press RESET and wait 30 s. Join the Wi-Fi network `Heliarch`, password `heliarch`, and open `http://192.168.4.1`: choose your own network, 2.4 GHz only.
2. Back on your network open `http://heliarch.local`, or the address your router gave it. Import the profile, with password `heliarch`.
3. From then on its name is the `id` of the profile: for example `http://radion-demo.local`. The log is at `/log`: that is what to send if something is wrong.

The chip is what counts, not the brand. M5Stack: Basic, Fire, Core2, Atom Lite, Atom Matrix and StickC are `esp32`; CoreS3, AtomS3, StampS3, Cardputer and Dial
are `esp32s3`; Stamp C3 is `esp32c3`; NanoC6 is `esp32c6`, from 1.10.0. Tab5 has another chip, without an image.

## The profile decides

The same image becomes a different device according to the blocks it finds in the YAML:

| In the profile | The device |
|---|---|
| `channels` with `pin` | drives LED drivers with PWM |
| `ble_gateway`, and `channels` with `ble` | drives no pin: it carries the light over Bluetooth |
| `sensors`, `cooling`, `protections` | reads the temperature of the lamp, runs the fan that cools it, switches the lights off when too hot. Not with `ble_gateway` |
| `buttons`, `board.led`, `lamp.relay` | uses those pins. Without the block it leaves them alone |
| `cycles`, `effects`, `presets`, `firmware.mqtt` | offers them in the app, and speaks to Home Assistant |
| `year`, `moon` | makes the day longer or shorter with the seasons, and gives the night the light of the real moon |

To change its nature import another profile: nothing to flash again. The one exception is the image without `-ble` in its name, made small to fit over WLED:
it has no Bluetooth and refuses a `ble_gateway`, saying so. To have it, update the device with the `-ble` image of its chip.

## Changing it later

Import a new YAML from the app. The device checks all of it, refuses what its chip cannot do, saves it and restarts. The
profile replaces everything it can say: day, PWM frequency and curve, time zone, broker, interface address, nickname, theme, drawing.
What it cannot say stays as it was set on the device: calibration, brightness, cooling. A pin that drove a light and that the new
profile no longer mentions is still held low: unplug what is wired to it. Without the app: `POST /api/profile` with user `admin` and the
password.

## Seasons, moon and late drivers

From 1.10.0. A profile that uses one of them travels as version 2 of the configuration, which older firmware refuses: it would have left them out
without a word. It is stored as version 1: whoever goes back to an older firmware keeps the day, without seasons.

- **`year`**, up to 12 dates. The device stretches the lit part of the day around its middle, and scales the levels. Lit means from a tenth of the brightest
  level: moonlight is not. A `moon` slot keeps its own level. The season is worked out once a minute from the date; without the date the last known one stays.
- **`moon`** is the least light of each channel at night: the value of the profile times the lit part of the real moon. Without the date there is none.
- **`min_duty`** of a light: any level above 0 starts from there. 0 stays 0, and the thermal protection still goes below it.

A cycle takes its share of the season's day. `firmware/test/test_year.cpp` compares the firmware with the simulator all year round.

## Public image

Built without `profile.h`, the image is the same for everyone. On a new device it drives no output: after 30 s it opens the
access point `Heliarch`, where you choose the Wi-Fi network, then its page offers to import a profile. On a device that is
already configured it is a plain update. If an update finds no configuration, the device goes back to the image it had.

**The password of the access point and of the updates is `heliarch` until a profile sets another one.** Set it. Updates from the Arduino
IDE or `espota.py` ask for it too.

`POST /api/revert` starts the previous image again, when the other slot still holds one. After an install over WLED that is
WLED, but its settings may be lost: the newer file system can become unreadable to it. Save a backup from WLED first.

## Memory

LittleFS holds the configuration, in `/config.json` and `/profile.json` on the partition called `spiffs`. It is formatted only
if it cannot be mounted, and other files on it are left alone. Schedule, calibration, manual colour, Wi-Fi and password are in NVS.

## Wi-Fi

```yaml
firmware:
  password: portal-and-update-password   # at least 8 characters
  wifi: {ssid: My network, password: my-password}
```

The device uses the network saved in its memory; the one in the profile is saved at the first boot. Without either, it
opens its own access point after 30 s. **Never publish a profile that contains passwords**: leave them out and define
`WIFI_SSID`, `WIFI_PASS` and `AP_PASS` in `firmware/heliarch/secrets.h`, which is excluded from version control, like
`profile.h`. An image compiled with either file contains them: never publish it.

## Who can change things

Everyone at home, as long as nobody decides otherwise. To protect a device, choose a password of your own and then, in the options of the app or in the profile:

```yaml
firmware:
  password: a-password-of-mine
  access: look      # open, as if missing; light, only light and effects without password, for 2 hours at most; look, nothing but look
```

- The app asks for the password the first time something is refused, then keeps a token of the device, not the password. A new password closes the browsers
  that were in. It is the same password of updates and of the access point; the first one, `heliarch`, is not enough to protect anything.
- Whoever has no password does not see the address of the broker, which may carry one, nor the Wi-Fi page. The emergency page asks as well.
- The broker is a way in of its own: whoever can write to it commands the light. Protect it there.
- **Plain HTTP can be read by whoever listens on the network.** From outside the house only through something with HTTPS and a login.
- Forgotten? Hold the button for 10 s, where there is one: the password goes back to `heliarch` and the network is forgotten. Otherwise erase the flash over USB.

With `buttons` in the profile, a short press turns the lights off or back to the day. Held for 10 s it forgets the network and
the password and opens the access point again; configuration and day stay.

## Bluetooth gateway

For a lamp that speaks only Bluetooth. It is the same firmware without pins: the day, manual levels and cycles of the app, or of the YAML of the first
install, travel over Bluetooth instead of going to the GPIOs. The YAML names the gateway, then the device behind it:

```yaml
board: {model: esp32-devkitc}
ble_gateway: {device: ecotech-radion}
channels:
  - {ble: royal_blue, color: royal blue}
  - {ble: [cool_white, warm_white], color: white}   # two colours of the lamp moved together
```

The devices and their colours are in [ble.json](../ble.json). It takes an ESP32, S3 or C3, with its USB power and nothing else, a few metres from the lamp.

1. Flash the image of your chip that ends in `-usb`, [over USB](#a-new-board-over-usb). Or build it, after
   `arduino-cli lib install NimBLE-Arduino@2.6.1`:
   ```
   arduino-cli compile --fqbn esp32:esp32:esp32:FlashMode=dio,PartitionScheme=min_spiffs --build-property compiler.cpp.extra_flags=-DBLE_GATEWAY --output-dir build firmware/heliarch
   ```
2. As with any other device: the access point `Heliarch`, the Wi-Fi, then import the profile. Or compile it in, as `profile.h`.

Up to 8 channels.

**Not every lamp can do everything.** The day, manual levels and cycles run in the ESP32, so all of them have those. What a lamp cannot do is written in
ble.json, `without`: the profile refuses it, the app and Home Assistant do not offer it. For the Radion that is effects, too fast for Bluetooth. The colours a
model turns out not to have are named in the app. Home Assistant gets the same light and sensors as the other devices, and whether the lamp is reachable.
The image is too large to be installed over WLED.

### `ecotech-radion`

**Experimental: it compiles and passes the tests against a simulated lamp, nobody has tried it on a real one.** First try without animals under it.
Samples: [ecotech-radion.yaml](../profiles/ecotech-radion.yaml), and [radion-demo.yaml](../profiles/radion-demo.yaml) for the first try.

- Set the lamp up in the Mobius app first, with a schedule of its own, then close the app. Every command lasts 15 minutes, `hold_min` in `ble_gateway`, and is renewed at a third of that:
  **if the ESP32 dies, the lamp goes back to that schedule by itself.** Without the time the ESP32 sends nothing.
- It commands the lights of the tank **of the same model** as the one it is connected to. Pumps are left alone.
- With more than one Mobius tank in range it commands none, and the log lists them: write yours, `ble_gateway: {device: ecotech-radion, tank: "405F"}`. In
  a block of flats do it anyway. A tank nobody named is taken after three searches that see no other, about half a minute, and
  remembered until the next import.
- A lamp accepts one connection at a time. The ESP32 leaves it free between commands; while the Mobius app is connected the ESP32 waits.

The protocol is the work of [home-assistant-ecotech-mobius](https://github.com/denov/home-assistant-ecotech-mobius) (AGPL-3.0-or-later). Not affiliated with
EcoTech Marine.

## What it supports today

ESP32, S3, C3 and C6, with images in the releases. The S2 has too little memory: the program does not fit. 1 to 8 PWM
lights, no more than the channels of the chip (6 on C3 and C6); optionally one TCN75A
sensor on the heatsink with a TC664 fan that cools the lamp, protection from overheating and cooling model; up to 4 buttons; schedule, presets, seasons, effects, moon, one acclimation cycle
and blackout treatments; [Home Assistant over MQTT](../docs/home-assistant.md). The generator refuses a profile that asks for more: relays, controls
and expanders are not there yet. The [HTTP](../docs/http-api.md) and MQTT interfaces are still those of the original lamp. Of the ones in
[SPEC.md](../SPEC.md) they have `POST /api/fields`, `…/set` and `…/result`, for lights, intensity, mode and effect.

`firmware/test/run.sh` runs the tests of `core.h` on the computer: thermal failsafe, saved formats and configuration checks included.
