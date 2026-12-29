# The app

Open the address of the device, for example `http://my-light.local`. The page comes from the device and its parts from the Internet: the
phone needs both, the lamp needs neither to follow its day. Add it to the home screen and it opens like an app.

It is in English and Italian. It shows only what your device has: without sensors there are no readings, without cycles there is no `Cycle`.

> A reef lamp with the three channels `A`, `B` and `W`, a cooling fan and its probe gets [an interface of its own](../lamp-ui/README.md), in Italian.
> It does not show seasons, moon and kept days yet: the device follows them all the same.

## Home

What the light is doing now, what comes next and at what time. The strip is the light of the 24 hours.

- **The round button** turns all the lights off, until you touch it again. Heaters and pumps are not affected.
- **Clouds** and **Storm** play for 30 and 20 minutes. Storms flash: the app warns you first.
- **Photo light** gives a whiter light for 3 minutes, then the day returns.

## Colour

One slider for each light. A level you set stays **until you choose Return to the day**: the app writes `By hand` next to it. All the effects
are here too, for 30 minutes each.

The tank in 3D shows the light you are choosing. It is a drawing: it can be [yours](../README.md#your-own-tank-in-the-app), or be turned off.

## Day

Each slot is a stretch of the day with its levels. Touch it to change:

- **Time** and **levels**. Two slots are at least 30 minutes apart.
- **Ramp**: how long the light takes to get there, before or after. `Whole slot` moves all the time.
- **Effect**: clouds, rain, fog and so on for the whole slot. `Moonlight` follows the real moon: brighter when it is full, dark when it is new.

Nothing changes until **Save the day**. **Undo changes** goes back to the day the device is running.

### Days kept

A day you may want again, for example the one of the holidays: give it a name and choose **Keep this day**. Touch it later to see it in the
editor, then save it to run it. Days are kept on the device, about 3.8 KB of them: from three to ten, according to how many channels and
slots they have. **Importing a whole YAML clears them**; one with only the day does not.

### The year and the moon

With `year` in the profile the day gets longer and stronger towards summer. The timeline keeps showing the day as you wrote it, and a line above it
says what the season makes of it today. Home shows the real one.

```yaml
year:                                            # from 2 to 12 dates; in between it changes little by little
  - {on: 12-21, day_min: 540, intensity: 75}     # 21 December: 9 hours of light, at 75 %
  - {on: 06-21, day_min: 720, intensity: 100}
moon: {values: {blue: 2}}                        # the blue at night: 2 % with a full moon, 0 with a new one
```

`day_min` counts from when the light passes a tenth of its brightest level: moonlight is not day. If the light never goes below that, only the
intensity follows the season. South of the equator swap the dates. Both need firmware 1.10.0.

## Lamp, or Device

Readings, protections and state: `Uptime` says when it last restarted, `Wi-Fi signal` is good above −70 dBm.

## Options

| | |
|---|---|
| **Nickname, theme, icon** | tell your devices apart. They stay on the device, so every phone sees them |
| **Intensity** | lowers all the lights together, day and effects included. Good for a new tank |
| **Preset** | a second day written in the profile, for example a midday break. `default` goes back to the first one. A day you changed and saved is lost: keep it first |
| **Cycle** | acclimation starts low and rises over weeks; blackout keeps the light off for days, then brings it back. While one runs there are no effects and no other preset. A level by hand does not stop it, a new day saved does |
| **Mode** | `off` turns off everything the device drives, **heaters and pumps too** |
| **Who can change things** | off at first. Choose a password of your own, then let others change only the light, or only look |
| **Export everything** | all the device does now, day included, without passwords. Keep it: it is the backup |
| **Export only the day** | slots, presets, moon, seasons, weather and cycles: to share, or to use on another lamp |
| **Import YAML** | takes [both files](yaml.md#two-kinds-of-file). It is checked first, then the device restarts with its lights off |
| **Updates** | the browser carries the new firmware to the device. If it cannot reach the network again, the old one returns by itself |
| **Log of the device** | the last 150 lines. [What to look for](troubleshooting.md) |

## If the page does not load

Without Internet the device opens a small page of its own, also at `/mini`: colours, effects and fan. The day goes on in any case.
