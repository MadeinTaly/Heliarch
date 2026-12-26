# From WLED to Heliarch, and back

> **Done once, on one device.** A DOMRAEM controller with WLED 0.15.2, one white channel and a relay, took the update from
> `/update` and drives its lights. The way back, the five-channel model and the import page have never been tried on
> hardware. Do it with the strip unplugged and a USB-serial adapter within reach.

Written for the DOMRAEM "ESP32 PWM 5 in 1" (DOM-WLE-ACLE), and good for any classic ESP32 controller with 4 MB of flash and
one PWM pin for each channel.

| Terminal on the case | GPIO | Mono | CCT | RGB | RGBW | RGB+CCT |
|---|---|---|---|---|---|---|
| 1 | 19 | light | warm (W) | red | red | red |
| 2 | 18 | | cold (C) | green | green | green |
| 3 | 17 | | | blue | blue | blue |
| 4 | 16 | | | | white | warm white |
| 5 | 4 | | | | | cold white |
| PUSH | 33 | button | button | button | button | button |

`Restart` resets the chip. `Opt` is taken to be GPIO0, the button pin WLED uses by default: check it. At most 15 A per channel and 20 A in all.

## Before

1. In WLED, `Config > Security & Updates`: **back up** presets and configuration. Note the version.
2. Unplug the strip. An unknown pin state at boot must not meet a load.
3. Adapt [domraem-pwm5.yaml](../profiles/domraem-pwm5.yaml): keep only the outputs you have wired, set the real colour of
   each channel, and settle every `CONFIRM`.
4. In WLED, `Config > LED Preferences`, look at **Relay GPIO**. If it is not -1 the outputs may be dead without it: copy it to
   the profile as `lamp: {relay: {pin: 12}}`, with `active_low: true` if *Invert* is ticked.

## Install

1. Take the ESP32 image, `heliarch-<version>-esp32.bin`, from the [releases](https://github.com/MadeinTaly/Heliarch/releases).
   Each says what was tried on real devices: at your own risk.
2. From the same local network open `http://<address>/update` on the WLED device.
   - WLED 0.15.2 or later: choose the file, tick **Ignore firmware validation**, upload. Without the tick it refuses any image that is not WLED.
   - WLED 0.15.1 or earlier: choose the file and upload.
   - "Access denied": the update lock or the PIN is on, in `Config > Security & Updates`.
3. The device restarts. It finds no configuration and drives no output. If it does not know your Wi-Fi it opens the
   access point `Heliarch` (password `heliarch`) after 30 s: join it and choose your network at `192.168.4.1`.
4. Open its address: the first-setup page takes the YAML. Password `heliarch`, then change it.
5. Watch each channel with a test lamp before connecting the strip.

An image built from your own YAML carries it inside, and skips steps 3 and 4:

```
npm run -s header -- my-strip.yaml > firmware/heliarch/profile.h
arduino-cli compile --fqbn esp32:esp32:esp32:FlashMode=dio,PartitionScheme=min_spiffs --output-dir build firmware/heliarch
```

## Go back

The ESP32 keeps two images, and the upload goes to the free one: WLED stays in the other until the next update.

- **From the app:** `Options > Updates > Go back to the previous version`.
- **WLED's settings** may be gone: Heliarch does not touch its files, but the newer file system can become unreadable to WLED.
  This is what the backup is for.
- **After a second Heliarch update** the WLED image is gone: upload the WLED `.bin` for ESP32 at `/update` with user `admin`.
- **If it no longer starts:** connect the UART port, hold `Opt` while pressing `Restart`, and flash WLED from
  [install.wled.me](https://install.wled.me).

## What can go wrong

- **Old bootloader.** An update over Wi-Fi replaces the program, not the bootloader. WLED itself warns that some older ESP32
  have trouble with recent firmware for this reason. The cure is the UART port. On such a bootloader the automatic return to
  the previous image may not work either.
- **Image too large.** WLED reserves 1.5 MB for each image on most 4 MB boards. The upload stops with an error and WLED stays.
- **Effects, segments, sync, microphone and remote** belong to WLED. Heliarch does days of light, weather and protections.
