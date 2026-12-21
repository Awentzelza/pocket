# Pocket DS

A Nintendo DS page for Pocket, laid out for the iPhone Duo held half folded:
the top screen sits above the crease, the touch screen below it with the
controls on either side. It also works on an ordinary phone and in landscape.

It runs the DeSmuME 2015 libretro core inside RetroArch, built for the web by
EmulatorJS (`@emulatorjs/core-desmume2015` 4.2.3, the non-threaded build, core
version 2.0.2). The two files here are that build, unchanged:

- `desmume2015_libretro.js`: RetroArch's web frontend
- `desmume2015_libretro.wasm`: RetroArch with the DeSmuME core

`index.html` is Pocket's own page around them: layout, buttons, touch, saves,
and the menu.

## License

DeSmuME is GPL-2.0-or-later and RetroArch and EmulatorJS are GPL-3.0, so this
folder as a whole is distributed under the GNU GPL version 3; see `LICENSE`.
The rest of Pocket is unaffected.

Source for the core and the frontend:

- DeSmuME 2015 core: https://github.com/EmulatorJS/desmume2015
- RetroArch (EmulatorJS fork): https://github.com/EmulatorJS/RetroArch
- EmulatorJS build scripts: https://github.com/EmulatorJS/EmulatorJS
- npm package: https://www.npmjs.com/package/@emulatorjs/core-desmume2015

## Saves

In-game saves are written by the core to `/data/saves` (an IndexedDB file
system named after that path) every 10 seconds and when the page is hidden or
the menu opens. The last game picked is kept in the `pocket-ds` IndexedDB
database so the home-screen app can resume it.
