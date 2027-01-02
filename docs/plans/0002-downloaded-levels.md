# Plan: Downloaded levels

- **Spec:** [0002](../specs/0002-downloaded-levels.md)
- **Branch:** `feat/downloaded-levels`
- **Status:** In progress

## Tree

```
core ─┬─► A. store ─────────┐
      ├─► B. catalog ───────┤
      ├─► C. level screen ──┼─► integration
      ├─► D. browser ───────┤
      └─► E. documentation ─┘
```

**Ownership inside the loader.** The mod ships as one file, `custom-level-loader.js`, so four tasks change it. There, a task owns the body of one function, and changes nothing outside it. The core puts those functions in place as stubs, in the order `createStore`, `createCatalog`, `createLevelScreen`, `createBrowser`, so the changes don't overlap. Helpers that a task needs go inside its own function, and so do its styles, in the markup of its screen. All other files have one owner.

## Core contract

- **Files:** `custom-level-loader.js` (all but the bodies that tasks own), `tests/helpers/fake-game.js`, `tests/helpers/fake-catalog.js`

In the loader:

| Symbol | Contract |
|--------|----------|
| `request(url, onDone, onFail)` | Now asks for an `arraybuffer`. Calls `onDone(bytes)` with a `Uint8Array`, or `onFail(status)`, where `status` is 0 on a network error or timeout. Still returns a function that cancels it. |
| `decode(bytes)` | The text of UTF-8 bytes, without a byte order mark. |
| `parseIndex(text)` | As now, and each level also has `sha256` and `infoUrl`, both `undefined` unless usable by the spec. |
| `isAllowedName(level)` | Whether both `name` and `maker` fit the rules under **Files** in the spec, reserved names included. |
| `levelKey(level)` | A text that is equal for two levels if maker and name are, ignoring capitals. |
| `createStore()` | The copies on disk. Body: task A. |
| `createCatalog(store)` | What is known about all levels, and the actions on copies. Body: task B, but the core builds the index part. |
| `createLevelScreen(catalog)` | Returns `{ open(menu, level, onBack) }`. Body: task C. |
| `createBrowser(catalog, openLevel)` | Returns `{ open(menu), reopen(menu) }` as now. It calls `openLevel(menu, level, onBack)` for a level with a copy. Body: task D. |
| `openBrowser(menu)` | Creates the one store, catalog, level screen and browser on first use, and connects them. |
| `SCREEN_STYLES` | Gets the look of `button[aria-disabled="true"]`, for both screens. |

A **copy** is `{ name, maker, hash }`. `hash` is `null` if the file can't be read. Every `level` parameter takes a copy or an index entry.

The store is synchronous, and throws an `Error` when something fails:

| Member | Contract |
|--------|----------|
| `list()` | All copies, in any order. `[]` if the folder doesn't exist. Throws if the folder can't be read, or without `nodeRequire`. |
| `read(level)` | The bytes of the copy. |
| `save(level, bytes)` | Writes the copy as a whole, over the file of an existing copy if there is one. Throws if the name isn't allowed. |
| `remove(level)` | Deletes the copy, and the folder of its maker if that is empty. |
| `hash(bytes)` | The SHA-256, as 64 lowercase hexadecimal characters. |

The catalog never throws, except from `read`:

| Member | Contract |
|--------|----------|
| `loadIndex()` | Requests the index, and cancels a request for it that is running. Closing the browser doesn't cancel it. |
| `levels()`, `hasFailed()` | The usable index entries, or `null` if the index isn't loaded, and whether loading it failed. |
| `readCopies()` | Reads the folder again. |
| `copies()` | The copies by name and then by maker, ignoring capitals, or `null` if the folder can't be read. |
| `copyOf(level)` | Its copy, or `null`. |
| `markOf(level)` | The state of its copy: `'outdated'`, `'gone'`, or `null` if it is up to date, unknown or there is no copy. |
| `read(level)` | The bytes of its copy. Throws if they can't be read. |
| `save(level, bytes)` | Saves a copy, and returns whether that worked. |
| `download(level)`, `isDownloading(level)` | Starts a download, unless one is running for this level. |
| `refresh(level)`, `refreshStep(level)` | Starts a refresh, unless one is running for this level. The step is `'checking'`, `'updating'` or `null`. |
| `remove(level)` | Cancels what is running for the level, deletes the copy, and returns whether that worked. |
| `subscribe(listener)` | Calls `listener(result)` after every change. `result` is `undefined`, or how a download or refresh ended: `{ action: 'download' \| 'refresh', level, text, isError }`, with the message of the spec in `text`. A successful download has no `result`. |

The stubs let the mod work as it does today: `list()` gives `[]`, `save` does nothing, and the other store actions throw. In the catalog, `copies()` is `[]`, `copyOf`, `markOf` and `refreshStep` give `null`, `isDownloading` gives `false`, `save` gives `true`, and the actions do nothing. `createLevelScreen().open` does nothing. The index part moves from `createBrowser` to the catalog, and the browser uses it.

In the helpers:

- The fake `XMLHttpRequest` supports `responseType = 'arraybuffer'`, and `respond` takes a string or bytes.
- `startGame` gets the option `appData`, a folder. By default that is a new temporary folder, deleted when the process exits. It returns `appData` too.
- `window.nodeRequire` gives the real `fs`, `path` and `crypto`, and a `process` with `env.APPDATA`. The option `nodeModules` replaces modules, for example `fs` with a `renameSync` that throws. `nodeModules: null` leaves `nodeRequire` out.
- `startGame` also returns `menu`, the current one, and `internals`, with `createStore`, `createCatalog`, `createLevelScreen`, `createBrowser` and the small functions above. The helper gets those by adding a line before the final `})();` of the loader text. The loader itself exposes nothing.
- `createFakeCatalog(state)` in `fake-catalog.js` has the members above, answers from a plain object that the test can change, records the actions, and has `notify(result)`. It is scaffolding for C and D, and integration deletes it.

- **Verify:** `notch run test --force` and `notch run lint --force` pass, with no test changed. Each stub is reachable through `internals`.
- [x] Done

## Tasks

Every task that changes the loader has to work in Electron 3, with Chromium 66 and Node 10.2. The tests run on Node 24, and don't notice newer APIs. So no `mkdirSync` with `recursive`, `readdirSync` with `withFileTypes`, `rmSync`, `fs/promises`, `replaceChildren` or `Array.prototype.at`. Chromium 66 does have `TextDecoder` and `focus({ preventScroll: true })`.

### A. Copies are stored on disk

- **Needs:** core
- **Owns:** the body of `createStore` in `custom-level-loader.js`, `tests/store.test.js`
- **Brief:** Build the store of the core contract by **Files** and **Matching** in the spec. Call `nodeRequire` inside the members, not when the store is created, as it can be missing. Get the folder from `nodeRequire('process').env.APPDATA`, and throw if that is empty. Check with `isAllowedName` before anything becomes part of a path, in `read`, `save` and `remove` alike. `list` only takes regular files `<name>.json`, in folders, that pass it. A maker folder that can't be read is skipped with a `console.warn`. `save` finds an existing copy by `levelKey` first, also on a file system that tells capitals apart. It then writes a temporary file in the same folder, whose name doesn't fit the pattern and is unique to this process and write, and renames it over the copy. If that fails, it deletes its own temporary file and throws. `remove` counts a file that is already gone as deleted, and leaves a maker folder with anything in it. Test through `internals.createStore()` on a real temporary folder: the exact bytes (byte order mark, Windows line endings, outside ASCII), every name under **Names** in the acceptance criteria, foreign files and unfinished writes left alone, a failed rename that keeps the old copy, and a missing `nodeRequire`.
- **Verify:** `node --test tests/store.test.js && npx eslint . && npx prettier --check "**/*.js"`
- [x] Done

### B. The catalog knows the state of each level, and downloads, refreshes and removes

- **Needs:** core
- **Owns:** the body of `createCatalog` in `custom-level-loader.js`, `tests/catalog.test.js`
- **Brief:** Build the rest of the catalog by **Endpoint**, **Matching** and **Actions** in the spec, with the texts of both message tables under **UI**. Requests go through `request`, and addresses are resolved against `INDEX_URL`. One that can't be resolved is a failed request.
    - **Published hash:** what an info file said, a 404 included, counts over the index until the index is loaded again. Forget it both when `loadIndex` starts and when an index arrives. A name that isn't allowed never has a copy.
    - **Download:** request, check with `parseLevel`, save. The format passed to `parseLevel` doesn't matter here, as only the received bytes are saved.
    - **Refresh:** the four steps of the spec. Compare with the bytes on disk at that moment, not with the last `readCopies`. A copy that can't be read counts as different, so that refreshing repairs it. A refresh that waits for the index keeps waiting when `loadIndex` is called again, and continues with the index that arrives. Only a 404 of the info file means **No longer online**. A 404 of the level is a failed request. Without `infoUrl`, the step is `'updating'` from the start of the level request.
    - **Running side by side:** requests for different levels don't affect each other. Every end of one clears its step before the listeners are called. After `remove`, nothing that was running for that level writes or reports.

  Test through `internals.createCatalog(store)`, with a small in-memory store in the test file that can be made to fail. Cover the criteria under **Marks** and **Refreshing**, and the ones about downloads.
- **Verify:** `node --test tests/catalog.test.js && npx eslint . && npx prettier --check "**/*.js"`
- [x] Done

### C. The level screen plays, refreshes and removes one copy

- **Needs:** core
- **Owns:** the body of `createLevelScreen` in `custom-level-loader.js`, `tests/level-screen.test.js`
- **Brief:** Build the screen by **Level screen** and **Flows** in the spec, on `createScreen`, with the id `custom-level-copy`, an `h2`, `.maker`, `.message` and `.buttons`. The name comes from `catalog.copyOf(level)`. The message line shows, in this order: the question while asking to remove, the running step, the last result, and else the mark. So a result that arrives during the question shows after **Keep**. Opening the screen forgets the last result, but shows a refresh that is still running. **Play** passes `decode(catalog.read(level))` to `play` with `fromBrowser` set, and hides the screen. If reading fails it says **Couldn't load this level.** **Back**, Escape and a successful removal hide the screen and call `onBack`. Escape while asking does what **Keep** does. Use `aria-disabled` and ignore clicks for **Refresh level** while it runs, so that it keeps the focus. Focus as in the spec and its Decisions. The screen only reacts to results of `refresh` for its own level, compared with `levelKey`, and only while it is showing. A name of 64 characters without spaces and a maker of 39 have to wrap. Names are only set with `textContent`. Test through `internals.createLevelScreen(createFakeCatalog(...))`, every state and message of the spec, and with HTML in a name.
- **Verify:** `node --test tests/level-screen.test.js && npx eslint . && npx prettier --check "**/*.js"`
- [x] Done

### D. The browser has two tabs, marks and downloads

- **Needs:** core
- **Owns:** the body of `createBrowser` in `custom-level-loader.js`, `tests/level-browser.test.js`, `tests/browser-tabs.test.js`
- **Brief:** Build the browser by **Level browser**, **Messages in the browser** and **Flows** in the spec.
    - **Markup:** the tabs are two buttons in `.tabs`, and the current one has `aria-pressed="true"`. Each level is a `.level` row in `.levels`, with the button of the level, holding `.name`, `.maker` and `.mark`, and next to it, if it has no copy, a button `.download`. The name wraps, and never pushes out the mark or **Download**.
    - **Reading:** call `catalog.readCopies()` on `open`, on `reopen`, when coming back from another screen, and when a tab is chosen. `open` also resets to **All levels** and loads the index.
    - **Rendering:** a change from `subscribe` keeps the scroll position, and the focus on the same button of the same level, without scrolling to it. If **Download** disappeared, the focus goes to the button of its level, and if the level did, to the search box. Searching and choosing a tab go to the top. While the browser is hidden, a change must not lose the remembered position.
    - **Picking:** a level with a copy hides the browser and calls `openLevel`. One without is requested as now. When it arrives, `play` comes first, as it throws for a level that can't be played, and then `catalog.save`. If saving fails, **Couldn't save** with the name shows at the next `reopen`.
    - **Messages:** a new one replaces the old one. Starting a download clears an error. Results of `download` show only while the browser is showing. Use `aria-disabled` and ignore clicks for **Downloading...**.

  In `level-browser.test.js`, adapt the helpers to the new rows, and the tests that play one level twice, as the second pick of a level now opens its level screen. Those have to pass with and without tasks A to C. Don't weaken any other test. Test the rest in `browser-tabs.test.js`, through `internals.createBrowser(createFakeCatalog(...), openLevel)`. Call `reopen` yourself there, as the game only knows the browser it made.
- **Verify:** `node --test tests/level-browser.test.js tests/browser-tabs.test.js tests/custom-level-loader.test.js && npx eslint . && npx prettier --check "**/*.js"`
- [x] Done

### E. The documentation describes downloaded levels

- **Needs:** core
- **Owns:** `README.md`, `ARCHITECTURE.md`, `docs/specs/0001-level-browser.md`, `GLOSSARY.md`
- **Brief:** In the README, explain downloading, playing offline, refreshing and removing for players, and correct "The list needs an internet connection" and "No other game files are changed" where they no longer say enough. Say that uninstalling keeps the copies, and where the folder is: `%APPDATA%\fbwg-mod\levels`, and with Proton `steamapps/compatdata/<app id>/pfx/drive_c/users/steamuser/AppData/Roaming/fbwg-mod/levels`, separate for each game. Look up both app ids in the `appmanifest_*.acf` files on this machine, read-only. In `ARCHITECTURE.md`, describe the store, the catalog and the level screen in the layout, the new flow, the conventions (only the store touches the disk, bytes are saved as received) and the hazards (Node 10.2 in the games against Node 24 in the tests, `window.nodeRequire`, names from the site in paths). Write this from the core contract. Leave its "Verified against" line to integration. In spec 0001, link to spec 0002 at the three statements that it replaces. In the glossary, add the **In code** lines for copy and level screen.
- **Verify:** every relative link in the changed files resolves, and each acceptance criterion under **Documentation** is met
- [x] Done

## Integration

- **Owns:** `tests/downloaded-levels.test.js`, and any file above that needs a fix
- **Wires:** nothing new, as `openBrowser` already connects the parts. This is the first time that they run together.
- **Tests:** write `tests/downloaded-levels.test.js`, with one test or more for each criterion under "In the tests", through the **Custom** button, the real store and a temporary folder. Load the mod again by calling `startGame` with the same `appData`. Then delete `fake-catalog.js`: drop the tests of C and D that the new file covers, and run the remaining ones with the real catalog.
- **Verify:**
    - In the tests: `notch run test --force` and `notch run lint --force`.
    - In Chromium: serve a page with a stand-in game and an index of 200 levels from the scratchpad, and walk through it with the `browser` skill. At 1280 × 720 and 1920 × 1080, open **Custom**. Scroll **All levels** to the end, and see that the title, tabs, search box and buttons stay in place. Find the level with a name of 64 characters and a maker of 39, once without a copy and once with each mark, and see that nothing overflows or is pushed out. Do the same in **Downloaded** with 200 copies. Open the level screen of that level, also while it asks to remove. Then download, refresh and remove with only the keyboard, and check that the focus is always visible.
    - In the games: `notch run dev`, and then the user checks the three criteria under "By hand, in both Elements and Fairy Tales". This also settles the assumption about `%APPDATA%` under Proton. It changes the real games, so ask first.
    - Online: the site has the hashes and info files since 2027-01-02. Download a published level through the mod, and see that it is up to date. Then change the copy on disk, which gives the same difference in hash as a change on the site, and see that it shows **Update available** and that **Refresh level** restores the published bytes. Do this in a game, together with the checks above. Seeing a real change on the site needs the user to update a level there, so ask whether they want that.
    - Documentation: compare `ARCHITECTURE.md` with the final code, and update its "Verified against" line.
- [x] Done

## Deviations

- Integration added `tests/helpers/downloads.js`, with the helpers that three test files share.
- The update was checked with a changed copy on disk, not with a level that changed on the site.
