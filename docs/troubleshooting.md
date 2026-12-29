# Something does not work

Start from the log: **Options > Log of the device**, or `http://<address>/log`. It holds the last 150 lines since the restart. If you
[ask for help](https://github.com/MadeinTaly/Heliarch/issues), paste it: it has no passwords and no network name. Say the board, the version and what
you expected.

## The board does not start, or the computer does not see it

- **Most USB cables only charge.** Try another one first.
- Hold BOOT while you press RESET, then write the image again.
- A new board needs the file that ends in `-usb`, at address `0x0`. The other files are updates, and do not start alone.
- The file must be for its chip: `esp32`, `esp32c3`, `esp32s3`, `esp32c6`.

## The network `Heliarch` does not appear

Wait 30 s after RESET: the device first looks for the network it knows. After an import the access point has the name of the profile, not
`Heliarch` any more.

## It does not join the Wi-Fi

- It speaks 2.4 GHz only. If the router uses one name for both bands, open a 2.4 GHz guest network.
- A wrong password brings the access point back after 30 s: join it and try again.
- A wrong fixed IP is dropped after 30 s, and the address comes from the router.

## `http://my-light.local` does not open

- Some Android phones and some guest networks do not know `.local` names. Use the address your router shows.
- The name is `firmware.hostname`, or the `id` of the profile.

## The page stays on `Loading...`, or opens the small one

The parts of the app come from the Internet. Without it, after 8 seconds the device opens `/mini`. The day goes on.

## A light stays on, or flashes at every restart

**Unplug it from the tank.** The driver shines when nobody commands its wire: it needs a pull resistor. [Why](../references/hardware.md#the-moment-nobody-controls-the-pin)

A light at full power all the time may have the ground missing between ESP32 and driver.

## A light does not turn on

- Right pin? Raise one slider at a time in **Colour**.
- Does it start only above a certain level? Write that level as `min_duty`.
- Is there a relay that feeds the lights, as on many WLED controllers? It goes in `lamp: {relay: {pin: 12}}`.
- `PWM white: 40000 Hz refused` in the log: lower `lamp.freq_hz`.

## It flickers, or whines

- Flickers when dim: lower `lamp.freq_hz` to 1000, many drivers lose short pulses.
- Whines when dim: raise it, up to 20000, if the driver allows it. [How to choose](../references/hardware.md#chips)
- Flickers always: the ground, or a weak power supply.

## The light is not what the day says

- `By hand` in the app: choose **Return to the day**.
- A cycle is running: **Options > Cycle**.
- **Intensity** is below 100, there or as the brightness in Home Assistant.
- The profile has `year`: the **Day** page says what the season does today.
- The hour is wrong: `time not recovered` in the log means that it reaches no time server. Give it one of your network, with `firmware.ntp` or
  `firmware.time_url`, or open the app: the browser lends its own.
- One hour off: check `firmware.timezone`, a POSIX rule such as `CET-1CEST,M3.5.0,M10.5.0/3`. Without it, it is that of the browser that imported the profile.
- `FAILSAFE` or `Overheating`: the lamp is too hot and its lights are off on purpose. Look at the fan of the lamp before anything else.

## The profile is refused

The message names the line. The most common ones:

| Message | What to do |
|---|---|
| `GPIO.. is not safe to use` | that pin belongs to flash, USB or boot: take one from the [drawing of the board](boards.md) |
| `less than 30 minutes apart` | use one point with `ramp_min` |
| `need firmware 1.10.0 or later` | update first, then import again |
| `chip: this configuration is for another chip` | `board` is not the one you have |
| `the only other output supported is a tc664 fan` | [relays, heaters and pumps](../firmware/README.md#what-it-supports-today) run in the simulator, not in this firmware |

## Home Assistant does not see it

- `MQTT connected` must be in the log. If there is only `MQTT to ...`, address, user or password of the broker are wrong.
- The broker of Home Assistant refuses anonymous clients: put user and password in `firmware.mqtt`.
- MQTT discovery must be on in Home Assistant, with the usual prefix `homeassistant`.
- Two devices with the same `id` steal each other's place: change one.

## After an update

- It went back to the version before: in five minutes it had not kept the Wi-Fi for one. Bring it closer to the router and try again.
- It is worse than before: **Options > Updates > Go back to the previous version**.

## I forgot the password

With a button in the profile, hold it for 10 s: password and network go back to the first ones, configuration and day stay. Without a button, erase the flash
over USB and import your YAML again.
