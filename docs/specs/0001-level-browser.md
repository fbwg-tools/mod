# 0001. Level browser

- **Status:** Implemented
- **Date:** 2027-01-01

## Problem

Accepted levels are on the [levels site](https://fbwg-tools.github.io/levels/), but the mod can't reach them. To play one, a player has to leave the game, find the level on the site, download or copy it, and load it through the **Custom** dialog. Every next level takes the same steps again.

## Behaviour

The **Custom** button on the main menu opens the **level browser**: a list of all accepted levels, loaded from the site. Picking a level starts it. Replaced by [spec 0002](0002-downloaded-levels.md) for a downloaded level, which opens its own screen. This works the same in Elements and Fairy Tales.

**Finding a level.** Alex clicks **Custom**, types `lava`, and sees _Lava Maze_ by Sam. Alex clicks it, and the level starts.

**Playing the next one.** Alex finishes the level, or quits it. The main menu comes back with the browser open on top, still showing the results for `lava`.

**Testing your own level.** Sam clicks **Custom** and then **Load your own...**, and gets the dialog to paste JSON or open a file. Finishing that level leads to the main menu, as before.

**No internet.** The browser says that the levels couldn't be loaded, and offers to try again. **Load your own...** still works.

## Out of scope

- Previews, ratings, and marking levels as played or completed.
- Filtering on one maker by clicking their name. Searching for the name does nearly the same.
- Showing which game a level was made for. The index doesn't say.
- Submitting levels from the game.
- Playing levels from the browser offline, or keeping them on disk. Replaced by [spec 0002](0002-downloaded-levels.md), which saves them.
- A setting for the address of the endpoint.
- Controlling the browser with a gamepad.

## Contract

### Endpoint

The mod is a client of the [endpoint of the levels repository](https://github.com/fbwg-tools/levels/blob/develop/docs/specs/0002-level-browser.md#endpoint), which promises not to change these fields within `v1`. The **index** is at `https://fbwg-tools.github.io/levels/api/v1/levels.json`:

```json
{
    "levels": [{ "name": "Lava Maze", "maker": "Sam", "url": "levels/Sam/Lava%20Maze.json" }]
}
```

| Field   | Type   | Meaning                                                                         |
|---------|--------|---------------------------------------------------------------------------------|
| `name`  | string | The name of the level                                                           |
| `maker` | string | The GitHub username of its maker                                                |
| `url`   | string | Where the level is, relative to the URL of the index, already percent-encoded   |

- The URL of the index is one constant in `custom-level-loader.js`, and the only address in the code. Level addresses always come from `url`, so moving the endpoint means changing that constant.
- The index is usable if it is JSON with a list in `levels`. Anything else counts as a failure to load.
- An entry without a string in all three fields is left out. Unknown fields are ignored.
- The list keeps the order of the index, which is by name and then by maker.

### Requests

- The index is requested each time **Custom** is clicked, and by **Try again**. The browser's normal HTTP cache applies, so a new level can take about 10 minutes to show up.
- On returning from a level, the list that was already loaded is shown, without a new request.
- A level is requested only when it is picked. Replaced by [spec 0002](0002-downloaded-levels.md), where downloading and refreshing request it too.
- A request fails on a network error, on any status other than 2xx, or after 15 seconds without a complete answer.
- Only the last request counts. An answer that arrives after the browser was closed, or after another level was picked, does nothing. Replaced by [spec 0002](0002-downloaded-levels.md) for the index, downloads and refreshes, which go on. It still holds for a picked level.
- Requests to the endpoint are never answered with the loaded custom level, whatever the level is called. A published level can be called `custom-level`, so only the game's own request for `data/custom-level.json` is answered that way. Both games add `?v=dev-no-cache` to it, so the query is ignored.

### Playing

A downloaded level goes through the same path as a pasted one: `parseLevel` checks and converts it, and `play` starts it. The mod remembers whether the running level came from the browser, which decides where the player returns to.

### Safety

The game's page has full access to Node, so a script that gets into it can do anything on the player's computer. Everything from the endpoint is therefore untrusted: names, makers and error messages are only ever set as text, never as HTML, and a level is only parsed as JSON.

### Search

The same rules as on the site. The text is split into words at whitespace. A level matches if every word is somewhere within its name or within its maker, ignoring capitals. Without words, every level matches.

## UI

Both screens are in English and use the look of the current dialog. They must be usable with only a mouse, and with only a keyboard, in a window of 1280 × 720 (the default of the games) and in fullscreen.

### Level browser

From top to bottom:

- The title **Custom levels**.
- A search box with the placeholder **Search by name or maker**. It has the focus when the browser opens.
- The list, which scrolls by itself while the rest stays in place. Each level is one button with its name and its maker.
- A line for messages.
- The buttons **Load your own...** and **Close**.

| State         | What it shows                                                                                         |
|---------------|-------------------------------------------------------------------------------------------------------|
| Loading       | **Loading levels...** in place of the list                                                            |
| Filled        | All levels that match                                                                                 |
| No levels yet | **There are no levels yet.**                                                                          |
| No matches    | **No levels found.**                                                                                  |
| Failed        | **Couldn't load the levels. Check your internet connection.** and a button **Try again**              |
| Level loading | The message **Loading Lava Maze...**. The list stays usable, and picking another level replaces this   |
| Level failed  | The message **Couldn't load Lava Maze.**, or, if the level can't be played, the reason from `parseLevel` |

**Load your own...** and **Close** work in every state. The search box can be used in every state, and applies once the list is there.

### Load your own

The current dialog, with its title, text area, **Open file...** and **Play** unchanged. **Cancel** becomes **Back**.

### Flows

- **Custom** opens the browser with an empty search, at the top of the list.
- Typing filters the list on every change, and scrolls it back to the top.
- Picking a level loads it, closes the browser and starts the level. Replaced by [spec 0002](0002-downloaded-levels.md) for a downloaded level, which opens its own screen.
- Finishing or quitting a level from the browser shows the main menu with the browser open, with the same search and scroll position.
- **Load your own...** replaces the browser with the dialog. **Back** or Escape returns to the browser as it was.
- **Close** or Escape closes the browser, and cancels a level that is still loading.
- The game doesn't react to keys, clicks or scrolling in either screen.

## Decisions

- **Custom opens the browser**, and pasting moves one click deeper. Most players want to play a level, and fewer make one. A second menu button would have to fit in both games' menus.
- **The player returns to the browser** after a level from it, because picking the next level is the likely next step. Pasted levels still return to the menu.
- **The mod filters the index itself**, as the endpoint is only static files.
- **GitHub Pages is the address for now.** It is likely to change, hence the single constant. Players update the mod by hand, so the old address has to stay online for as long as old versions are in use.
- **No offline copy.** A failed request gives a clear message, and levels from a file keep working without internet. Replaced by [spec 0002](0002-downloaded-levels.md), where downloaded levels work offline.
- **The mod checks levels again**, although the endpoint only has valid ones. The check also converts properties to the format of the running game, and protects against rules that differ between the repositories.
- **Everything stays in `custom-level-loader.js`**, so a normal install doesn't change. For development, `notch run dev` runs `install.sh --devtools`, which also changes the game's `main.js` so that Ctrl+Shift+I opens the DevTools. Elements has them turned off. `--uninstall` undoes it.
- **Retrying a level from the browser just restarts it.** Both games go straight from the level to the same level, and the browser comes back only after finishing or quitting.
- **The index keeps loading behind Load your own.** Only a level that is loading is cancelled there, so **Back** shows the list, or the failed state, that arrived in the meantime.
- **Messages don't outlive what they are about.** Cancelling a level clears its **Loading...** message, and the line for messages is empty when the browser opens or comes back after a level.
- **The search box gets the focus every time the browser appears**, so also after **Back**, after a level, and after **Try again**, whose button disappears. Enter in the search box does nothing.
- **An index without a single usable entry counts as empty**, and shows **There are no levels yet.**, whatever is in the search box.
- **A `url` that can't be resolved counts as a failed request**, and shows **Couldn't load** with the name of the level.
- **The games can reach GitHub Pages over HTTPS.** They run Electron 3 (Chromium 66), on Linux through Proton, which has its own handling of certificates. The endpoint allows requests from any origin. Checked on 2027-01-01 in both games on Linux, by loading the index and a level; not checked on Windows.

## Acceptance criteria

In the tests, with a stand-in for the game and the endpoint:

List:

- [x] Clicking **Custom** requests the index once, and shows **Loading levels...** until the answer arrives.
- [x] An index with two levels shows both, with name and maker, in the order of the index.
- [x] An empty `levels` shows **There are no levels yet.**
- [x] An entry with a missing or non-string `name`, `maker` or `url` is left out, and the others are shown. An unknown field changes nothing.
- [x] A network error, a 404, invalid JSON, JSON that is `null`, and JSON without a list in `levels` each show the failed state.
- [x] An answer that isn't complete after 15 seconds shows the failed state. One that is complete before that is shown.
- [x] **Try again** requests the index again, and shows the list if that succeeds.
- [x] A name and a maker with HTML in them show up as plain text, in the list and in messages, and add no elements to the page.

Search:

- [x] `lava`, `LAVA` and `sam lava` each find _Lava Maze_ by Sam. `lava alex` doesn't.
- [x] Spaces around the text make no difference, and only spaces show all levels.
- [x] A search without matches shows **No levels found.**, and clearing it shows all levels.
- [x] Text typed while the index is loading is applied when the list appears.

Playing:

- [x] Picking a level requests its `url`, resolved against the URL of the index, and starts it with properties in the format of the running game.
- [x] No level is requested before one is picked.
- [x] A level named `custom-level` loads from the endpoint, also after another custom level was played.
- [x] A level that gives a 404, a network error or no answer in 15 seconds shows **Couldn't load** with its name. The browser stays open, and another level can be picked.
- [x] A level that `parseLevel` rejects shows the reason, and doesn't start.
- [x] Picking a second level while the first is loading starts only the second, whichever answer arrives first.
- [x] Closing the browser, or opening **Load your own...**, while a level is loading means it doesn't start.

Returning:

- [x] After a level from the browser, the game goes to the main menu and the browser opens with the same search and list, without requesting the index again.
- [x] After a pasted level or one from a file, the main menu opens without the browser, also if a level from the browser was played before.
- [x] After returning and closing the browser, **Custom** opens it with an empty search and requests the index again.

Load your own:

- [x] **Load your own...** opens the dialog, also while the index is loading and after it failed. Pasting a level and opening a file work as before, including their error messages.
- [x] **Back** and Escape return to the browser with its search intact. Escape in the browser closes it.

By hand, in both Elements and Fairy Tales:

- [x] The browser loads the index from GitHub Pages, and a published level can be played from start to finish.
- [x] Finishing and quitting each lead back to the browser, with the same search and scroll position.
- [x] With the internet off, the failed state appears, and **Try again** works once it is back on.
- [x] At 1280 × 720 and in fullscreen, the browser fits the window and shows the published levels.
- [x] Everything can be reached and used with only the keyboard, and the game doesn't react to typing, clicking or scrolling in the browser.

By hand, in desktop Chromium with a stand-in index, as the endpoint has too few levels for this:

- [x] At 1280 × 720 and 1920 × 1080, a list of 200 levels scrolls, and a name of 64 characters with a maker of 39 doesn't overflow.

Documentation:

- [x] The README explains how to play levels from the browser and how to load your own. `ARCHITECTURE.md` describes the new flow.
