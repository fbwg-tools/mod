# Plan: Level browser

- **Spec:** [0001](../specs/0001-level-browser.md)
- **Branch:** `feat/level-browser`
- **Status:** In progress

## Tree

```
core ─┬─► A. Loader ──► C. ARCHITECTURE ─┬─► integration
      └─► B. README ─────────────────────┘
```

The tree is narrow because the spec keeps the whole mod in `custom-level-loader.js`, and a file has one owner.

## Core contract

- **Files:** `tests/helpers/fake-game.js`
- **Verify:** the probe below succeeds in both games. `make test` and `make lint` pass. A throwaway script, outside the repo, uses the fake game with the **current** loader to paste a level, read it back with `loadedLevel()`, and return to the menu with `leaveLevel()`.
- [x] Probe done on 2027-01-01: both games, on Linux through Proton, loaded the index and a level with status 200
- [x] Done

### Probe: can the games reach the endpoint?

This comes first, because the feature can't work without it. It changes the real Steam games, so ask the user before installing, and let them start the games.

1. Copy `install.sh` and `custom-level-loader.js` to one temporary folder outside the repo. `install.sh` installs the loader that is next to it.
2. Append to that copy of the loader: an `XMLHttpRequest` for the index that writes its status and answer, or `error`, as text in a fixed `<div>` on top of the page. Elements has no developer tools, so it has to be on the page.
3. Run that `install.sh`. The user starts both games through Steam and reads the text.
4. Run the repo's own `./install.sh` to remove the probe.

If either game shows `error`, stop and take it to the user: the spec has to change.

### `tests/helpers/fake-game.js`

A stand-in for the game and the endpoint, in jsdom. It replaces the one inside `tests/custom-level-loader.test.js`, which skips `state.fade` and so can't test returning.

```js
export const INDEX_URL = 'https://fbwg-tools.github.io/levels/api/v1/levels.json';

/** A minimal level that `parseLevel` accepts, with an object property `id: 7` in `layers[2].objects[0]`. */
export function createLevel() {}

/** Loads the loader into a new page, and shows the main menu. */
export function startGame({ propertiesAsList = false } = {}) {
    return {
        window, // of jsdom
        state, // name of the current game state: 'menu', 'level' or 'levelMenu'
        started, // every level object the game started, oldest first
        requests, // every request to the endpoint, oldest first, see below
        clickCustom() {}, // clicks the Custom button of the current menu
        leaveLevel() {}, // what the game does on both finish and quit
        retryLevel() {}, // what the game does on retry: starts the same level again
        loadedLevel() {}, // async: requests `data/custom-level.json` as the game does, and returns the parsed answer
        wait(seconds) {}, // passes time for the requests
        browser, // the element #custom-level-browser, or null
        dialog, // the element #custom-level-dialog, or null
        click(screen, text) {}, // clicks the visible button in `screen` with exactly this text
        search(text) {}, // sets the search box, and fires `input`
        press(key) {}, // fires a bubbling `keydown` and `keyup` on the focused element, or else on the body
        gameKeys, // the keys that reached the game's own listeners
    };
}

// An entry of `requests`
({
    url, // absolute, as passed on by the loader's patched `open`
    respond(status, body) {}, // a complete answer, with `body` as a string
    fail() {}, // a network error
});
```

`state`, `browser` and `dialog` are getters. The fake behaves like the real games in these points, which were checked in `init.js` of both:

- `menu.skipToLevel(level)` calls `game.state.fade('level', true, false, level)`. Finish and quit call `game.state.fade('levelMenu', true, false, temple)`.
- `state.fade` ignores calls while `fading` is set. Otherwise it changes the state, and for `menu` calls `afterAddContent` and then `layoutContent` on a `Menu` while `fading` is still set, and only then clears it. The fake does all of this synchronously.
- The game's keyboard listeners are on `window`, in the bubble phase. That is what `gameKeys` records.
- The game requests `data/custom-level.json?v=dev-no-cache`, through `XMLHttpRequest`.

The fake `XMLHttpRequest` is on the window before the loader runs, because the loader patches its prototype. It supports `open`, `send`, `abort`, `timeout`, `status`, `responseText` and `onload`, `onerror` and `ontimeout`. `wait` fires `ontimeout` on requests that have been open for `timeout` milliseconds. Answering an aborted or finished request does nothing, as in a browser. A `blob:` URL gives the blob made by the fake `URL.createObjectURL`; those requests aren't in `requests`. `URL.revokeObjectURL` must exist too, as jsdom has neither.

### What the loader must look like from outside

Task A builds this, and the helper, the README and `ARCHITECTURE.md` rely on it.

- The screens are `#custom-level-browser` and `#custom-level-dialog`, each a direct child of `body`. A screen that isn't showing is missing or has `hidden`. At most one shows.
- In the browser: one `<input>` for the search; each level is a `<button>` inside `.levels`, with the name in `.name` and the maker in `.maker`; `.notice` holds the text shown in place of the list, and **Try again**; `.message` is the line for messages. Parts that don't apply have `hidden`.
- Requests use `XMLHttpRequest` with `timeout` and the `on...` handlers, without promises and without extra headers. The screen is then up to date as soon as `respond` returns, and the endpoint needs no CORS preflight.
- Functions and constants: `INDEX_URL`, `REQUEST_TIMEOUT`, `request`, `play`, `patchFade`, `openBrowser`, `createBrowser`, `openDialog`, `createDialog`.

## Tasks

### A. Players can find, play and return to levels in the browser

- **Needs:** core
- **Owns:** `custom-level-loader.js`, `tests/custom-level-loader.test.js`, `tests/level-browser.test.js`
- **Brief:** Build everything under **Contract**, **UI** and **Decisions** of the spec, test-first, with one or more tests for each criterion under "In the tests". Move the existing tests to the helper, with the extra click on **Load your own...**, and put the new ones in `tests/level-browser.test.js`. Stay within what Chromium 66 has, including its DOM: ESLint only catches syntax, so no `replaceChildren` or `inset`, and no `gap` in a flexbox.
  - **Patched `open`:** swap in `levelUrl` only when the URL without its query is exactly `'data/' + FILENAME`. It now matches any URL with that name in it.
  - **Requests:** `request(url, onDone, onFail)` returns a function that cancels it with `abort`. Anything but 2xx goes to `onFail`. Keep one cancel function for the index and one for the level, and call the old one before starting a new request. `new URL(entry.url, INDEX_URL)` can throw, which counts as a failure.
  - **Cancelling:** **Close** and Escape cancel both requests. **Load your own...** cancels only the level, and clears its message.
  - **Playing:** replace the boolean `playing` in a way that also remembers whether the level came from the browser. Every `play` sets that, so a pasted level after one from the browser returns to the plain menu. Retrying a level fades to `level` with the same filename, and must not lose it. Check the level before changing anything, so a rejected level leaves the state as it was.
  - **Returning:** `patchFade` already sends `levelMenu` to `menu`. If the level came from the browser, note there that it has to reopen, and open it in the patched `afterAddContent`, with the new menu object. Save the scroll position when the browser hides and set it again after it shows, instead of trusting the page to keep it.
  - **Keys:** listeners on the overlay aren't enough. After a click on an empty part of a screen, or when the focused button disappears, the focus is on `body`, so keys go to the game and Escape does nothing. Use `keydown`, `keyup` and `keypress` listeners on `window` in the capture phase, which handle Escape and stop the event while a screen is open. Typing, Tab and Enter on a button still work, as those are default actions. Test Escape, and that `gameKeys` stays empty, with the focus on `body` too.
  - **Mouse:** keep stopping mouse events at the overlay, and add `wheel`.
  - **Safety:** anything from the endpoint goes through `textContent`. `innerHTML` is only for the fixed markup.
  - **Look:** share the styles of the current dialog between both screens instead of copying them. The list scrolls by itself, and long names and makers wrap or are cut off with an ellipsis. Focused buttons are clearly visible.
- **Verify:** `make test && make lint`
- [x] Done

### B. The README explains the browser

- **Needs:** core
- **Owns:** `README.md`
- **Brief:** Rewrite **Use**: **Custom** opens the list of levels from the [levels site](https://fbwg-tools.github.io/levels/), how to search and play one, that finishing or quitting leads back to the list, and that this needs internet. Then **Load your own...** for pasting JSON or opening a file, which works offline. Keep the existing bullets on what a level must contain, the look and the save. Mention that a new level can take about 10 minutes to show up. Use the labels exactly as in the spec.
- **Verify:** every label and claim matches the spec.
- [x] Done

### C. `ARCHITECTURE.md` describes the new flow

- **Needs:** A
- **Owns:** `ARCHITECTURE.md`
- **Brief:** Update the introduction, the layout (including `tests/helpers/`), and the flow of playing a level, now with the browser, the requests and the return. Add to the hazards: the mod depends on the endpoint and its `v1` format, old versions keep using the address they shipped with, and answers from the endpoint are untrusted on a page with full access to Node. Correct what is no longer true, such as `playing` and the matching in `open`. Update the "Verified against" line.
- **Verify:** every function, file and state it names exists in the code.
- [x] Done

## Integration

- **Wires:** nothing new: the installers and the `<script>` tag stay the same.
- **Verify:**
  - **Criteria under "In the tests":** `make test && make lint`, with each criterion matched to a test.
  - **In Chromium, before the games:** with the `browser` skill, open a throwaway page outside the repo that runs the loader with a small fake `requirejs` and `Menu`, and an index of 200 levels, one of them with a name of 64 characters and a maker of 39. At 1280 × 720 and 1920 × 1080: the list scrolls while the rest stays in place, nothing overflows, and every state of the spec looks right. With only the keyboard: search, pick a level, **Load your own...**, **Back**, **Close**. This is a newer Chromium, so it doesn't replace the games.
  - **Criteria under "By hand":** ask the user before running `make dev`, which changes the real Steam games. The user then walks through them in both Elements and Fairy Tales. The live index has one level, which is enough there: the long list is only checked in Chromium.
  - **Documentation:** `README.md` and `ARCHITECTURE.md` against the finished code.
- [x] Done

## Deviations

- **Core:** `startGame()` also has `retryLevel()`, so that retrying can be tested. Both games retry with `state.fade('level', true, false, this.levelData)`. Retrying a level from the browser restarts it as normal; the browser comes back only after finishing or quitting.
- **Integration:** `make dev` now also enables the DevTools in both games, through `install.sh --devtools`, to debug a hang when loading a level from the browser in the real game.
- **Core and A:** the plan said the games request exactly `data/custom-level.json`, but Phaser's cache buster adds `?v=dev-no-cache`, so no custom level loaded in the real games. The fake game now adds it too, and the loader ignores the query.
