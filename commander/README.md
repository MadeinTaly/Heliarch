# Heliarch Commander

One Heliarch app for every lamp of the house, also for those you cannot or do not want to open.

| Driver | Lamp | Where the day runs | Tried on a real lamp |
|---|---|---|---|
| `heliarch` | an ESP32 with the [Heliarch firmware](../firmware/README.md) | **in the lamp** | yes, reading only |
| `wled` | WLED, white strips with adjustable temperature | in Commander | not yet with this version |
| `xaqua` | Xaqua with its original firmware | in Commander | not yet with this version |
| `kessil` | Kessil AP700 | in Commander | **never**, experimental: only against recorded traffic |

The app is the same one the ESP32 devices use, not a copy: a change to it reaches both.

**When the day runs in Commander, it stops with Commander.** If the computer is off, or the network is down, the lamp stays at
the last level it received. A lamp with the Heliarch firmware does not have this limit.

## Start

Node.js 20.10 or later.

```
npm ci
cp commander/lamps.example.yaml my-lamps.yaml    # your lamps and their addresses
npm run commander -- my-lamps.yaml
```

Open `http://127.0.0.1:8790`: it lists the lamps. Each one has its own port, from 8791 on.

| Variable | Default | |
|---|---|---|
| `HOST` | `127.0.0.1` | `0.0.0.0` to reach it from the other devices of the house |
| `PORT` | `8790` | the list; the lamps take the next ones |
| `DATA` | `commander/data` | the days drawn in the app |
| `TZ` | the one of the computer | the day follows this time zone |

With Docker: `docker build -f commander/Dockerfile -t heliarch-commander .`, then

```
docker run -d --restart unless-stopped -p 8790-8799:8790-8799 -e TZ=Europe/Rome \
  -v ./my-lamps.yaml:/app/my-lamps.yaml:ro -v commander-data:/data heliarch-commander
```

**There is no login: whoever is on your network can change the light. Never expose it to the internet.**

## What it does not do

- Channels are those the lamp understands. `wled` and `kessil` have two, White and Blue: brightness is their sum, up to 100, and
  the colour their ratio. The white of a Kessil AP700 here is the whitest of its blues.
- No temperature, fan or protections: Commander does not read them from the lamp. Its own protections stay in charge.
- A level set by hand, and lights turned off by hand, are forgotten when Commander restarts: the day starts again.
- No acclimation and no lightning.
- Changes made in the lamp's own app are overwritten within a minute.
