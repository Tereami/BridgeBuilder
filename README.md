# Bridge Builder: Engineering Edition

# [>> PLAY GAME IN BROWSER <<](https://tereami.github.io/BridgeBuilder/)

![Building a bridge and running the train across it](bridge.gif)

## Play
Double-click `index.html`. It works offline in any modern browser.

- Click to start a rod, click again to place it; the next rod starts where it ended. Right-click ends the chain
  (on touch screens, tap the start point again). You can also drag to draw a rod.
- Outside a chain, right-click a joint to remove all its rods, or a rod to remove just that one.
- Every level starts with a 10 t train. Carry it to earn a star, then "Increase mass" makes that level's train 25%
  heavier for another star. Stars are kept in the browser.
- Scenes open one at a time: pass one to unlock the next (the Sandbox opens after level 10). "New game" erases all
  bridges and stars.
- Levels use a 100 x 5 mm steel tube. The Sandbox lets you change material, tube, train and span.
- In a collapse the carriages hit without bouncing, and a coupling breaks when it is bent more than 10 degrees.
- The train sets off whatever state the bridge is in, even with no bridge at all.
- "Rods info" (or I) writes on every rod its length and limits while building, and the percent of the limit in use
  during the test: blue in tension, red in compression, grey up to 50%. After the crossing it shows each rod's peak.
- R rod, D delete, S support (Sandbox only), Ctrl+Z / Ctrl+Y undo and redo, Esc stop.
- Nothing can be built into the middle pier. In the test the ground is
  no support: parts sink into it as into a very thick liquid and get stuck.
- Levels 6 to 10 have sloping tracks (dotted line), rocks and keep-clear zones.
- The track is the line between the banks. Every rod can be up to 6 m long.

## Publish
Upload `index.html` to any static web host. (`layout.html` is its source and is not needed there.)

## Change the code (needs Node.js)
    npm install
    npm run dev      # live preview
    npm test         # checks of the structural calculations
    npm run build    # makes index.html, the single-file game

## Model and its limits
Pin-jointed rods, solved for large displacements as the train advances, so mechanisms are allowed. You win
when the whole train reaches the far bank, even if some rods have failed. The track is lost when an axle has
no rod under it or a track joint moves more than 1 m. Rollers release after 0.1 m of travel either way. Tension limit
A x yield; compression limit from Euler or the Johnson parabola. No safety factors, joint strength, bending
or dynamic effects in the test. The falling animation is for show only.

- src/model.ts     data types
- src/solver.ts    rod limits and train loads
- src/sim.ts       the crossing test
- src/collapse.ts  falling animation
- src/levels.ts    levels
- src/main.ts      editor and drawing

Full description of the game, the files and the code: `DOCUMENTATION.md`.
