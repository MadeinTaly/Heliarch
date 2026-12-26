---
name: heliarch-commander
description: Install Heliarch Commander, the page that manages all the aquarium, terrarium and greenhouse lamps of a house, find the lamps on the home network and add them. Use it when someone wants to install, run or update Commander (Docker, Compose, a NAS, a Raspberry Pi, a home server), control several lamps from one place, use the Heliarch app with WLED, Xaqua, Kessil AP700 or an ESP32 with Heliarch, discover which lamps are on their network, or fix a lamp that Commander says is not reachable.
---

# Install Commander and find the lamps

Commander serves one page that lists the lamps; each opens in the Heliarch app. Read [commander/README.md](../../commander/README.md)
first: types, variables and limits are there. Paths are relative to the root of the repository.

There are animals under these lamps. Two rules hold for the whole job:

- **Finding and testing only read.** Never send a level to see whether a lamp reacts.
- **Adding a lamp that has no Heliarch changes its light at once.** Say so, and wait for a yes for that lamp. If nobody is at home,
  propose to wait. An ESP32 with Heliarch is only opened, and keeps its own day.

## 1. Ask

In one short list, each with the answer you would assume: where it will run (it has to stay on day and night), whether Docker is there,
which lamps they have, the range of the home network, the time zone.

## 2. Install

It is on the branch `commander`. With Docker: the user's time zone in `commander/.env` (`TZ=America/New_York`), then `docker compose -f commander/compose.yaml up -d --build`. Without: Node.js 20.10 or later, `npm ci`, `npm run commander`,
and a service that starts it again after a power cut. Set `TZ`, or the day is shifted by hours.

Check that `http://<host>:8790` answers and that the data survive a restart. If the page is reached by a name with dots, put it in `HOSTS`.
**There is no login.** From outside the house only behind one: a VPN, or a tunnel that asks who you are.

## 3. Find

```
npm run discover                        # the network of this computer
npm run discover -- 192.168.1.0/24      # from Docker, or for another network
```

Only on a network that belongs to the person. It asks with GET, and shows what it recognises. A Xaqua with its original firmware does not
show: use its address, then **Test the connection**. Suggest a fixed address in the router for every lamp.

## 4. Add

For each lamp: type, name, address, test, then the yes of rule two, then **Add**. Draw the day before the lights come on in the morning, or start from
a low one: corals and plants suffer a sudden stronger light. Then tell the person to close the maker's app, or to set it to manual: two controllers fight.

If the lamp is of no known type, the skill [heliarch-driver](../heliarch-driver/SKILL.md) builds what is missing.

## 5. Say what is left

Which lamps run their day in Commander, and stop with it. What was not tried. How to go back: remove the lamp from the list and turn on again
the schedule of the maker's app.
