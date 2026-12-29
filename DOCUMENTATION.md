# Bridge Builder: Engineering Edition. Project documentation

First release, 29 December 2026.

## 1. What it is

A browser game about building bridges. You place steel tubes on a 1 m grid, joined by hinges, and a train crosses
what you built. Each tube has a real tension limit and a real buckling limit, and the bridge is solved as a
structure while the train advances.

The finished game is one file, `index.html`. It needs no server, no internet connection and no installation.

## 2. How to play

### Building

| Action | How |
|---|---|
| Start a rod | Click a grid point |
| Place it | Click the second point, or press, drag and release. The next rod starts where this one ended |
| End the chain | Right-click, Esc, or click the start point again (the way to do it on touch screens) |
| Remove a joint with all its rods | Right-click the joint |
| Remove one rod | Right-click the rod, or use Delete (D) and click it |
| Undo, redo | Ctrl+Z, Ctrl+Y |
| Start the level again | Clear |

While you draw, orange dots show the points a rod can reach, and a note by the pointer shows its length and limits.

### Rules

- A rod is at most **6 m** long, and each level limits the total length of rod.
- Every level uses the same tube: **steel, 100 mm diameter, 5 mm wall**.
- Rods cannot go into rock, into the middle pier or into a keep-clear zone.
- The **track** is the line between the banks (dotted while building). Rods lying along it carry the rails.
- The train always sets off, even with no bridge. You pass when the whole train reaches the far bank, even if
  some rods broke on the way.

### Stars and progress

- Every level starts with a **10 t** train. Getting it across earns one star.
- "Increase mass" makes that level's train 25% heavier, for one more star:
  10, 12.5, 15.6, 19.5, 24.4, 30.5, 38.1, 47.7, 59.6 t and so on. Each mass pays once.
- The next level opens when you have passed the one before it at least once. The Sandbox opens after level 10.
- "New game" (top of the panel) erases all bridges, stars and settings, after asking.

### Reading the results

- **Rod colours** during the test: blue is tension, red is compression, stronger colour is closer to the limit.
  After a successful crossing: green is lightly loaded, red is near the limit.
- **Rods info** (button or I, on by default): while building, each rod's length, tension limit (t.l.) and
  compression limit (c.l.). During the test, the percent of the limit in use (red: compression over 50%,
  blue: tension over 50%, grey: 50% or less). 100% means the rod has failed; values just under it show a decimal.
- **Rod inspector**: the same data in detail for the rod under the pointer.

### Levels

| # | Name | Span, m | Rod allowed, m | What makes it different |
|---|---|---|---|---|
| 1 | The creek | 8 | 30 | Fixed support and roller |
| 2 | The river | 16 | 75 | Longer span |
| 3 | The long reach | 24 | 125 | Buckling matters |
| 4 | The gorge | 24 | 120 | Two extra supports on the rock walls |
| 5 | Two spans | 32 | 140 | Middle pier on a roller |
| 6 | The climb | 24 | 110 | Track rises 6 m |
| 7 | The stack | 32 | 135 | Off-centre rock carrying a support |
| 8 | Shipping lane | 24 | 125 | Nothing may hang below the middle |
| 9 | The overhang | 28 | 135 | Rock overhead, track drops 4 m |
| 10 | The balcony | 16 | 70 | Supports on the left wall only |
| S | Sandbox | 24 | 1000 | Free material, tube, train, span and supports; no stars |

## 3. The engineering model

### Rod limits (`src/solver.ts`)

For a tube with area A, second moment I, radius of gyration i = √(I/A), length L and slenderness λ = L/i:

- Tension limit: A·σy
- Transition slenderness: λt = π·√(2E/σy)
- Compression, λ ≥ λt (Euler): π²·E·I / L²
- Compression, λ < λt (Johnson parabola): A·σy·(1 − σy·λ² / (4π²E))

For the standard tube (E = 200 GPa, σy = 250 MPa): tension 373 kN; compression 279 kN at 3 m, 206 kN at 4 m,
133 kN at 5 m.

### The train

A locomotive and three carriages of equal mass, four axles each at 0, 0.75, 2.25 and 3 m, cars 4 m apart, 15 m in
total. It moves at 3 m/s. Its weight is shared equally between the 16 axles.

### The crossing test (`src/sim.ts`)

For each train position (steps of 0.1 m at most):

1. Each axle on the bridge is shared between the two ends of the track rod under it. Rod self-weight goes to the joints.
2. The equilibrium shape is found by minimising potential energy (damped Newton iteration, large displacements).
   This is why mechanisms and hanging shapes are allowed: they move until they find balance.
3. A roller that has slid more than 0.1 m stops supporting, and the step is solved again.
4. The most overloaded rod at or above 100% is removed, and the step is solved again, until nothing is overloaded.

The train falls if an axle has no rod under it, a track joint has moved more than 1 m, or no equilibrium is found.
A sideways load of 0.2% of each vertical load stops anything balancing on a knife edge, and rollers have a weak
horizontal grip.

### The collapse animation (`src/collapse.ts`, `src/debris.ts`, `src/ground.ts`)

This is for show and decides nothing. Joints and axles are point masses moved step by step under gravity.

- Rods keep their length; water slows things down; ground acts as a very thick liquid that holds what sinks into it.
- Cars do not bounce or pass through each other. A coupling breaks when it is bent more than 10°.
- Failed rods are drawn bent (buckled) or as two halves (torn) that never grow longer than built.

### What the model leaves out

No safety factors, joint strength, bending, fatigue, wind or dynamic (impact and vibration) effects. Rods do not
break during the collapse animation, and forces are not recalculated then. It is a game, not a design tool.

## 4. Files

| File or folder | What it is |
|---|---|
| `index.html` | **The game.** Written by `npm run build`; do not edit by hand |
| `DOCUMENTATION.md` | This document |
| `README.md` | Short instructions |
| `layout.html` | Source of the page: layout, styles, panel. On its own it does not run the game |
| `src/` | Game code, TypeScript |
| `tests/` | Automated checks |
| `package.json`, `package-lock.json` | Tools needed to build, with exact versions |
| `tsconfig.json` | TypeScript settings |
| `vite.config.ts` | Build settings: packs everything into one HTML file |

## 5. Code structure

### Technology

TypeScript, drawn on an HTML canvas, with no framework and no physics library. Vite builds it, Vitest tests it.
The released game has no third-party runtime code to load.

### Modules in `src/`

| Module | Contents | Main names |
|---|---|---|
| `model.ts` | Data types, material presets, geometry | `Rod`, `Material`, `Terrain`, `ROD_MAX`, `isTrack` |
| `solver.ts` | Rod limits, train axles, track checks | `limits`, `utilisation`, `axles`, `deckGap`, `SPEED` |
| `sim.ts` | The crossing test | `Crossing`, `SAG_MAX`, `ROLLER_PLAY` |
| `collapse.ts` | Falling bridge and train | `Collapse`, `COUPLING_MAX` |
| `debris.ts` | Shapes of failed rods | `Debris` |
| `ground.ts` | Piers, rocks, keep-clear zones, soil | `hitsGround`, `piers`, `inSoil` |
| `reach.ts` | Where a new rod may end | `rodEnd`, `fits` |
| `levels.ts` | Levels, Sandbox, test solutions | `LEVELS`, `TRAIN`, `SOLUTIONS`, `pratt` |
| `stars.ts` | Stars, mass steps, unlocking | `award`, `unlocked`, `weightAt`, `STEP` |
| `main.ts` | Screen, editor, game flow | see below |

`main.ts` is the only module that touches the page. The others are plain calculations, which is why they can be
tested without a browser.

### Inside `main.ts`, in order

1. State: current level, design, tool, undo and redo, progress.
2. Level handling: `openLevel`, `syncInputs`, `showStars`, `change`, `travel`.
3. Drawing: `draw` and its helpers for scene, supports, train, failed rods and labels.
4. Test run: `runTest`, `advance`, `fall`, `congratulate`, `inspector`.
5. Input: pointer, keyboard, buttons, settings, export and import.
6. The frame loop, `frame`.

A run is in one of three states: `train` (crossing, `Crossing` solves each step), `fall` (`Collapse` animates) or
`done` (crossed). Without a run you are editing.

### How data flows

    clicks -> design (rods, supports)
    design + material + train -> Crossing -> forces, broken rods
    if the track is lost -> Collapse (animation)
    if the train arrives -> stars.award -> progress

### Saved data

Kept in the browser's local storage. All keys start with `bb.`.

| Key | Contents |
|---|---|
| `bb.level0` to `bb.level4` | Bridges of levels 1 to 5 |
| `bb.stage5` to `bb.stage9` | Bridges of levels 6 to 10 |
| `bb.sandbox` | Sandbox design |
| `bb.material` | Sandbox material and tube |
| `bb.progress` | Stars and chosen train mass per level |
| `bb.current` | Last open level |
| `bb.info` | Rods info on or off |

Data belongs to one browser and one address. Moving the game to a website starts with empty progress. Export and
Import move a single bridge between them.

## 6. Changing the game

Needs Node.js (a current LTS version). In the project folder:

    npm install       # once
    npm run dev       # live preview while editing
    npm test          # automated checks
    npm run build     # type check, then writes index.html

| To change | Edit |
|---|---|
| Level span, supports, budget, rocks, track, hint | `LEVELS` in `src/levels.ts` |
| Starting train mass, or the 25% step | `BASE_WEIGHT` (kN) and `STEP` in `src/stars.ts` |
| Longest rod | `ROD_MAX` in `src/model.ts` |
| Tube used on levels | `DEFAULT_MATERIAL` in `src/model.ts` |
| Train speed | `SPEED` in `src/solver.ts` |
| Allowed track sag, roller travel | `SAG_MAX`, `ROLLER_PLAY` in `src/sim.ts` |
| Coupling break angle | `COUPLING_MAX` in `src/collapse.ts` |

After changing levels, the train or the tube, run `npm test`: it checks that every level can still be won at the
starting mass.

### Tests

| File | Checks |
|---|---|
| `solver.test.ts` | Rod limits against hand figures, crossing behaviour, every level winnable |
| `ui-rules.test.ts` | New-rod length rules and collapse behaviour |
| `ground.test.ts` | Ground, piers and obstacles |
| `debris.test.ts` | Failed rods keep their length |
| `train.test.ts` | Crashing train does not bounce, couplings break |
| `stars.test.ts` | Mass steps, stars, unlocking |

There are no automated tests of the screen and buttons; those were checked by hand-written browser scripts during
development, which are not part of the project.

## 7. Publishing

Upload `index.html` to any static web host (GitHub Pages, Netlify, Cloudflare Pages or similar). It is the only
file the game needs, and it opens at the site address by default. No server code or database is needed.

Before going public:

- **Name.** "Bridge Builder" is the name of an earlier commercial game. Consider a name of your own.
- **Licence.** Decide how others may use the code. `package.json` currently holds the tool's default, ISC.
- **Devices.** It has been tested on desktop Chromium. Try phones, tablets and other browsers.

## 8. Ideas for later versions

- A short tutorial.
- Rods that keep breaking during the collapse.
- A results table of the heaviest train per level, or sharing bridges by link.
- Adjust material budgets on the early levels if they prove too easy.
