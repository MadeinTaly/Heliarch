---
name: heliarch-tank
description: Draw someone's own aquarium in the Heliarch app, from a photo or from a description. Use it when a person shares a picture of their tank, or tells what is in it (fish, plants, corals, rocks, wood, sand, background), and wants to see it in 3D under the light of their lamp instead of the sample tank. Also use it to add, move or recolour something in a tank already drawn.
---

# A tank like theirs

The app draws a tank under the real light of the lamp. This skill turns a photo or a few sentences into the `tank` section
of a profile: which pieces, where, how big, which colours. It is a drawing: it moves no output and changes no day.

The result should make the keeper say "that is mine". Three things do most of the work: the fish they love with the right
shape and colours, the one or two big objects in their real place, and the colours of sand, background and cabinet.

## 1. Look

**From a photo.** Write down, before any YAML: what is behind (black, blue, a wall), the colour of the sand, the big
shapes from left to right with their height compared to the water, the plants or corals and where they are, each kind of fish with body
shape, main colours, marks and how many. Read colours in the lit parts, and correct for the light: under a blue lamp
everything looks blue, and a phone exaggerates it. Leave out equipment, reflections and whatever stands outside the glass.

**From words.** Use what they said. If the number of fish or the main object is missing, ask once, in one short list with
the answer you would assume. Do not ask about the rest: choose, and say what you chose.

A photo of a home is private: do not copy it into a repository or upload it anywhere.

## 2. Write

```yaml
tank:
  width_cm: 120                      # the real width: every other size is in real centimetres
  water: tea                         # clear, green, tea (stained by leaves and wood)
  back: "#14181a"                    # painted background; leave it out for plain water
  stand: "#26282c"                   # cabinet
  ground: {kind: sand, color: "#8a7358", cm: 4}      # sand or soil
  decor:
    - {what: branch, at: [0.25, -0.25], cm: 62, turn: 30, lean: 38}
    - {what: grass, at: [-0.85, -0.6], cm: 46, spread_cm: 26, color: "#5f8f3a"}
  fish:
    - {kind: tetra, cm: 4, count: 12, level: bottom}
    - {shape: disc, cm: 16, count: 2, colors: ["#ff6a2c", "#e8431a", "#ffb27a"], eye: "#ffd23c"}
```

Everything is optional except `what` and `at` for an object, and `kind` or `shape` for a fish. At most 40 objects, 12
kinds of fish, 6 KB. Two complete examples: [discus.yaml](examples/discus.yaml), [oranda.yaml](examples/oranda.yaml).

**`at: [x, z]`** goes from -1 to 1: `x` from the left glass to the right one, `z` from the back to the front. In a photo
taken from the front, what is higher on the sand is further back. Objects are kept inside the glass, and plants and corals
stand on whatever is already under them; `grass` and `carpet` always root in the ground.

| Object `what` | For | Its own |
|---|---|---|
| `stone`, `boulder`, `slab` | mossy, rounded, flat rocks | `color` repaints them |
| `live-rock` | reef rock with coralline algae | |
| `branch`, `log` | driftwood | `lean` tilts it, in degrees |
| `grass` | vallisneria and other tall blades | `cm` height, `spread_cm` width of the clump |
| `carpet` | low lawns | `spread_cm` |
| `broadleaf`, `leafy`, `fern` | anubias and swords, large striped leaves, java fern | red plants: `color` |
| `coral-table`, `-bush`, `-horn`, `-finger`, `-branch` | acropora and other branching corals | `color` of the living tissue |
| `coral-fan`, `-plate`, `-crust`, `-column` | montipora and plating corals | `color` |
| `coral-brain`, `-disc`, `-bubble` | brain corals, fungia, encrusting domes | `color` |
| `pot` | clay pot or amphora, breeding cone | `color` |

`cm` is the longest side, `turn` rotates on the ground (without it, each object gets its own), `lean` tilts.

| Fish | For |
|---|---|
| `kind:` `clown`, `yellow` (tang), `purple` (tang), `hippo` (tang), `flame` (angel), `copperband`, `foxface`, `chromis`, `anthias`, `cardinal`, `gramma`, `sixline`, `firefish`, `tetra` (neon), `pigeon`, `cobalt`, `ruby` (discus), `scalare`, `rummy`, `silver` (tetras) | species already drawn: add only `cm`, `count`, `level` |
| `shape: disc` | discus |
| `shape: angel` | freshwater angelfish |
| `shape: fancy` | orandas, ranchus, fancy goldfish |
| `shape: tall`, `oval`, `fork`, `slim` | tangs and gouramis, most cichlids, shoaling fish, wrasses and danios |
| `shape: cory`, `long` | corydoras, loaches and eels |

With a `shape`: `colors` is `[flank, back, belly]`, the last two optional; `eye` is the iris; `marks` are painted in order.

| `marks` type | Paints |
|---|---|
| `bars`, `lines` | `count` vertical bars, or lines from head to tail |
| `patches`, `spots` | `count` large blotches as on a koi, or many small dots |
| `cap`, `belly`, `half`, `tail`, `edge` | the head as on a red-cap oranda, the belly, the rear half, the tail fin, the rim of the fins |

`level` is `top`, `middle` or `bottom`. Individuals that look different are separate entries: that is what makes them theirs.
More than three of one entry swim as a shoal.

## 3. Check and look

The commands live in the Heliarch repository, two folders above this one. If this skill was installed alone:
`git clone https://github.com/MadeinTaly/Heliarch`, then `npm install && npm run site`.

```
node <heliarch>/tools/heliarch.mjs tank my-tank.yaml       # what is wrong, or ok
npm run --prefix <heliarch> device -- $PWD/my-tank.yaml    # the app at http://127.0.0.1:8787, page Colour
```

Look at it next to the photo with the light around 70 %. Correct in this order: the big objects (place, then size), the
fish, the colours. Two or three rounds are enough; a drawing with ten right objects is better than one with forty.

If you cannot see the page, say so and ask the keeper for a screenshot.

## 4. Hand over

Save one file with only the `tank` section and tell them: in the app, `Options > Your tank > Load the drawing`. It needs firmware
1.7.0 or later, and the lights are not touched. The same section can live in the profile, next to `nickname` and `theme`.

Say what could not be drawn as it is, for example a species rendered with the closest shape.
