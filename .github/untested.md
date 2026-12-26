**Not tried on hardware. Use it at your own risk.**

These images compile and pass the tests on a computer. Until this note goes away, nobody has confirmed them on a real device
with this version. Do not connect heaters, pumps or a tank with animals to a first try: use a test lamp, and keep a serial
cable at hand.

- **New board:** the file of your chip that ends in `-usb`, [over USB](https://github.com/MadeinTaly/Heliarch/blob/main/firmware/README.md#a-new-board-over-usb).
  It erases what was on it. Your profile decides the rest: with `ble_gateway` it is a Bluetooth gateway, without it drives pins.
- **Update of a device with Heliarch:** the file of your chip, with `-ble` or without as it is now. Without `-ble` there is no Bluetooth, and it is
  small enough to be installed over WLED. On a new board these two do not start.
- The image contains no configuration: at the first start it drives no output, opens the access point `Heliarch`
  (password `heliarch`) and waits for a [YAML profile](https://github.com/MadeinTaly/Heliarch#your-channels-your-pins).
- Coming from WLED, and going back: [references/from-wled.md](https://github.com/MadeinTaly/Heliarch/blob/main/references/from-wled.md).

The apps do not offer this version as an update.
