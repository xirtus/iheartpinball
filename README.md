# Kiss — SexOS pinball

A rose-gold, lips-themed 3D pinball table for SexOS. Built first on the Mac (Rust core compiled to WebAssembly, three.js front end), to be ported to SexOS natively. Mechanics were studied from Anderson Mancini's Graveyard Pinball with his encouragement; no code, models or art are taken from it.

- `sim/` Rust core: table geometry, ball physics (240 Hz, 4 substeps), rules. No dependencies.
  `cargo test --release` (includes a 24-game soak and a flipper shot-map test),
  `cargo build --release --target wasm32-unknown-unknown` then copy the .wasm to `web/sim.wasm`.
- `web/` three.js front end (vendored r185). Serve with `python3 -m http.server 8742 --bind 127.0.0.1` and open http://localhost:8742.
  URL options: `?autostart`, `?cam=0..3`, `?eye=x,y,h&at=x,y,h&fov=n` (table metres).
- The dolphin topper (Narayana) and padded-leather rails (Suprasurfer) come from private repos and are not committed; run `scripts/fetch-local-assets.sh` to copy them in. The game runs without them.
- Lips path from SexOS `assets/brand/sexos-lips.svg`. three.js is MIT (`web/vendor/three-LICENSE`).

Controls: Z and / (or arrows) flip, hold Space for the plunger, X . ↑ nudge, C cycles cameras (far, arcade, cinema, close, top, follow, horizon), M music, P pause.

The camera rig (web/js/camera.js) and the ball feel follow Graveyard Pinball closely: its view set, easing, fit-to-width dolly, ball-level launch chase with slow motion, field-of-view punch and trauma shake, real 6.5° rolling gravity, and its restitution and plunger speeds.

License: GPL-3.0-only, like SexOS.
