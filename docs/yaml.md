# How to write the YAML

One text file says everything about your light: which pins, which colours, what the day looks like. Change the file, import it, done. Nothing to compile.

You do not have to write it by hand: the [configurator](https://madeintaly.github.io/Heliarch/#configure) makes it from a few choices, and the
[AI skill](../README.md#make-it-yours) from a description.

## The smallest file that works

```yaml
heliarch: 1
id: my-light
name: My light
kind: marine                           # marine, freshwater, terrarium, greenhouse...
board: {model: esp32-c3-supermini}     # the names are in boards.md
channels:
  - {pin: 0, color: royal blue}
  - {pin: 1, color: 10000K, name: White}
effects: []                            # no clouds, no storms
```

It already gives you a light with a plain day, to change from the phone. Everything below is optional: add only what you want.

## What do you want?

| I want to | Write | More |
|---|---|---|
| say which pins and colours I have | `channels` | [Channels](#channels) |
| decide the hours and the levels | `schedule` | [The day](#the-day) |
| have more than one day to choose from | `presets` | [Presets](#presets) |
| follow the real moon | `effect: {name: moon}` on a slot | [The moon](#the-moon) |
| have longer days in summer | `year` | [Seasons](#seasons) |
| have clouds or storms, or none | `effects` | [Weather](#weather) |
| get corals used to the light, or fight algae | `cycles` | [Cycles](#cycles) |
| set PWM frequency, dimming curve, relay | `lamp` | [The lamp](#the-lamp) |
| cool the lamp with its fan | `cooling` | [Keeping the lamp cool](#keeping-the-lamp-cool) |
| change what the app shows | `features`, `theme`, `nickname` | [The app](#the-app) |
| connect Home Assistant | `firmware: {mqtt: ...}` | [Network](#network) |
| change only the day of a lamp that already works | a file with only the day | [Two kinds of file](#two-kinds-of-file) |

## Channels

One line for each group of LEDs with its own pin, up to 8.

```yaml
channels:
  - {pin: 0, color: royal blue}
  - {pin: 1, color: 10000K, name: White}
  - {pin: 3, color: 420nm, name: Violet, max_w: 12, min_duty: 4}
```

| Key | What it is | If missing |
|---|---|---|
| `pin` | the GPIO, or the name printed on the board: `IO19`, `D5`. [Pins of every board](boards.md) | required |
| `color` | red, orange, amber, green, cyan, blue, royal blue, violet, warm white, white, cold white; or `660nm`; or `4000K` | required |
| `name` | how you call it | its colour |
| `max_w` | watts at 100 %, to estimate consumption | no estimate |
| `min_duty` | for a driver that starts late: the duty, in %, where it starts. From 1.10.0 | 0 |
| `shade`, `ripple`, `flash` | how much clouds, ripples and lightning move this channel, in % | chosen from the colour |

**The name matters:** the day uses it, in small letters and with `_` for spaces. `royal blue` becomes `royal_blue`, `name: White` becomes `white`.

## The day

```yaml
schedule:
  points:
    - {at: "10:00", name: Sunrise, values: {royal_blue: 40, white: 0, violet: 20}, ramp_min: 30}
    - {at: "13:00", name: Daylight, values: {royal_blue: 100, white: 60, violet: 80}, ramp_min: 120}
    - {at: "20:00", name: Moonlight, values: {royal_blue: 0.3, white: 0, violet: 0}, ramp_min: 90, effect: {name: moon}}
    - {at: "23:00", name: Night, values: {royal_blue: 0, white: 0, violet: 0}, ramp_min: 30}
```

Each line is a slot of the day.

- **`at`**: when these levels are **reached**. Keep the quotes.
- **`ramp_min`**: how many minutes before it starts to change. Here sunrise begins at 09:30 and is complete at 10:00.
- **`values`**: every channel, from 0 to 100. Decimals take a dot: `0.3`.
- The levels stay until the ramp of the next slot. After the last one the day starts again.
- At least 30 minutes between two slots, 32 slots at most.

**Is `0.3` really lit?** With `gamma: 1` it is a faint light. With `gamma: 2.2` it is as good as off: raise it until you see it.

## Presets

Other whole days, to choose from the app or from Home Assistant. Each has slots like those of the day.

```yaml
presets:
  - id: holiday
    label: Holiday
    points:
      - {at: "12:00", name: Daylight, values: {royal_blue: 60, white: 20, violet: 40}, ramp_min: 60}
      - {at: "18:00", name: Night, values: {royal_blue: 0, white: 0, violet: 0}, ramp_min: 60}
```

## The moon

Add `effect: {name: moon}` to the evening slot, as in the day above. Its levels are those of a full moon: every night the light follows the real
phase, down to dark with a new moon, and it rises and sets. The name of the slot does nothing by itself: without `effect`, "Moonlight" is the same every night.

To have moonlight in every dark hour instead, from 1.10.0, use this and no moon slot:

```yaml
moon: {values: {royal_blue: 1}}     # 1 % with a full moon
```

## Seasons

From 1.10.0. From 2 to 12 dates: in between, the day changes a little at a time.

```yaml
year:
  - {on: 12-21, day_min: 540, intensity: 75}     # 21 December: 9 hours of light, at 75 %
  - {on: 06-21, day_min: 720, intensity: 100}    # 21 June: 12 hours
```

## Weather

It never plays by itself: you start it from the app, or put it on a slot of the day. Sudden dark and lightning can frighten animals, so list only what you want.

```yaml
effects: [clouds, ripple]     # also: rain, fog, storm, lightning
```

| You write | The lamp offers |
|---|---|
| `effects: []` | none |
| `effects: [clouds, ripple]` | only these |
| no `effects` line | all of them, as files have always done |

On a slot it takes a strength and a speed, from 0 to 100: `effect: {name: clouds, intensity: 30, speed: 50}`.

## Cycles

Programmes that last days. You start them from the app, and they lower the day you already have.

```yaml
cycles:
  - {id: acclimation, label: Coral acclimation, steps: [{days: 28, from: 30, to: 100}]}
  - {id: blackout, label: Algae blackout, steps: [{days: 3, from: 0, to: 0}, {days: 7, from: 40, to: 100}]}
```

An acclimation is one step, in whole weeks. A treatment is two: days in the dark, then the way back to 100. You can have one acclimation and up to four treatments.

## The lamp

```yaml
lamp: {freq_hz: 1000, gamma: 1, relay: {pin: 7}}
```

| Key | What it is | If missing |
|---|---|---|
| `freq_hz` | PWM frequency, from 100 to 40000. LED drivers usually want 1000; strips can go up to 20000, to be silent | 1000 |
| `gamma` | the dimming curve: 1 is straight, 2.2 looks more even to the eye | 1 |
| `max_duty` | for drivers that switch off near 100 % | 100 |
| `relay` | the pin that feeds all the LEDs, on many WLED controllers; 12 on a DOMRAEM. [How to find it](../references/from-wled.md#before) | none |

These hold for the whole lamp: the channels share one frequency and one curve.

## Keeping the lamp cool

For a lamp with a fan on its heatsink and a probe that measures it. The fan cools **the lamp**, not the water or the air of the tank.

```yaml
outputs:
  - {id: fan, label: Lamp fan, type: pwm, role: fan, driver: tc664, sda: 21, scl: 5, address: "0x1B", safe: 100}
sensors:
  - {id: lamp_temp, label: Lamp temperature, role: temperature, driver: tcn75a, sda: 21, scl: 5, address: "0x48", unit: °C, min: 0, max: 125, stale_s: 10}
cooling: {sensor: lamp_temp, output: fan, target: 40, max_target: 45, from: 35, full: 45}
protections:
  - {id: overheat, label: Lamp too hot, sensor: lamp_temp, above: 60, clear: 45, on_stale: true, latch_after: 3, force: {royal_blue: 0, white: 0, violet: 0, fan: 100}}
```

- **`cooling`**: keeps the heatsink around `target` degrees. The fan starts at `from` and runs at full speed at `full`.
- **`protections`**: above 60 °C the lights go off and the fan runs at full speed, until the lamp is back to 45 °C. The third time (`latch_after`) they stay off.
- If the probe stops answering, the fan runs at full speed and the lights stay at half at most.

Today the firmware knows one fan controller, the TC664, and one probe, the TCN75A, on the same two I²C pins. A lamp without a fan needs none of this.

## The app

```yaml
nickname: Marine                       # next to the Heliarch name
theme: marine                          # heliarch, marine or discus
habitat: reef                          # the tank drawn in the app, or none
features:
  slider_step: 0.1                     # how far the sliders move: 0.1, 0.5, 1 or 5
  photo: {royal_blue: 25, white: 90}   # the light for pictures, or false to take the button out
  updates: false                       # also: cycles, preview, effects
```

To draw your own tank there is the [heliarch-tank](../skills/heliarch-tank/SKILL.md) skill.

## Network

```yaml
firmware:
  mqtt: mqtt://192.168.1.10:1883                                        # Home Assistant finds the light by itself
  timezone: {rule: "CET-1CEST,M3.5.0,M10.5.0/3", name: Europe/Rome}     # if missing, that of whoever imports the file
```

**Do not write passwords in a file you share.** The Wi-Fi is chosen from the phone, at the first start.

## Two kinds of file

| | Everything | Only the day |
|---|---|---|
| Holds | board, pins, channels, network, day | `schedule`, `presets`, `effects`, `moon`, `year`, `cycles`, or just some of them |
| Good for | a new device, a backup, a change of wiring | trying another day, sharing yours |
| When imported | replaces the whole configuration and the days kept | changes only what it names. Pins, channels, network and days kept stay |

A file with only the day is just this:

```yaml
schedule:
  points:
    - {at: "11:00", name: Daylight, values: {royal_blue: 80, white: 40, violet: 60}, ramp_min: 60}
    - {at: "21:00", name: Night, values: {royal_blue: 0, white: 0, violet: 0}, ramp_min: 60}
```

It works on any lamp whose channels have the same names. If they differ, the import says so and changes nothing.

In the app: **Options > Configuration**. **Export everything** and **Export only the day** make the two files. **Import YAML** takes both and tells
you what is about to change. In both cases the device restarts, and the lights come back in a minute.

## If the file is refused

Nothing has changed on the device: read the message, fix, import again.

| It says | Usually |
|---|---|
| `not among the effects` | a slot plays weather that `effects` does not name |
| `unknown output` | `values` names a channel this lamp does not have |
| `every schedule point must name every light` | a channel is missing from `values`, or has another name |
| `less than 30 minutes apart` | two slots too close: use one, with a ramp |
| `no pin labelled` | that name is not printed on this board: use the GPIO number |
| something about indentation | spaces at the start of a line: copy the shape of the examples |

You can try a whole file without a device in the [simulator](https://madeintaly.github.io/Heliarch/), or check it from a computer:

```
npm install
npm run check -- my-light.yaml
```

Every other key: [SPEC.md](../SPEC.md#1-profile). Ready examples: [samples](samples.md).
