# 0002. Downloaded levels

- **Status:** Implemented
- **Date:** 2027-01-02

## Problem

The [level browser](0001-level-browser.md) fetches a level every time it is picked, and keeps it only in memory. Without internet, players can't play any published level, not even one they played yesterday. A level that its maker deletes is gone for everyone who liked it. And when a maker improves a level, nobody who played it before can tell.

## Behaviour

A level from the site that you play is saved on disk as a **copy**. The browser gets two tabs: **All levels**, the list from the site, and **Downloaded**, the copies. Clicking a level that has a copy opens its **level screen**, to play, refresh or remove it. The terms are in the [glossary](../../GLOSSARY.md).

**Playing again, offline.** Alex picks _Lava Maze_ in **All levels**. It is downloaded, saved and started. The next day Alex has no internet, clicks **Custom**, **Downloaded** and _Lava Maze_, and then **Play**. It starts from disk.

**Preparing for a trip.** Alex clicks **Download** on five levels, without playing them. All five are in **Downloaded**.

**An update.** Sam improves _Lava Maze_. In **Downloaded**, Alex's copy now says **Update available**. Alex clicks it. **Play** would still start the copy as it is, but Alex clicks **Refresh level**, and from then on plays the new version. No other copy changes.

**Checking one level.** Sam says that _Tower_ was fixed this morning. Alex opens _Tower_ in **Downloaded** and clicks **Refresh level**. Only the small info file of _Tower_ is requested, and as its hash differs from that of the copy, the new version is downloaded. Had it been the same, the screen would have said that the level is up to date.

**Cleaning up.** Alex opens _Tower_ and clicks **Remove**. The screen asks **Remove Tower?**, and **Remove** deletes the copy.

**A level that is gone.** Sam deletes _Lava Maze_ from the site. Alex's copy stays playable, and says **No longer online**, so Alex knows that removing it is permanent.

## Out of scope

- Saving levels from **Load your own...**. They play from memory, as before.
- Updating by itself, asking to update when a level starts, and refreshing all levels at once.
- Keeping older versions of a level, or going back to one.
- Following a renamed level. It is a new level in **All levels**, and the copy is **No longer online**.
- Sharing copies between the two games on Linux, where each game has its own Proton folder, or between computers.
- Opening the folder from the game, and support for files that players put in it themselves.
- A level screen for levels without a copy.
- Sorting, and showing the size or date of a copy.

## Contract

### Endpoint

The mod reads two more fields of an index entry, and the **info file** of a level, all from [spec 0003 of the levels repository](https://github.com/fbwg-tools/levels/blob/develop/docs/specs/0003-level-info.md):

| Field     | In                  | Type   | Meaning                                                                                  |
|-----------|---------------------|--------|------------------------------------------------------------------------------------------|
| `sha256`  | index and info file | string | The SHA-256 of the exact bytes of the level file, as 64 lowercase hexadecimal characters |
| `infoUrl` | index               | string | Where the info file is, relative to the URL of the index, already percent-encoded        |

- The index marks the outdated copies in the lists. The info file is requested only by **Refresh level**, for that one level.
- Both fields are optional in the index. Without a `sha256` of 64 lowercase hexadecimal characters, a copy is never marked as outdated in the lists. Without a string in `infoUrl`, **Refresh level** downloads the level itself and compares that.
- Info file addresses always come from `infoUrl`. The mod doesn't put them together.
- An info file without a usable `sha256` counts as a failed request. Unknown fields are ignored.

### Files

Why it is stored this way is in [ADR 0001](../adr/0001-copies-as-files-in-appdata.md).

| Path                                            | Holds                                            |
|-------------------------------------------------|--------------------------------------------------|
| `%APPDATA%\fbwg-mod\levels\<maker>\<name>.json` | one copy: the exact bytes that the endpoint gave |

- The files are the only record. There is no list next to them, and no stored hash: the hash of a copy is computed from its bytes.
- `<name>` is 1 to 64 characters: letters `A`–`Z` and `a`–`z`, digits, space, `-` and `_`, starting and ending with a letter or digit. `<maker>` is 1 to 39 letters, digits, `-` and `_`. Neither may be a name that Windows reserves, such as `CON` or `LPT1`, in any capitals.
- Names come from the site and are untrusted. They are checked against these rules before they become part of a path. A level whose name or maker breaks them can be played, but not saved.
- Files that don't fit the pattern are ignored and never changed.
- A copy is replaced as a whole. If writing fails halfway, or the game is closed, the old copy is still there, and no half file shows up as a copy.
- On Windows both games use the same folder, possibly at the same time. The folder is read again each time the browser opens or comes back, and each time a tab is chosen.

### Matching

A copy and an index entry are the same level if maker and name are equal, ignoring capitals, as Windows can't hold both. A level that has a copy is always written to the file of that copy.

| State of a copy      | When                                                                                       |
|----------------------|--------------------------------------------------------------------------------------------|
| **Up to date**       | its hash is the published one                                                              |
| **Outdated**         | its hash differs from the published one                                                    |
| **No longer online** | the index is loaded and has no entry for it, or its info file gave a 404                   |
| **Unknown**          | the index isn't loaded, or there is no usable `sha256`. Shown in the lists like up to date |

The published hash is the `sha256` in the index, until **Refresh level** gets an info file. What that says counts from then on, until the index is loaded again.

A copy that was changed or damaged on disk therefore counts as outdated, and **Refresh level** repairs it.

### Actions

| Action                         | Does                                                                   |
|--------------------------------|------------------------------------------------------------------------|
| Picking a level without a copy | requests it, checks it with `parseLevel`, saves it and starts it       |
| **Download**                   | requests the level, checks it and saves it                             |
| Picking a level with a copy    | opens its level screen, in both tabs                                   |
| **Play**                       | starts the copy from disk, also if outdated, without a request         |
| **Refresh level**              | checks this level for an update, and replaces the copy if there is one |
| **Remove**, confirmed          | deletes the copy, and the folder of the maker if that is now empty     |

**Refresh level** works in these steps:

1. It needs the index for the `infoUrl`. If that is still loading it waits for it, and if it failed it requests it again. If the index has no entry for the level, it is **No longer online**, and nothing more is requested.
2. It requests the info file. A 404 means **No longer online**.
3. If the hash is that of the copy, the copy is up to date, and the level isn't requested.
4. Otherwise it requests the level, checks it with `parseLevel` and replaces the copy.

- A level that `parseLevel` rejects isn't saved, and if it was an update, the copy stays as it was.
- If a picked level can't be saved, it starts anyway. The browser says so when it comes back after the level.
- Requests fail as in spec 0001. A failed download or refresh changes nothing on disk.
- Picking a level without a copy cancels an earlier pick that is still loading, as before. So does opening a level screen. Downloads and refreshes run next to each other, and go on when the player leaves the screen, closes the browser or starts a level. Removing a copy cancels its refresh.
- GitHub Pages lets clients cache each file for 10 minutes, so the info file and the level can be out of step. If a refresh finds another hash but then gets exactly the bytes of the copy, the copy stays outdated and a message says that the new version isn't there yet.
- Everything read from disk is as untrusted as an answer from the site: names are only set as text, and a copy is only parsed as JSON and checked again by `parseLevel` when it is played.

## UI

The rules of spec 0001 still apply: English, the same look, usable with only a mouse and with only a keyboard, at 1280 × 720 and in fullscreen.

### Level browser

From top to bottom: the title **Custom levels**, the tabs **All levels** and **Downloaded**, the search box, the list, the line for messages, and the buttons **Load your own...** and **Close**. The current tab is visibly different from the other.

Each level is a button with its name, its maker and its mark. In **All levels**, a level without a copy has a button **Download** next to it.

| Level                 | Mark in All levels              | Mark in Downloaded   |
|-----------------------|---------------------------------|----------------------|
| without a copy        |                                 | not listed           |
| up to date or unknown | **Downloaded**                  |                      |
| outdated              | **Update available**            | **Update available** |
| no longer online      | **Downloaded**, if still listed | **No longer online** |

While a download runs, its button says **Downloading...** and can't be clicked. The level itself stays usable.

**All levels** keeps the states of spec 0001. **Downloaded** doesn't wait for the index, and has these:

| State         | What it shows                                                                                                         |
|---------------|-----------------------------------------------------------------------------------------------------------------------|
| Filled        | The copies that match the search, by name and then by maker, ignoring capitals. Marks appear once the index is loaded |
| Empty         | **You haven't downloaded any levels yet.**, whatever is in the search box                                             |
| No matches    | **No levels found.**                                                                                                  |
| Can't be read | **Couldn't read the downloaded levels.** A folder that doesn't exist yet is empty, not an error                       |

### Level screen

It replaces the browser, like **Load your own...** does. From top to bottom: the name of the level as title, its maker, a line for messages, and the buttons **Back**, **Remove**, **Refresh level** and **Play**.

| State            | What it shows                                                                                                                                |
|------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| Opened           | The message line says **Update available** or **No longer online** if that is so, and is empty otherwise                                     |
| Refreshing       | **Checking for an update...**, and then **Updating...** while the level downloads. **Refresh level** can't be clicked, the other buttons can. If **Play** fails, its error shows until the next step or the result |
| Asking to remove | **Remove Lava Maze?** with only the buttons **Keep** and **Remove**                                                                          |

Results of an action, in the same line:

| When                               | Message                                                              |
|------------------------------------|----------------------------------------------------------------------|
| The copy is the published version  | **This level is up to date.**                                        |
| The copy was replaced              | **Updated to the newest version.**                                   |
| The new version isn't there yet    | **The new version isn't available yet. Try again in a few minutes.** |
| The level isn't published any more | **No longer online**                                                 |
| A request failed                   | **Couldn't refresh this level. Check your internet connection.**     |
| The new version can't be played    | the reason from `parseLevel`                                         |
| Writing failed                     | **Couldn't save the new version.**                                   |
| The copy can't be read or played   | **Couldn't load this level.**, or the reason from `parseLevel`       |
| Deleting failed                    | **Couldn't remove this level.** The screen stays open                |

### Messages in the browser

| When                                      | Message                          |
|-------------------------------------------|----------------------------------|
| The request of **Download** failed        | **Couldn't download Lava Maze.** |
| A downloaded level can't be played        | the reason from `parseLevel`     |
| Writing failed, or the name isn't allowed | **Couldn't save Lava Maze.**     |

A successful **Download** needs no message, as the mark changes to **Downloaded**. A result that arrives after the player left the screen it belongs to gives no message, but the marks do change.

### Flows

- **Custom** opens the browser on **All levels**, with an empty search.
- The tabs share the search text. Choosing a tab goes to the top of its list, keeps the search and puts the focus in the search box.
- A mark that changes, or an index that arrives while **Downloaded** is showing, doesn't move the list or take away the focus.
- The level screen opens with the focus on **Play**, so that Enter on a level and Enter again plays it.
- **Back** or Escape returns to the browser on the same tab, with the same search and scroll position.
- **Play** starts the level. Afterwards the browser comes back as it was, not the level screen.
- **Remove** moves the focus to **Keep**. **Keep** or Escape goes back to the level screen. After removing, the browser comes back.

## Decisions

- **Two tabs** instead of marks in one list or a separate screen. Managing copies stays out of the way of finding levels, and **Downloaded** works without the index.
- **Playing saves**, so that levels are available offline without thinking ahead. **Download** is there for those who do.
- **Playing and refreshing are separate.** Playing a copy never waits for the network, and a level never changes without the player asking. The cost is that a player can play an old version, which the mark makes visible.
- **A level with a copy opens a level screen**, in both tabs, so that everything to do with one copy has one place and the lists stay simple. The cost is one more click or Enter to play it again.
- **The index for the marks, the info file for one level.** The index is loaded for the list anyway. A player who refreshes one level shouldn't need the whole index again, which keeps growing.
- **One button checks and updates.** A player who clicks **Refresh level** wants the newest version, so it doesn't ask again.
- **Copies of levels that are gone are kept**, so a mistake on the site can't delete anything from players' disks. The cost is that a level taken down for a reason stays with those who have it.
- **Only removing asks for confirmation**, as it is the only action that can lose something for good.
- **Saving failures don't stop a level from starting.** Playing matters more, and worked without saving before.
- **Uninstalling the mod keeps the copies**, so that reinstalling after a game update loses nothing. The installers don't change. The README says where the folder is.
- **Files through Node**, which both games offer the page as `window.nodeRequire`. If a game update removes it, playing from **All levels** still works, and saving and **Downloaded** show their errors.
- **A result shows if its screen is showing when it arrives**, also if the player left and came back in the meantime. The level screen of a copy that is still refreshing opens with the progress of that refresh. A result that arrives while the screen asks to remove the level shows after **Keep**.
- **The error of a failed Play shows over the progress of a refresh**, until the next step or the result of that refresh replaces it. Otherwise **Play** would seem to do nothing.
- **Waiting buttons keep the focus.** **Downloading...** and **Refresh level** ignore clicks while they run, but stay focused, so keyboard players don't lose their place. When **Download** disappears, its level gets the focus. **Keep** and Escape put it back on **Remove**.
- **Choosing a tab leaves a running pick and the message alone**, as the player is still in the same screen. The line holds one message, and a new one replaces it.
- **Closing the browser doesn't cancel the index any more**, as a refresh may be waiting for it. Opening the browser still requests it again, and a waiting refresh continues with the newest one.
- **One broken file doesn't hide the others.** A copy that can't be read is listed without a mark for updates, and **Refresh level** replaces it. The folder of a maker that can't be read is skipped. Only when the folder with all levels can't be read does **Downloaded** show its error.
- **A copy that was deleted outside the game** while its level screen is open can't be played, counts as removed by **Remove**, and is downloaded again by **Refresh level**.
- **Removing a copy also cancels a download of that level**, for the same reason as its refresh: it shouldn't come back.
- **Assumption:** `%APPDATA%` can be written to in both games, on Windows and through Proton. To be checked by hand.
- **The levels repository publishes `sha256`, `infoUrl` and the info files**, as its spec 0003 says. Checked online on 2027-01-02: for both published levels, the hashes in the index and the info file are those of the level file.

This replaces four statements of spec 0001: that levels aren't kept on disk, that there is no offline copy, that picking a level always requests and starts it, and that a level is requested only when it is picked, with an answer that does nothing once the browser is closed or another level is picked. Downloads and refreshes request levels too, and go on after that.

## Acceptance criteria

In the tests, with a stand-in for the game and the endpoint, and a real temporary folder:

Saving and playing:

- [x] Picking a level without a copy starts it, and its file holds the exact bytes of the answer, also with a byte order mark, Windows line endings and characters outside ASCII.
- [x] After loading the mod again with the same folder, the level is in **Downloaded**, and **Play** starts it without any request for it, also when the index fails.
- [x] Picking a level with a copy opens its level screen in both tabs, without a request. **Play** starts the copy without a request, also if it is outdated.
- [x] A copy starts with properties in the format of the running game, in both games, and its file doesn't change.
- [x] **Download** saves a level without starting it, and its mark changes to **Downloaded**.
- [x] Three downloads started right after each other are all saved, whatever the order of the answers, also if the browser is closed in the meantime.
- [x] Picking a second level while the first is loading starts only the second.
- [x] A 404, a network error and no answer in 15 seconds each show **Couldn't download** with the name, save nothing, and allow another try.
- [x] A level that `parseLevel` rejects shows the reason and isn't saved, for a pick and for **Download**.
- [x] If the folder can't be written to, a picked level starts and **Couldn't save** shows when the browser comes back. **Download** shows it at once.
- [x] Without `nodeRequire`, a picked level starts, and **Downloaded** shows **Couldn't read the downloaded levels.**
- [x] Levels from **Load your own...** are never saved.

Names:

- [x] Names of 1 and 64 characters are saved, and one of 65 isn't. Makers of 1 and 39 characters are, and one of 40 isn't.
- [x] `../x`, `a/b`, `a\b`, `C:x`, `.`, an empty text, `x.` and `CON`, `con` and `LPT1`, each as name and as maker, write nothing anywhere. **Download** shows **Couldn't save**.
- [x] Two makers can each have a copy of a level with the same name.
- [x] Files that don't fit the pattern, such as an unfinished write, aren't shown and aren't changed.

Marks:

- [x] A copy with another hash than the index shows **Update available** in both tabs and on its level screen. One with the same hash doesn't.
- [x] An entry without `sha256`, with a number, with 63 characters or with capitals shows no update, and can be played and downloaded.
- [x] A copy `Lava Maze` and an entry `lava maze` of the same maker are one level, and refreshing leaves one file.

Refreshing:

- [x] **Refresh level** requests the `infoUrl` of that level, resolved against the URL of the index, and no other info file.
- [x] With the same hash it says **This level is up to date.**, and doesn't request the level. If the index said otherwise, the mark disappears.
- [x] With another hash it requests the level, replaces the file with the new bytes and says **Updated to the newest version.** The mark disappears, and no other copy changes.
- [x] If the level has the bytes of the copy after all, it says that the new version isn't available yet, and the mark stays.
- [x] A 404 for the info file says **No longer online**, and the copy still plays.
- [x] A network error, a 500, no answer in 15 seconds, invalid JSON, and JSON without a usable `sha256` each say **Couldn't refresh**. So does a level that fails to load after the info file. The file stays as it was.
- [x] A new version that `parseLevel` rejects shows the reason, and the file stays as it was. If writing fails, it says **Couldn't save the new version.**
- [x] An entry without `infoUrl` refreshes by downloading the level: the same bytes say that it is up to date, and other bytes replace the copy.
- [x] When the index is still loading, refreshing waits for it, and when it failed, refreshing requests it again. If that fails it says **Couldn't refresh**, and if it has no entry for the level it says **No longer online**.
- [x] A refresh that is running can't be started again, goes on after **Back**, and doesn't stop **Play** from starting the copy.
- [x] A copy that isn't valid JSON shows the reason on **Play**, can be removed, and is repaired by **Refresh level**.

Downloaded:

- [x] Copies are listed by name and then by maker, ignoring capitals, also while the index is loading and after it failed, then without marks.
- [x] Without copies it shows **You haven't downloaded any levels yet.** With copies but no match it shows **No levels found.**
- [x] Searching follows the same rules as in **All levels**, and the text stays when choosing the other tab.
- [x] A copy without an entry in the index shows **No longer online** and plays. It doesn't show that while the index is loading or after it failed.
- [x] A copy that was added or deleted on disk outside the game is right after choosing the tab again.

Removing:

- [x] **Remove** asks first and deletes nothing. **Keep** and Escape each go back to the level screen.
- [x] Confirming deletes the file, and the folder of the maker only if it is empty. The level can be downloaded again from **All levels**. The browser comes back without it in **Downloaded**.
- [x] Removing a copy while it is refreshing means it doesn't come back.
- [x] If deleting fails, **Couldn't remove this level.** shows, and the copy stays in the list.

Browser:

- [x] **Custom** opens on **All levels** with an empty search. After a level it comes back on the tab, search and scroll position it had, and a level that was just saved is marked.
- [x] **Back** and Escape on the level screen return to the same tab, search and scroll position. The level screen opens with the focus on **Play**.
- [x] The focus and scroll position stay when a download finishes and when the index arrives.
- [x] Everything of spec 0001 that this spec doesn't replace still passes.

By hand, in both Elements and Fairy Tales:

- [x] A level played online can be played after restarting the game with the internet off.
- [x] Downloading, refreshing and removing work with only the mouse and with only the keyboard, and the game doesn't react.
- [x] Copies survive uninstalling and reinstalling the mod.

By hand, in desktop Chromium with a stand-in index:

- [x] At 1280 × 720 and 1920 × 1080, both tabs with 200 levels scroll, and a name of 64 characters with a maker of 39 doesn't overflow or push out the **Download** button or a mark. The level screen fits such a name too.

Online, with the levels site:

- [x] A copy of a published level is up to date, and shows **Update available** after the level changes on the site. **Refresh level** gets the new version. Checked in Elements by changing the copy on disk instead of the level on the site, which gives the same difference in hash.

Documentation:

- [x] The README explains downloading, refreshing and removing, and says where the folder is on Windows and with Proton. `ARCHITECTURE.md` describes the new flow, and spec 0001 links here from what this replaces.
