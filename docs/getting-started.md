# Your first light

From a bare ESP32 to a light that follows the day, in about an hour. Everything happens on a bench: the tank comes last.

To see where you are going, open the [simulator](https://madeintaly.github.io/Heliarch/) first. It is the same app, on a pretend device.

## What you need

- **A board with an ESP32, ESP32-C3, ESP32-S3 or ESP32-C6.** The [list](boards.md) says which pins to use on each. An ESP8266 or an ESP32-S2 does not run this firmware.
- **A dimmable LED driver, or a MOSFET module, for each colour.** The ESP32 gives a signal, it does not power any LED.
- **A power supply** sized for the LEDs, with a fuse.
- **A test load**: a short piece of 12 V LED strip will do.
- A USB cable that carries data, and a computer with Chrome or Edge.

Is your lamp a finished product? Look at the [supported lamps](../README.md#supported-lamps) first: some need no wiring at all.

## 1. Find out what your driver does without a signal

Power the driver with the test load and nothing on its control wire. **If the light is on, stop here**: every restart of the ESP32
would be a flash at full power. It needs a pull resistor, explained in [hardware.md](../references/hardware.md#the-moment-nobody-controls-the-pin).

## 2. Wire it

One GPIO for each colour, and a common ground:

| ESP32 | Driver or MOSFET module |
|---|---|
| GPIO of the first colour | its signal input: `DIM`, `PWM`, `IN` or `SIG` |
| GPIO of the second colour | the signal input of the second one |
| `GND` | `GND` of the drivers. Without it the light flickers or stays on |

Check that the input accepts 3.3 V. A 0–10 V input does not: it needs a converter.

## 3. Write the firmware

Follow [a new board, over USB](../firmware/README.md#a-new-board-over-usb): take the image of your chip that ends in `-usb`, write it at
address `0x0`, press RESET.

After 30 s the board opens the Wi-Fi network `Heliarch`, password `heliarch`. Join it, open `http://192.168.4.1` and choose your own
network, 2.4 GHz only.

## 4. Tell it what is wired

Back on your network, open `http://heliarch.local`. The first setup page takes a profile: this is a whole one, for two channels.

The [configurator](https://madeintaly.github.io/Heliarch/#configure) writes this file for you. By hand:

```yaml
heliarch: 1
id: my-light
name: My light
kind: freshwater        # marine, freshwater, terrarium, greenhouse or other
board: {model: esp32-devkit-v1}
channels:
  - {pin: 25, color: 6500K, name: White}
  - {pin: 26, color: red}
```

Change `board`, `pin` and `color` to yours, paste it, type the password `heliarch` and choose **Import and restart**. If something is wrong the
page says what, and the device does not change.

From now on its address is `http://my-light.local`, after its `id`.

## 5. Try each colour

1. Open **Colour** and raise one slider at a time, from 0. The right LEDs must light up, and only those.
2. Does a colour stay dark up to 5 or 10 %, then jump on? Its driver starts late: write that value as `min_duty` on its line, and import again.
3. Does it look too bright already at 20 %? Add `lamp: {gamma: 2.2}`.
4. Unplug the ESP32 and plug it in again: the light must come back gently, in about a minute, without a flash.
5. Choose **Return to the day**.

## 6. Draw the day

**Day** shows the 24 hours. Touch a slot to change its time, levels and ramp, then **Save the day**. Start lower than you think: animals and
algae notice a new light more than you do. [How the app works](app.md)

## 7. Before it goes over a tank

- [ ] It has run on the bench for two days without a restart: `uptime` in the **Lamp** page.
- [ ] After a power cut it comes back by itself, at the right level for the hour.
- [ ] With the router off, the day goes on.
- [ ] Electronics are out of the splashes and of the damp air, and every supply has its fuse.
- [ ] Corals or shade plants? Start the acclimation from **Options**, `Cycle`.
- [ ] You exported the YAML, from **Options**: it is your backup.
- [ ] You changed the password, from **Options**, and the first one no longer opens it.

## Then

- [Home Assistant](home-assistant.md): alarms, scenes, the light that lowers itself for a film.
- [Seasons, moon and a second day](app.md#the-year-and-the-moon).
- [Something does not work](troubleshooting.md).
