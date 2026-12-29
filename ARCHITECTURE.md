# Architecture

Verified against 5b5aa18 on 2026-12-29, with Elements v3.0.13 and Fairy Tales v3.1.13.

A mod that adds a **Custom** button to the main menu of the Steam versions of *Fireboy & Watergirl: Elements* and *Fairy Tales*, which plays a level from pasted JSON or a file. It is one browser script that patches the running game, plus an installer per platform that copies the script into the game and adds a `<script>` tag. The script is shipped as it is, without bundling, and serves both games. Node, Nx and the linters are only for development.

## Commands

| Task                | Command                                      | Status |
|---------------------|----------------------------------------------|--------|
| Set up              | `make dev-setup`                             | Run |
| Try it in the games | `make dev` (the same as `./install.sh`)      | _Unverified_: changes the real Steam games |
| Pack the zip        | `make build`                                 | Run |
| Test                | `make test`                                  | Run |
| Lint                | `make lint`                                  | Run; skips `install.ps1` when `pwsh` is missing |
| Format              | `make format`                                | Run |
| Install (Linux)     | `./install.sh ["<game folder>"...]`          | Run on copies of both games' `index.html`; the Steam search was not run |
| Uninstall (Linux)   | `./install.sh --uninstall ["<game folder>"...]` | Same |
| Install (Windows)   | `install.bat [-Games "<game folder>"]`       | `install.ps1` is tested in CI on a fake game; `install.bat` and the Steam search are _unverified_, as they need a Windows machine |
| Uninstall (Windows) | `install.bat -Uninstall`                     | Same |

To try a change, run the installer again and restart the game: it copies the script, it does not link it. Without a folder argument, the installers modify every game found in the real Steam libraries.

## Layout

- [`custom-level-loader.js`](custom-level-loader.js): the whole mod, in one IIFE. It holds level validation and conversion (`parseLevel`), starting a level (`play`), the dialog (`createDialog`) and the patches on the game. Depends on globals and modules of the game: `requirejs`, `States/Menu/Menu`, `States/Common/StoneButton`.
- [`install.sh`](install.sh): finds the games through Steam's `libraryfolders.vdf` (native, Flatpak and Snap), then installs or uninstalls.
- [`install.ps1`](install.ps1): the same for Windows, finding Steam through the registry. [`install.bat`](install.bat) is a double-clickable wrapper around it.
- [`README.md`](README.md): user documentation, including what a level must contain.
- [`tests/`](tests/): runs the loader in jsdom with a stand-in for the game, and this platform's installer on a fake game folder. Neither needs the games.
- [`scripts/`](scripts/): packing and PowerShell linting, called by the Nx targets in [`project.json`](project.json). The [`Makefile`](Makefile) is the front door to those.
- [`.github/workflows/`](.github/workflows/): CI on Linux and Windows, the release pull request, and the release itself.

The game's code is not in this repo. It is one minified bundle, `<game>/resources/app/www/js/init.js`. Its levels, useful as test input, are the `levels/*.json` files under `<game>/resources/app/www/data/`.

## Flow: playing a custom level

All steps are in [`custom-level-loader.js`](custom-level-loader.js), except where the game is named.

1. The `<script>` tag runs the loader right after RequireJS. It wraps `XMLHttpRequest.prototype.open`, then waits for the game's `init` bundle.
2. Once `init` has loaded, it wraps `afterAddContent` and `layoutContent` on `Menu.prototype`, to add and position the button. The first menu shown also triggers `patchFade` and `patchTranslations`, which need a live `game`.
3. The button calls `openDialog`. Submitting calls `play`; errors thrown there appear in the dialog.
4. `play` calls `parseLevel`, which validates the level, drops incomplete hints and converts object properties to the format this game reads. The result becomes a blob URL in `levelUrl`.
5. `play` calls the game's own `menu.skipToLevel` with the fake filename `custom-level.json`. The patched `state.fade` sees that name and sets `playing`.
6. The game's level state requests `data/custom-level.json`, and the wrapped `open` swaps in the blob URL.
7. On finish or quit, the game fades to `levelMenu`. While `playing`, the patched `fade` redirects that to `menu`.

## Conventions

- Write for Chromium 66 (Electron 3): no `?.` or `??`. ESLint rejects newer syntax in the loader, but not newer browser APIs.
- Detect differences between the games by feature, not by name: see `asList` in `play` and `measuredWidth` in `layoutContent`.
- Wrap game functions and call the original, as `patchFade` does.
- Reject a level in `parseLevel` with a readable `Error` when the game would crash on it.
- Keep `install.sh` and `install.ps1` equivalent. Both can be run repeatedly, and change nothing in the game but the script and its tag.

## Hazards

- **Passing tests don't prove the mod works in the games.** CI doesn't have them, so a change to the patches, or a game update, needs a manual check in both.
- **`make build` packs the last commit**, not uncommitted changes, because it uses `git archive`.
- **The patches rely on game internals.** Module paths, `skipToLevel`, `state.fade`, the `levelMenu` and `menu` state names and the `|no-locale` suffix all come from the minified bundle, so a game update can break any of them. Recheck against `init.js` of both games.
- **Object properties differ per game.** Elements reads an object, Fairy Tales a list. A change that works in one game can break the other, so test both.
- **The installers match an exact string.** They look for the RequireJS `<script>` ending in `index.html` (`anchor`) and stop at the first game without it, leaving later games untouched.
- **Changing the script name or tag strands old installs.** The installers recognise an earlier install only by the exact current `mod` and `tag` values.
- **Game updates and Steam file verification can remove the mod.** Run the installer again.
- **Several folders in `-Games` probably fail** (_unverified_). [`install.bat`](install.bat) uses `powershell -File`, which passes `"a","b"` as one string instead of an array, although the usage comment in `install.ps1` suggests a list.
