---
name: heliarch
description: Design and build ESP32 and ESP8266 controllers, firmware and web UI together, for aquariums (reef, marine, freshwater, planted), reptile and amphibian terrariums, vivariums, paludariums and greenhouses. Use it whenever someone wants to control or automate lights, heating, cooling, fans, misting, CO₂, dosing, top-off or sensors around a tank, enclosure or plants with an ESP32, ESP8266, NodeMCU, D1 mini or a hacked lamp, even if they never say "Heliarch" or "firmware". Also use it to write or review a Heliarch profile, add a channel or sensor to an existing device, or debug one.
---

# Heliarch

Turn a keeper's description into a working controller: a profile, firmware, a web UI and an honest list of what still
needs testing. The person may know their animals very well and electronics not at all, or the reverse.

An animal lives behind these outputs. A heater stuck on or a valve left open kills within hours, often at night with
nobody watching. That is why facts are asked for rather than guessed, and protections come before features.

Paths below are relative to this skill's folder. Work in the user's own project folder; never write their device here.

| File | Read it |
|---|---|
| [SPEC.md](SPEC.md) | before writing firmware or UI; it wins over every other file |
| [GENERATE.md](GENERATE.md) | before writing firmware or UI; build rules and acceptance tests |
| [references/hardware.md](references/hardware.md) | before choosing pins, drivers or sensors |
| [references/habitats.md](references/habitats.md) | before asking the first questions: what matters for each habitat |
| [boards.json](boards.json) | to choose the board and its free pins; `platformio` is the board id for the build |
| [profiles](profiles) | start from the closest one |
| [skills/heliarch-tank](skills/heliarch-tank/SKILL.md) | to draw the keeper's own tank in the app, from a photo or a description |
| [skills/heliarch-commander](skills/heliarch-commander/SKILL.md) | to manage several lamps from one page, also without Heliarch in them |
| [skills/heliarch-driver](skills/heliarch-driver/SKILL.md) | to command a commercial lamp its maker no longer supports |

## 1. Understand

Extract everything the request already says. Then ask for what is missing in **one** short numbered list, in the
user's language and in plain words, each question with the answer you would assume. Skip what does not apply: a device
without a lamp gets no questions about light.

Some facts can be assumed and declared: labels, ramp length, timezone from the locale, UI language. These cannot,
because a wrong guess harms something:

- exact board (offer the models in boards.json, or ask for a photo of both sides), and what is already wired to which pin;
- driver and voltage of each load, and what it does **when its control wire is disconnected**;
- temperature, humidity and similar limits. Offer typical values for the species as a proposal with a source, and let the keeper confirm;
- which independent device cuts the heat if the controller fails.

If the user cannot answer, or tells you to decide, keep going: write the profile and the code, mark each open fact
`# CONFIRM` in the profile, and say that nothing is to be connected to a load until those lines are settled. For an
unknown pin or board, propose the wiring yourself: that is design, not a guess.

For a commercial lamp being converted, find out how its driver is dimmed before planning anything, and keep a way back
to the original controller.

## 2. Profile

Write `<device>.yaml` in the user's project, starting from the closest example. Remove what the device does not have:
an unused section becomes a field and a control that do nothing.

```
npm install --prefix <skill>                             # once
node <skill>/tools/heliarch.mjs check device.yaml
node <skill>/tools/heliarch.mjs describe device.yaml     # the fields it will expose
```

Fix the design, not the message: when the checker asks for a protection on a heater, the device needs one. If the
hardware needs something the schema cannot express, say so and propose the smallest extension; do not hide it in the
firmware, where the UI and central systems cannot see it.

Before writing code, show the user a short summary: what each output does over a day, what happens when each sensor
fails, and the wiring table. This is the cheapest moment to catch a misunderstanding. Wait for an answer only if a
fact from step 1 is still open and the user is there to give it.

## 3. Firmware

Use the toolchain already present, otherwise PlatformIO with the Arduino framework, and pin every version. Look up the
current documentation of libraries and of the LEDC, watchdog and OTA APIs: they changed between Arduino core 2 and 3.

Order matters, because each step can be verified before the next one depends on it:

1. **Core**, plain C++ with no Arduino includes, with its tests. Compile with `g++ -Wall -Wextra` and run them.
2. **Tables** generated from the profile by a script in the project, so that a change to the profile cannot be forgotten in the code.
3. **Shell**: outputs to `safe`, watchdog, sensors, protections. This much is already a safe device.
4. Storage, Wi-Fi, HTTP, MQTT, updates.

Take only what the device needs. No effects in the profile means no effects code, no `year` means no seasons.

## 4. UI

Start from [app](app): it is a complete UI drawn from `GET /api/device`, and works with any profile unchanged. Copy it into
the project and add what this habitat deserves. `npm run device -- device.yaml`, run in this folder, serves it with a
pretend device behind it, so you can develop, test and show the UI without hardware. Open it in a browser at 360 px and on a desktop, and look at the result. `createDevice(profile).unplug(id)` in [tools/device.mjs](tools/device.mjs) gives you a dead sensor and its fault: check that view too.

Design it for this habitat and this keeper. The first screen answers "is everything all right in there?" before
offering any control.

## 5. Verify and deliver

Run every core test in GENERATE.md and compile the firmware for the real board. Then deliver what its section 5 lists,
with three separate lists: **tested** (with the command that proves it), **not tested**, **assumed**. Without the
hardware, every bench test belongs to the second list. Never call a device ready while it does.

End with the bench procedure in order: dummy load first, each protection tripped on purpose, 48 hours running, and only
then the habitat, with the keeper present.

Do not flash a device or send it commands unless the user has agreed to that specific action. A device already in
service may be keeping something alive: save its configuration and firmware image first.

## Changing an existing device

Read its profile and `GET /api/device` first, and compare them: the device may have drifted. Keep field ids: renaming
one breaks history and Home Assistant entities. Change the profile, regenerate, and repeat the tests of what changed
plus all the protection tests.
