**Not tried on hardware. Use it at your own risk.**

These images compile and pass the tests on a computer. Until this note goes away, nobody has confirmed them on a real device
with this version. Do not connect heaters, pumps or a tank with animals to a first try: use a test lamp, and keep a serial
cable at hand.

- `esp32c3`, `esp32`, `esp32s3`: pick the chip of your board. With `-ble` at the end only for the Bluetooth gateway.
- The image contains no configuration: at the first start it drives no output, opens the access point `Heliarch`
  (password `heliarch`) and waits for a [YAML profile](https://github.com/MadeinTaly/Heliarch#your-channels-your-pins).
- Coming from WLED, and going back: [references/from-wled.md](https://github.com/MadeinTaly/Heliarch/blob/main/references/from-wled.md).

The apps do not offer this version as an update.
