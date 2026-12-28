# Compatible boards and controllers

The profile names the board, and the checker knows its pins: which exist, which are safe at boot, which can read analog signals and how many
PWM channels there are. Every light channel takes one PWM pin. Any other board with one of these chips works by giving `chip` and GPIO
numbers. Boards sold under one name vary: compare the pins printed on yours with the drawing.

| Pins | Board, and its name in the profile | Chip | PWM channels | Runs [firmware/](../firmware/README.md) | Sample to download |
|---|---|---|---|---|---|
| <img src="boards/domraem-pwm5.svg" width="300" alt="Pins of DOMRAEM ESP32 PWM 5 in 1 (DOM-WLE-ACLE)"> | DOMRAEM ESP32 PWM 5 in 1 (DOM-WLE-ACLE)<br>`domraem-pwm5` | esp32 | 16 | yes | [domraem-pwm5.yaml](https://madeintaly.github.io/Heliarch/profiles/domraem-pwm5.yaml) |
| <img src="boards/nodemcu-v2.svg" width="300" alt="Pins of NodeMCU ESP8266 v2, v3"> | NodeMCU ESP8266 v2, v3<br>`nodemcu-v2` | esp8266 | 8 | no |  |
| <img src="boards/d1-mini.svg" width="300" alt="Pins of Wemos / LOLIN D1 mini"> | Wemos / LOLIN D1 mini<br>`d1-mini` | esp8266 | 8 | no | [d1-mini.yaml](https://madeintaly.github.io/Heliarch/profiles/d1-mini.yaml) |
| <img src="boards/esp32-devkit-v1.svg" width="300" alt="Pins of DOIT ESP32 DevKit V1, 30 pins"> | DOIT ESP32 DevKit V1, 30 pins<br>`esp32-devkit-v1` | esp32 | 16 | yes | [planted-seasons.yaml](https://madeintaly.github.io/Heliarch/profiles/planted-seasons.yaml) |
| <img src="boards/esp32-devkitc.svg" width="300" alt="Pins of Espressif ESP32-DevKitC V4, 38 pins"> | Espressif ESP32-DevKitC V4, 38 pins<br>`esp32-devkitc` | esp32 | 16 | yes |  |
| <img src="boards/d1-mini32.svg" width="300" alt="Pins of Wemos D1 mini ESP32"> | Wemos D1 mini ESP32<br>`d1-mini32` | esp32 | 16 | yes |  |
| <img src="boards/lolin-s2-mini.svg" width="300" alt="Pins of LOLIN S2 mini"> | LOLIN S2 mini<br>`lolin-s2-mini` | esp32s2 | 8 | no |  |
| <img src="boards/esp32-s3-devkitc-1.svg" width="300" alt="Pins of Espressif ESP32-S3-DevKitC-1"> | Espressif ESP32-S3-DevKitC-1<br>`esp32-s3-devkitc-1` | esp32s3 | 8 | yes |  |
| <img src="boards/xiao-esp32s3.svg" width="300" alt="Pins of Seeed XIAO ESP32S3"> | Seeed XIAO ESP32S3<br>`xiao-esp32s3` | esp32s3 | 8 | yes |  |
| <img src="boards/esp32-c3-devkitm-1.svg" width="300" alt="Pins of Espressif ESP32-C3-DevKitM-1"> | Espressif ESP32-C3-DevKitM-1<br>`esp32-c3-devkitm-1` | esp32c3 | 6 | yes |  |
| <img src="boards/esp32-c3-supermini.svg" width="300" alt="Pins of ESP32-C3 Super Mini"> | ESP32-C3 Super Mini<br>`esp32-c3-supermini` | esp32c3 | 6 | yes | [reef-simple.yaml](https://madeintaly.github.io/Heliarch/profiles/reef-simple.yaml) |
| <img src="boards/lolin-c3-mini.svg" width="300" alt="Pins of LOLIN C3 mini"> | LOLIN C3 mini<br>`lolin-c3-mini` | esp32c3 | 6 | yes |  |
| <img src="boards/xiao-esp32c3.svg" width="300" alt="Pins of Seeed XIAO ESP32C3"> | Seeed XIAO ESP32C3<br>`xiao-esp32c3` | esp32c3 | 6 | yes |  |
| <img src="boards/esp32-c6-devkitc-1.svg" width="300" alt="Pins of Espressif ESP32-C6-DevKitC-1"> | Espressif ESP32-C6-DevKitC-1<br>`esp32-c6-devkitc-1` | esp32c6 | 6 | yes, from 1.10.0 |  |
| <img src="boards/xiao-esp32c6.svg" width="300" alt="Pins of Seeed XIAO ESP32C6"> | Seeed XIAO ESP32C6<br>`xiao-esp32c6` | esp32c6 | 6 | yes, from 1.10.0 |  |

**The images for ESP32-S3, C3 with Bluetooth and C6 have never been tried on hardware by the author.** Which ones have is in the
[state of the project](../README.md#status).

- **DOMRAEM** is a ready-made controller sold with WLED: [how to install Heliarch over it, and how to go back](../references/from-wled.md).
- **ESP32-S2** has too little memory for this firmware: it does not fit.
- **ESP8266** has no firmware here. It suits small devices built with [GENERATE.md](../GENERATE.md): few safe pins, one analog input, software PWM and
  no automatic return to the previous version after an update.
- **M5Stack**: Basic, Fire, Core2, Atom Lite, Atom Matrix and StickC are `esp32`; CoreS3, AtomS3, StampS3, Cardputer and Dial are `esp32s3`; Stamp C3 is
  `esp32c3`; NanoC6 is `esp32c6`. Tab5 has another chip, without an image.
