# Glossary

## Copy

A published [level](#level) that is saved on the player's disk. The player sees it as a downloaded level, in the tab **Downloaded**.

- **In code:** `createStore` and `createCatalog` in [`custom-level-loader.js`](custom-level-loader.js)
- **Avoid:** cached level, installed level, loaded level (that is the one the game is about to play)
- **See also:** [Outdated](#outdated)

## Index

The list of all published levels that the levels site offers to the mod.

- **In code:** `INDEX_URL` and `parseIndex` in [`custom-level-loader.js`](custom-level-loader.js)

## Info file

A small file on the levels site that says which version of one [level](#level) is published, by its hash. The mod uses it to refresh one [copy](#copy).

## Level

A map that the games can play, as one JSON file. A **published** level is on the levels site, and is known by its [maker](#maker) and name. An **own** level is one that the player pastes or opens from a file.

- **In code:** `parseLevel` in [`custom-level-loader.js`](custom-level-loader.js)

## Level browser

The screen behind the **Custom** button, where players find, play and manage published levels.

- **In code:** `createBrowser` in [`custom-level-loader.js`](custom-level-loader.js)

## Level screen

The screen of one [copy](#copy), where the player plays, refreshes or removes it.

- **In code:** `createLevelScreen` in [`custom-level-loader.js`](custom-level-loader.js)

## Maker

The person who made a published level, known by their GitHub username.

- **Avoid:** author, creator

## Outdated

Said of a [copy](#copy) that differs from the published level. The player sees **Update available**, and **Refresh level** replaces the copy.
