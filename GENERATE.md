# Building a device

Instructions for producing firmware and UI from a profile. They are written to be followed in order, by a person or
by a code generator. [SPEC.md](SPEC.md) wins wherever the two disagree.

## 0. Collect the facts first

Do not guess any of these. Ask when one is missing. Without an answer, mark it `# CONFIRM` in the profile and connect
no load until it is settled; the checker counts what is still open.

- [ ] Exact board and chip, and which pins are really free.
- [ ] For each output: driver, voltage, maximum power, active level, and **what the hardware does when the pin floats**. Some LED drivers run at full power with no signal.
- [ ] For each sensor: model, bus, address, valid range.
- [ ] What must happen to each output when the controller crashes, reboots or loses its sensor.
- [ ] Safe limits for the species and equipment, from the keeper.
- [ ] Independent hardware protection on every heater.

[references/hardware.md](references/hardware.md) lists the traps by component, [references/habitats.md](references/habitats.md) what to ask for each habitat.

## 1. Write the profile

Start from the closest file in [profiles](profiles), then run:

```
npm run check -- my-device.yaml
npm run -s describe -- my-device.yaml > device.json
npm run -s json -- my-device.yaml > profile.json
```

Continue only when the check passes. `device.json` is the field list that firmware and UI must match exactly;
`profile.json` is the same profile for tools that do not read YAML.

## 2. Firmware

A device with lights only, or lights cooled by a TC664 fan with a TCN75A probe on the heatsink, needs no new firmware: the one in
[firmware/](firmware/README.md) reads the profile at run time. Flash the public image and import the YAML, or build an image
that carries it with `npm run -s header -- my-device.yaml > firmware/heliarch/profile.h`. `npm test` and the generator say what it
refuses. For everything else, build one.

Keep two layers apart:

- **Core**: pure logic with no hardware calls. Schedule, year, controls, protections, priority between them, validation. It takes time and readings, and returns output values. It compiles and is tested on a computer.
- **Shell**: pins, buses, Wi-Fi, HTTP, MQTT, storage, updates.

Rules:

1. Set every output to `safe` as the first action at boot, before Wi-Fi. Add a hardware pull resistor when a floating pin is unsafe.
2. Run protections in the main loop at least once per second, never behind a network call. Enable the hardware watchdog.
3. Queue network commands and execute them in the main loop, so nothing changes outputs concurrently.
4. Validate a whole request before applying any of it. Reject unknown fields, read-only fields and values out of range.
5. Generate the tables for fields, HTTP and MQTT from the profile. Never list the fields by hand in three places.
6. Limit flash writes: save on change, with a delay that groups quick changes.
7. Keep credentials in a file excluded from version control and ship an example of it.
8. After an update, keep the new image only once Wi-Fi has been up for 60 s; otherwise roll back. An ESP8266 cannot: declare it, keep a serial cable within reach and never update it with loads connected.
9. When Wi-Fi fails for 30 s, open a password-protected setup access point and keep running the schedule.
10. Serve a minimal built-in page with state, manual control and "return to auto", so the device stays usable without the full UI.

## 3. UI

A static page with no framework requirement, served by the device or from any static host the device loads.

- [app](app) is a working starting point; `npm run device -- my-device.yaml` runs it without hardware.
- Build it from `GET /api/device`. A new field must appear without a code change; add custom views on top of that for the outputs that deserve them.
- Home shows what is happening now: mode, active values, next schedule change, faults first.
- The day is one continuous strip showing the light it will really produce, with a marker for the device's own time.
- Show the reported value after a command, not the requested one. Show `null` as "no reading".
- Before a write that interrupts the schedule, say for how long and how to return to auto.
- Support phones from 360 px, keyboard use, dark and light themes and reduced motion. Colour is never the only signal.
- Poll at most every 2 s and stop when the page is hidden: the device serves few clients at once.

Colours, type and logo are in [brand](brand/README.md). They are optional for derived devices.

## 4. Acceptance

The device is finished when all of these pass. Run the first group on a computer, the second on the bench with a
dummy load, before connecting anything that heats, floods or houses an animal.

**Core tests**

- [ ] Schedule across midnight, through a ramp and across both daylight-saving changes.
- [ ] Each control: both thresholds, `max_on_s` and `min_off_s` (also under manual command), stale sensor.
- [ ] Night thresholds, and a control without them, across midnight.
- [ ] A `for_s` pulse: on time, not repeated after a restart, not replayed when missed.
- [ ] Presets leave pumps and valves alone; effects never exceed the schedule except lightning; cycles across a restart.
- [ ] Each protection: trip, clear, latch, unlock, and priority over manual, `off` and schedule.
- [ ] A request with one valid and one invalid field changes nothing.
- [ ] Without a valid time, scheduled outputs are `safe` and protections still trip.

**Bench tests**

- [ ] Outputs measured during boot, reset, crash and firmware update: never above `safe`.
- [ ] Sensor unplugged while running: the output reaches `safe` within `stale_s`.
- [ ] Controller held in reset with an expander fitted: every channel is off.
- [ ] Wi-Fi and broker switched off for an hour: the schedule continues and the device reconnects by itself.
- [ ] Power cut and restored: configuration, schedule and manual holds return.
- [ ] A broken image rolls back (not on ESP8266).
- [ ] `GET /api/device` equals `device.json`, apart from `id`, `name` and `fw`.
- [ ] A client that knows nothing about the device can list, read and write its fields through HTTP and MQTT.
- [ ] 48 hours of continuous running without a restart or a steady loss of free memory.

## 5. Deliver

- Sources, profile and `device.json`.
- Wiring table with pin, driver, voltage and fuse for every output.
- Build and update commands with pinned versions of toolchain and libraries.
- The attribution line from the [README](README.md#license-and-credit), in the documentation or on the UI information page.
- A list of what was tested, what was not, and every assumption made.
