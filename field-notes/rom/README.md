# Field Notes: Sawtooth (GBA ROM)

`../FieldNotes.gba` is a real Game Boy Advance ROM of the game. Play it in Pocket, mGBA, Delta, or on hardware with a flash cart.

- 32 KB battery save (SRAM) and the cartridge real-time clock (the same clock chip Pokémon Emerald uses). Without a clock, the game runs its own day in about 48 minutes.
- Controls: D-pad move, A interact / hold to steady and release to shoot, B run / back, R or SELECT camera, START notes, SELECT in camera = settings.

## Building
Requires `gcc-arm-none-eabi` (Ubuntu package) and Python 3 with Pillow.
1. `tools/render.js` exports tiles and sprites from the web game's art code (headless Chrome).
2. `tools/gen.py` converts sprites, font and data into `src/assets.c`; `tools/tiles2.py` draws the world tiles (autotiled ground, decor, canopy layer) into `src/wgfx.c`.
3. `build.sh` compiles and writes the cartridge header (`gbafix.py`).
