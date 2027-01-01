# Architecture

Verified against 3ace60d on 2027-01-01, by reading the code, running the tests and linters, using the level browser in desktop Chromium with a stand-in game, and playing levels through it in both games on Linux through Proton. The game versions were last recorded on 2026-12-29: Elements v3.0.13 and Fairy Tales v3.1.13.

A mod that adds a **Custom** button to the main menu of the Steam versions of *Fireboy & Watergirl: Elements* and *Fairy Tales*, which opens a list of the levels on the [levels site](https://fbwg-tools.github.io/levels/), and also plays a level from pasted JSON or a file. It is one browser script that patches the running game, plus an installer per platform that copies the script into the game and adds a `<script>` tag. The script is shipped as it is, without bundling, and serves both games. Node, notch and the linters are only for development.

## Commands

| Task                | Command                                      | Status |
|---------------------|----------------------------------------------|--------|
| Set up              | `notch run dev-setup`                        | Run |
| Try it in the games | `notch run dev` (`./install.sh --devtools`)  | Run; changes the real Steam games             |
| Pack the zip        | `notch run build`                            | Run |
| Test                | `notch run test`                             | Run |
| Lint                | `notch run lint`                             | Run; skips `install.ps1` when `pwsh` is missing |
| Format              | `notch run format`                           | Run |
| Install (Linux)     | `./install.sh ["<game folder>"...]`          | Run on copies of both games' `index.html`; the Steam search was not run |
| Uninstall (Linux)   | `./install.sh --uninstall ["<game folder>"...]` | Same |
| Install (Windows)   | `install.bat [-Games "<game folder>"]`       | `install.ps1` is tested in CI on a fake game; `install.bat` and the Steam search are _unverified_, as they need a Windows machine |
| Uninstall (Windows) | `install.bat -Uninstall`                     | Same |

To try a change, run the installer again and restart the game: it copies the script, it does not link it. Without a folder argument, the installers modify every game found in the real Steam libraries.

## Layout

- [`custom-level-loader.js`](custom-level-loader.js): the whole mod, in one IIFE. It holds the requests to the levels site (`request`), level validation and conversion (`parseLevel`), starting a level (`play`), the level browser (`createBrowser`), the dialog for your own levels (`createDialog`), what those two screens share (`createScreen`, `captureKeys`) and the patches on the game. Depends on globals and modules of the game: `requirejs`, `States/Menu/Menu`, `States/Common/StoneButton`.
- [`install.sh`](install.sh): finds the games through Steam's `libraryfolders.vdf` (native, Flatpak and Snap), then installs or uninstalls.
- [`install.ps1`](install.ps1): the same for Windows, finding Steam through the registry. [`install.bat`](install.bat) is a double-clickable wrapper around it.
- [`README.md`](README.md): user documentation, including what a level must contain.
- [`tests/`](tests/): runs the loader in jsdom, and this platform's installer on a fake game folder. Neither needs the games or the internet. [`tests/helpers/fake-game.js`](tests/helpers/fake-game.js) is the stand-in for the game and the levels site.
- [`scripts/`](scripts/): packing and PowerShell linting, called by the notch targets in [`notch.toml`](notch.toml), which also holds the version.
- [`.githooks/`](.githooks/): rejects commits that aren't Conventional Commits, as notch leaves those out of the version and the changelog.
- [`.github/workflows/`](.github/workflows/): CI on Linux and Windows, the release pull request, and the release itself.

The game's code is not in this repo. It is one minified bundle, `<game>/resources/app/www/js/init.js`. Its levels, useful as test input, are the `levels/*.json` files under `<game>/resources/app/www/data/`.

## Flow: playing a custom level

All steps are in [`custom-level-loader.js`](custom-level-loader.js), except where the game is named. The [spec](docs/specs/0001-level-browser.md) has the behaviour of the screens.

1. The `<script>` tag runs the loader right after RequireJS. It wraps `XMLHttpRequest.prototype.open`, adds the key listeners of `captureKeys`, then waits for the game's `init` bundle.
2. Once `init` has loaded, it wraps `afterAddContent` and `layoutContent` on `Menu.prototype`, to add and position the button. The first menu shown also triggers `patchFade` and `patchTranslations`, which need a live `game`.
3. The button calls `openBrowser`. The browser requests the index at `INDEX_URL`, `parseIndex` keeps its usable entries, and `searchLevels` filters them on every change of the search box.
4. Picking a level requests its `url`, resolved against `INDEX_URL`, and passes the answer to `play`. **Load your own...** calls `openDialog` instead, where submitting passes the pasted JSON or the file to `play`. Errors thrown by `play` appear in the screen that called it.
5. `play` calls `parseLevel`, which validates the level, drops incomplete hints and converts object properties to the format this game reads. Only then does it replace `loaded`, which holds `{ url, fromBrowser }`: a blob URL of the result, and whether the level came from the browser.
6. `play` calls the game's own `menu.skipToLevel` with the fake filename `custom-level.json`. The patched `state.fade` sees that name and sets `playing` to `loaded`.
7. The game's level state requests `data/custom-level.json?v=dev-no-cache`. The wrapped `open` swaps in the blob URL for exactly that address, whatever the query, so a published level with the same filename still comes from the site.
8. On finish or quit, the game fades to `levelMenu`. While `playing` is set, the patched `fade` copies its `fromBrowser` to `returning` and goes to `menu` instead, which sets `playing` back to `null`.
9. If `returning` is set, the patched `afterAddContent` clears it and reopens the browser on the new menu, with the same list, search and scroll position, and without a new request.

On retry, the game fades from `level` straight to `level` with the same level data. That never passes through the menu: `playing` stays set, and the browser comes back only after finishing or quitting.

## Conventions

- Write for Chromium 66 (Electron 3): no `?.` or `??`. ESLint rejects newer syntax in the loader, but not newer browser APIs.
- Detect differences between the games by feature, not by name: see `asList` in `play` and `measuredWidth` in `layoutContent`.
- Wrap game functions and call the original, as `patchFade` does.
- Reject a level in `parseLevel` with a readable `Error` when the game would crash on it.
- Set text from the levels site, including error messages, with `textContent`. `innerHTML` is only for the fixed markup in `createScreen`.
- Send requests to the levels site through `request`, and cancel the previous one before starting a new one, so a late answer does nothing.
- Keep `install.sh` and `install.ps1` equivalent. Both can be run repeatedly, and change nothing in the game but the script and its tag. Only `install.sh` has `--devtools`, for development: it also changes the game's `main.js` so that Ctrl+Shift+I opens the DevTools, and `--uninstall` undoes that.

## Hazards

- **Passing tests don't prove the mod works in the games.** CI doesn't have them, so a change to the patches, or a game update, needs a manual check in both. `tests/helpers/fake-game.js` only copies the behaviour the loader relies on, so it can be wrong in the same way as the loader.
- **Answers from the levels site are untrusted.** The game's page has full access to Node, so a script that gets into it can do anything on the player's computer. Never put a name, maker or error message in the page as HTML, and only parse a level as JSON.
- **The browser depends on the endpoint and its `v1` format**, which live in the [levels repository](https://github.com/fbwg-tools/levels). If either changes, the list fails to load or misses levels. **Load your own...** keeps working.
- **Old versions keep using the `INDEX_URL` they shipped with**, as players update the mod by hand. After a move, the old address has to stay online for as long as those versions are in use.
- **`notch run build` packs the last commit**, not uncommitted changes, because it uses `git archive`.
- **The patches rely on game internals.** Module paths, `skipToLevel`, `state.fade`, the `level`, `levelMenu` and `menu` state names, the address `data/custom-level.json` and the `|no-locale` suffix all come from the minified bundle, so a game update can break any of them. Recheck against `init.js` of both games.
- **Object properties differ per game.** Elements reads an object, Fairy Tales a list. A change that works in one game can break the other, so test both.
- **The installers match an exact string.** They look for the RequireJS `<script>` ending in `index.html` (`anchor`) and stop at the first game without it, leaving later games untouched.
- **Changing the script name or tag strands old installs.** The installers recognise an earlier install only by the exact current `mod` and `tag` values.
- **Game updates and Steam file verification can remove the mod.** Run the installer again.
- **Several folders in `-Games` probably fail** (_unverified_). [`install.bat`](install.bat) uses `powershell -File`, which passes `"a","b"` as one string instead of an array, although the usage comment in `install.ps1` suggests a list.
