# How to help

**The most useful thing is a try on a real device.** Most boards and samples have only been tested on a computer.

## Tell how it went

Open an [issue](https://github.com/MadeinTaly/Heliarch/issues), also when everything worked. Write:

- board and chip, version of the firmware, what is wired to it;
- the profile, **without `firmware.password`, `firmware.wifi` and the credentials of the broker**: the one from **Export YAML** has no passwords but may
  show the address of the broker;
- the log, from **Options > Log of the device** or `/log`;
- what you expected and what happened.

A security problem: open an issue that says only that there is one, without the details. You will be told where to send them.

## Change something

```
git clone https://github.com/MadeinTaly/Heliarch && cd Heliarch
npm install
npm test                                       # profiles, simulator, app
firmware/test/run.sh                           # the logic of the firmware, with g++ or CXX=clang++
npm run device -- profiles/reef-simple.yaml    # the app, on a pretend device
npm run site                                   # the simulator, in dist/
```

| To change | Look in |
|---|---|
| a board | `boards.json`, then `node tools/pinout.mjs` draws it and [docs/boards.md](docs/boards.md) lists it |
| what a profile may say | `profile.schema.json`, `profile/check.mjs`, `profile/compile.mjs`, [SPEC.md](SPEC.md) |
| a setting people change later | `profile/settings.mjs`, then `npm run settings` |
| what the light does | `firmware/heliarch/core.h`, with a test in `firmware/test/`; `tools/sim.mjs` must say the same |
| the app | `app/`; words in `web/i18n.mjs`, in English and Italian |
| a lamp with Bluetooth only | `ble.json` and a file like `firmware/heliarch/mobius.h` |

A few rules:

- Pure logic stays in `core.h`, where a computer can test it. A new branch or formula comes with a test.
- Nothing may make a light brighter in one step, nor go past the thermal protection.
- A device already in use must read its memory after the update: do not change what is saved, add to it.
- Say what you tried on hardware and what you did not.

Contributions are under the [AGPL-3.0](LICENSE), as the rest.
