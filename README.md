# AstroLoop Circuit

A top-down 2D circuit racer: 3 laps around a figure-eight loop with a central overpass,
an Omega Bend hairpin, and a translucent cyan ghost car of your best lap. Beat the ghost.

## How to play

- **Up / W** — accelerate, **Down / S** — brake / reverse
- **Left / Right** or **A / D** — steer
- **Enter** — start, **P** — pause, **R** — restart after the finish

Off-track grass slows you down but never traps you; the field walls deflect the car.
No time limit, no fail state — finish all 3 laps to see your final time and best lap.

## How to run

Open `index.html` directly in a desktop browser. The game is plain static
files (HTML + ES modules + canvas, two tiny synthesized WebAudio beeps) and makes zero
network requests.

## Screenshot staging

`?shot=start|play|end&seed=N` stages a scene and sets `window.__shotReady` when painted.


Play online: https://veeyine.github.io/astroloop/

Creator: veeyine
