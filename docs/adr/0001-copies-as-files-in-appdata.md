# 0001. Store copies as plain files in an own folder in AppData

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The mod is going to keep [copies](../../GLOSSARY.md#copy) of published levels on disk ([spec 0002](../specs/0002-downloaded-levels.md)). Once players have copies, moving them means migrating files on computers we can't reach, by a mod that players update by hand.

- The mod runs in the page of the game, which has access to Node through `window.nodeRequire`.
- Both games are Windows programs. On Linux they run through Proton, which gives each game its own `%APPDATA%`.
- The games keep their saves in `%APPDATA%\com.osloalbet.fb` and `%APPDATA%\com.osloalbet.fairies`. Steam Cloud syncs the latter, caches included, as its `remotecache.vdf` shows.
- Whether a copy is outdated follows from the SHA-256 of its exact bytes.

## Decision

We store each copy as the exact bytes from the site, in `%APPDATA%\fbwg-mod\levels\<maker>\<name>.json`. The files are the only record: there is no list or database next to them, and the hash is computed from the bytes.

## Alternatives

- **The game's folder in Steam**: separate per game, and easily lost or left behind when the game is moved or reinstalled.
- **The game's data folder**: separate per game, and Steam Cloud would probably sync the copies of Fairy Tales, which counts towards its storage.
- **IndexedDB or `localStorage`**: needs no Node, but is in that same data folder, mixed with the save of the game, and players can't see or back up the levels.
- **Files with a list of hashes and dates**: saves computing hashes, but the list and the files can get out of step, certainly with two games writing to them.

## Consequences

- Copies survive updates and reinstalls of both the game and the mod, and on Windows both games share them.
- Under Proton each game has its own copies, and deleting its Proton folder deletes them.
- Uninstalling the mod leaves the folder, so the README has to say where it is.
- Names from the site become paths, so they have to be checked strictly before use.
- Data that isn't in the level itself, such as a download date, has no place yet.
- The mod now depends on `window.nodeRequire`, which a game update could remove.
