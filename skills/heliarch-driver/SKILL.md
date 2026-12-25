---
name: heliarch-driver
description: Bring an abandoned or unsupported aquarium, terrarium or grow lamp back to life under the Heliarch app, by working out how it is controlled and writing a Heliarch Commander driver for it. Use it when a maker has closed, its app or cloud no longer works, a lamp is bricked or no longer supported, someone wants to control a commercial Wi-Fi lamp locally, asks to reverse engineer the protocol of their own lamp, or wants to add a new brand to Commander.
---

# Save a lamp its maker has left behind

Heliarch began this way: an 800 euro Xaqua fixture that was no longer supported, first driven over the network through its own interface, then given a new
controller. This skill does the first part for another lamp: find out how it is spoken to, and write a **driver**, about thirty lines, so that the whole
Heliarch app commands it.

## Limits

- **Only a lamp the person owns**, on their own network, to make it work with their own software. No other people's devices or accounts.
- **No animals under it while you work.** The lamp is taken off the tank, or nothing is sent until it is. A wrong frame may mean full power.
- **Read first, write last.** Nothing is sent to the lamp without a yes for that step, and never when nobody is next to it.
- **Never write its firmware** in this skill. A bad update cannot be undone.
- Facts of a protocol can be described; code, firmware and keys of the maker are not copied into the driver or published. If another project
  already did the work, check its licence and respect it, name included when it asks for it.
- Captures hold passwords, serial numbers and addresses: keep them out of the repository, and clean what goes into tests.

## 1. What is alive

Ask for brand, model, photos of the label, the app's name, what still works and what does not. Then, in this order:

1. Search for an official local interface, a manual, a Home Assistant or ESPHome integration, a protocol already described.
2. Find the lamp in the router's list. Which ports does it open? Does it answer to a page, HTTP, MQTT, plain TCP or UDP, or only Bluetooth?
3. Does the maker's app still reach it at home **with the Internet cut**? If so there is a local protocol to learn.

If it only talks to a cloud that is gone, or to nothing, stop here: the way is a new controller. Go to step 6.

## 2. Listen

Record the maker's app while it does **one thing at a time**, and write down the minute and what was touched: on, off, each channel at 0, 1, 50
and 100 %, one change of the schedule. On Android an app that captures traffic without root, or a capture on the router or access point. If it is
encrypted, say what that means and prefer step 6 to breaking it.

## 3. Understand

Write `PROTOCOL.md` in the person's own folder, and mark each line *seen*, *guessed* or *checked*: transport and port, how a message is framed, the
checksum, what each command does, the range of each channel, how the lamp confirms. Look for what breaks it: how many connections it
takes at once, how fast it can be spoken to, what it does after a power cut, whether the level survives. Old firmware is often fragile: one connection
at a time and a pause between requests is a good start.

Every recorded frame must be explained by your description before you send one of your own.

## 4. Write the driver

A file named after the type, in `drivers` inside Commander's data folder (`/data/drivers` with Docker):

```js
// my-lamp.mjs
export default ({ call }) => ({
  label: 'My lamp', it: 'La mia lampada',                        // shown when adding it; `art`, optional, is the path of its icon
  channels: [{ color: 'royal blue', name: 'Blue' }, { color: 'cold white', name: 'White' }],
  every: 2000,                                                   // ms between messages, at least
  frame: ({ blue, white }) => ({ b: Math.round(blue), w: Math.round(white) }),   // from 0-100 per channel; nothing is sent
  send: (address, frame) => call(address, '/set', frame),         // rejects when the lamp does not confirm
  test: async (address) => { const i = await call(address, '/info'); if (!i?.model) throw new Error('Something answers, but it is not my lamp.'); return i.model; }   // reads only
});
```

`call(address, path, body, options)` speaks HTTP and JSON, GET without a body. For plain TCP see [commander/ap700.mjs](../../commander/ap700.mjs). `send` also gets an object, `memory`, kept for
that lamp: for a calibration or a session. The names of the channels in lowercase are the names `frame` receives.

`find`, optional, lets `npm run discover` recognise it: see [commander/drivers.mjs](../../commander/drivers.mjs), and the drivers beside it as examples.

`frame` must never go beyond what the maker's app was seen sending. All channels at 0 means dark: check what the lamp really does with it.

## 5. Prove it

1. Against a **fake lamp** on the computer that answers like the recording: every recorded frame rebuilt byte for byte, answers in pieces, doubled, missing, and a lamp that disappears.
2. On the real lamp **on a bench**, with the person next to it and the plug within reach: `test` first, then one channel at 1 %, 5 %, then up. Compare with the maker's app.
3. A power cut on the lamp, one on Commander, one on the router. Then a whole day.
4. Over the tank only after that, starting low, with a temperature check on the first days.

Then tell the person how to share it: a pull request that adds the file to `commander/drivers/`, nothing else has to change, with its tests and what was tried on a real lamp and what was not. Say plainly when it is experimental.

## 6. When there is nothing to talk to

The light itself is usually fine: LEDs, drivers and power supply outlive the electronics that command them. An ESP32 with Heliarch takes the place of the dead controller, and the day then runs in
the lamp, without any computer. Use the main skill, [heliarch](../../SKILL.md): it starts from how the LED drivers are dimmed. Mains voltage and capacitors that stay charged
are inside: whoever is not used to them asks someone who is.
