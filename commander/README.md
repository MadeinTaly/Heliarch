> **Commander has moved to [MadeinTaly/Heliarch-commander](https://github.com/MadeinTaly/Heliarch-commander)**, with its history. New versions, drivers and issues are there.
> This branch stays as it was for the links that point to it, and is no longer updated. The firmware and the app are on [main](https://github.com/MadeinTaly/Heliarch).

# Heliarch Commander

The manager of the lamps of the house. One page lists them all; choosing one opens Heliarch for it, as if the firmware were
installed on that lamp. It works for those that have it, and for those you cannot or do not want to open.

![Commander on a computer: the lamps on the left, and on the right the app of the one that is open](../docs/commander.png)

| The day of a lamp, drawn by hand | From the phone |
|---|---|
| <img src="../docs/commander-day.png" width="560" alt="The day of a lamp as coloured slots, from sunrise to night"> | <img src="../docs/commander-phone.png" width="380" alt="The list of the lamps, and one of them open, on a phone"> |

These are simulated lamps. This is a real one, the author's reef: an ESP32 with Heliarch, opened and moved by hand from Commander.

[![The colours change in Commander and over the reef](../docs/commander-reef.webp)](https://madeintaly.github.io/Heliarch/commander-reef.mp4)

Twice as fast here: [watch the video](https://madeintaly.github.io/Heliarch/commander-reef.mp4) at normal speed, 27 seconds. The camera is [Shoalgaze](https://github.com/MadeinTaly/Shoalgaze).

| Its day | Blue | Pink |
|---|---|---|
| ![The reef in the light of its day](../docs/commander-reef-day.jpg) | ![The same reef in blue light](../docs/commander-reef-blue.jpg) | ![The same reef in pink light](../docs/commander-reef-pink.jpg) |

| Type | Lamp | Where the day runs | Tried on a real lamp |
|---|---|---|---|
| ESP32 with Heliarch | an ESP32 with the [Heliarch firmware](../firmware/README.md) | **in the lamp** | yes, the author's: colours by hand and back to its day |
| WLED, adjustable white | WLED on a white strip with adjustable temperature | in Commander | no |
| WLED, colour strip | WLED on an RGB strip | in Commander | no |
| Xaqua, original firmware | Xaqua Utopya, Smart Connector | in Commander | its commands, for months, by an earlier program; the day run by Commander, no |
| Kessil AP700 | Kessil AP700 | in Commander | **no, experimental** |
| EcoTech Radion | the Radions of a Mobius tank, [over Bluetooth](#bluetooth-lamps) | in Commander | **no, experimental** |
| Red Sea ReefLED | RSLED50, 90, 160 and 60, 115, 170 | in Commander | **no, experimental** |
| AI Prime HD, Hydra HD | AI Prime HD, Hydra 26 HD, Hydra 52 HD, with the Wi-Fi firmware of the myAI app | in Commander | **no, experimental** |

**First experimental version: do not use it over animals yet.** The only real lamp it has commanded is the author's ESP32 with Heliarch, for a few minutes: all the others were simulated. If you try it on a bench, tell how it
went.

The app is the same one the ESP32 devices use, not a copy: a change to it reaches both.

**On a lamp without Heliarch the experience is limited, because commands are translated for it.** The app says so. And **when the
day runs in Commander, it stops with Commander**: if the computer is off, or the network is down, the lamp stays at the last level
it received, except those over Bluetooth. A lamp with the Heliarch firmware does not have this limit.

## Start

Node.js 20.10 or later.

Commander is on the branch `commander`, not on `main`:

```
git clone -b commander https://github.com/MadeinTaly/Heliarch.git
cd Heliarch
npm ci
npm run commander
```

Open `http://127.0.0.1:8790`, then **Add a lamp**: type, name, address. **Test the connection** only reads.
As soon as a lamp without Heliarch is added, Commander takes over its light and starts a gentle default day.

| Variable | Default | |
|---|---|---|
| `HOST` | `127.0.0.1` | `0.0.0.0` to reach it from the other devices of the house |
| `PORT` | `8790` | |
| `DATA` | `commander/data` | the lamps and the days drawn in the app |
| `DRIVERS` | `drivers` in `DATA` | your own drivers |
| `HOSTS` | | other names it is reached by, separated by commas, for example behind a tunnel with login |
| `ACCESS`, `PASSWORD` | `open` | [who can change things](#who-can-change-things), the first time only |
| `BLUETOOTH_KEY` | | the same word here and where `npm run bluetooth` runs: then the adapter serves only who has it. It is sent to every adapter a lamp names: protect Commander too |
| `TZ` | the one of the computer | the day follows this time zone |

A list of lamps can also be given the first time, as in [lamps.example.yaml](lamps.example.yaml): `npm run commander -- my-lamps.yaml`.

With Docker, from the same folder. Write your own time zone, the day follows it: without one it does not start.

```
echo "TZ=America/New_York" > commander/.env
docker compose -f commander/compose.yaml up -d --build
```

It answers on port 8790 to the whole home network, and it is open until you [set a password](#who-can-change-things). Do not expose it to the internet.

`npm run discover` looks for lamps on the home network, and only reads. The skill [heliarch-commander](../skills/heliarch-commander/SKILL.md) helps to install,
find and add them.

It refuses requests that come from other sites, and addresses outside the home network. **Never expose it to the internet without HTTPS and a login in front.**

## As an app

The page offers to install itself, on the phone and on the computer, until it is installed or you close the offer; the link at the bottom stays. Browsers do it with one
touch only over HTTPS, or on the computer Commander runs on. On a phone over HTTP the page says how to add it to the home screen from the menu of the browser: some then
open it as an app, others as a bookmark.

## Who can change things

Everyone at home, until you decide otherwise. To protect it, **Who can change things** at the bottom of the page: whoever has no password may then
do everything (`open`), only light and effects for 2 hours at most (`light`), or nothing but look (`look`). For the first start it can also come from the YAML file, or from
`ACCESS` and `PASSWORD`; afterwards it is changed only from the page:

```yaml
access: look
password: a-password-of-mine
lamps: [...]
```

- Commander keeps no password, only what is needed to recognise it. The browser gets a cookie, and a new password sends away those that were in.
- It protects Commander, not the lamps: an ESP32 with Heliarch has [a password of its own](../firmware/README.md#who-can-change-things), and a WLED or another lamp can still be
  commanded directly by whoever is on the network.
- Over plain HTTP whoever listens on the network can read it.
- Forgotten? Stop Commander, delete `_access.json` from its data folder and start it again: it is open, the lamps and their days stay.

## Bluetooth lamps

Some lamps speak only Bluetooth. There are two ways to them, choose one:

- an ESP32 near the lamp, as a [Bluetooth gateway](../firmware/README.md#bluetooth-gateway): it runs the day by itself, and Commander only opens it, like any ESP32 with Heliarch;
- **a Bluetooth adapter**, for example a USB one: Commander runs the day and speaks to the lamp through it. It can be in the computer of Commander or in another one, near the lamp.

For the adapter, on the computer that has it, install the library once: `npm install --no-save @stoprocent/noble`. On Linux it needs direct access to the
adapter, that is root or the capabilities `NET_RAW` and `NET_ADMIN`: better an adapter only for this. Then add the lamp, type **EcoTech Radion**, with this address:

| Where the adapter is | Address |
|---|---|
| in the computer of Commander | `usb/405F`. Commander starts what is needed by itself |
| in another computer of the house | `192.168.1.20/405F`, after `npm run bluetooth` on that computer, which answers on port 8791 |

`405F` is the Mobius tank. Leave it out and press **Test the connection**: it lists those in range. It is asked on purpose, the only one around could be a neighbour's.
In Docker `usb/` does not work, the adapter stays with the host: run `npm run bluetooth` there, outside Docker, and give the address of the host.

- **The levels are of the full power of the lamp.** The general brightness set in the Mobius app does not count while Commander holds the light: if yours is dimmed there, start from a low day.
- Close the Mobius app: a lamp accepts one connection at a time.
- It commands all the lights of that tank of the same model together. No effects. Colours the lamp does not have are named in the app.
- **If Commander stops, within 15 minutes the lamps go back to the schedule of the Mobius app by themselves.**
- `npm run bluetooth` answers only to the home network, and can only list the tanks in range and hold a light. With `BLUETOOTH_KEY` it serves only Commander.

The protocol is the work of [home-assistant-ecotech-mobius](https://github.com/denov/home-assistant-ecotech-mobius) (AGPL-3.0-or-later). Not affiliated with EcoTech Marine.

## Your lamp was abandoned by its maker?

The app is gone, the cloud is closed, but the LEDs still work. **You can bring it back.** This project started from an 800 euro Xaqua fixture that was no longer
supported, and is lit again every day.

The skill [heliarch-driver](../skills/heliarch-driver/SKILL.md) guides you, or your coding assistant, through it: find out how your own lamp is spoken to, describe it,
write a small driver, try it safely. Then the whole Heliarch app commands your lamp. If it no longer talks to anything, the main skill gives it a new
controller with an ESP32.

Made one? Send it: the next person with the same dead lamp only has to choose it from the list.

## What it does not do

- Channels are those the lamp understands. On WLED with adjustable white and on the AP700 there are two, White and Blue: brightness
  is their sum, up to 100, and the colour their ratio. The white of an AP700 here is the whitest of its blues.
- On the ReefLED 60, 115 and 170, which take a colour temperature, the strongest of White and Blue is the intensity and their ratio the colour.
- On the AI lamps 100 is the normal maximum: the "HD" boost of a single colour is not used. Commander turns off the lamp's own schedule: turn it on again if you remove it.
- A ReefLED stays in manual mode when you remove it: set it to automatic again in its app.
- No temperature, fan or protections: Commander does not read them from the lamp. Its own protections stay in charge.
- A level set by hand, and lights turned off by hand, are forgotten when Commander restarts: the day starts again.
- No acclimation and no lightning.
- Changes made in the lamp's own app are overwritten within a minute.
