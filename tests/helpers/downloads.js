// Reads and changes the copies on disk, and uses the level browser and level screen that show them.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createLevel, startGame } from './fake-game.js';

const createEntry = (name, maker) => {
    const file = `${maker}/${encodeURIComponent(name)}.json`;

    return { name, maker, url: `../../levels/${file}`, infoUrl: `levels/${file}` };
};

/** Entries of the index, without a hash. */
export const LAVA = createEntry('Lava Maze', 'Sam');
export const ICE = createEntry('Ice Cave', 'Alex');
export const TOWER = createEntry('Tower', 'Kim');

/** The bytes of a playable level, with a `marker` to tell it from others, and everything that decoding could lose. */
export const levelBytes = (marker) =>
    new TextEncoder().encode(`\uFEFF${JSON.stringify({ ...createLevel(), marker, note: 'é 火' })}\r\n`);

export const OLD = levelBytes('old');
export const NEW = levelBytes('new');

const hashOf = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** The entry of a level that is published with these bytes. */
export const publish = (level, bytes) => ({ ...level, sha256: hashOf(bytes) });

/** The text of an info file for these bytes. */
export const infoOf = (bytes) => JSON.stringify({ sha256: hashOf(bytes) });

export const indexOf = (...levels) => JSON.stringify({ levels });

const folderOf = ({ appData }) => path.join(appData, 'fbwg-mod', 'levels');

const fileOf = (game, { name, maker }) => path.join(folderOf(game), maker, `${name}.json`);

/** Writes the file of a copy, as the other game or the player could. */
export function writeCopy(game, level, bytes) {
    fs.mkdirSync(path.dirname(fileOf(game, level)), { recursive: true });
    fs.writeFileSync(fileOf(game, level), bytes);
}

/** Deletes the file of a copy, as the other game or the player could. */
export function deleteCopy(game, level) {
    fs.unlinkSync(fileOf(game, level));
}

/** Checks the exact bytes in the file of a copy. */
export function assertCopy(game, level, bytes, message) {
    assert.deepEqual(new Uint8Array(fs.readFileSync(fileOf(game, level))), bytes, message);
}

/** Everything in `APPDATA`, as `Sam/Lava Maze.json` for what is in the folder of the levels. Folders end with `/`. */
export function filesIn(game) {
    return fs
        .readdirSync(game.appData, { recursive: true, withFileTypes: true })
        .map((file) => {
            const relative = path.relative(folderOf(game), path.join(file.parentPath, file.name));

            return relative.split(path.sep).join('/') + (file.isDirectory() ? '/' : '');
        })
        .filter((file) => file !== '/' && file !== '../')
        .sort();
}

/** The real `fs`, in which these functions throw. */
export const failingFs = (...names) => ({
    ...fs,
    ...Object.fromEntries(
        names.map((name) => [
            name,
            () => {
                throw Object.assign(new Error(`${name} is not permitted`), { code: 'EPERM' });
            },
        ]),
    ),
});

/**
 * Starts a game with these copies, given as `[level, bytes]`, and opens the browser in it. The index has the
 * entries of `index`, or is still loading if that is `null`. Other options go to `startGame`.
 */
export function openBrowser({ copies = [], index = [LAVA, ICE], ...options } = {}) {
    const game = startGame(options);
    copies.forEach(([level, bytes]) => writeCopy(game, level, bytes));
    game.clickCustom();
    if (index) {
        game.requests[0].respond(200, indexOf(...index));
    }

    return game;
}

/** Answers the last request. */
export const respond = (game, status, body) => game.requests.at(-1).respond(status, body);

/** The addresses requested after the index, relative to the levels site. */
export const requested = (game) =>
    game.requests.slice(1).map(({ url }) => url.replace('https://fbwg-tools.github.io/levels/', ''));

export const isVisible = (element) => !element.closest('[hidden]');

export const focused = (game) => game.window.document.activeElement;

const messageIn = (screen) => screen.querySelector('.message').textContent;

const isErrorIn = (screen) => screen.querySelector('.message').classList.contains('error');

// The browser

export const list = (game) => game.browser.querySelector('.levels');

export const searchBox = (game) => game.browser.querySelector('input');

export const rows = (game) => [...game.browser.querySelectorAll('.levels .level')].filter(isVisible);

const rowOf = (game, { name }) => rows(game).find((row) => row.querySelector('.name').textContent === name);

export const levelButton = (game, level) => rowOf(game, level).querySelector('.pick');

export const downloadButton = (game, level) => rowOf(game, level).querySelector('.download');

/** The levels in the list, as `name by maker: mark`, and then the text of the button next to it. */
export const shown = (game) =>
    rows(game).map((row) => {
        const text = (selector) => row.querySelector(`.pick ${selector}`).textContent;
        const download = row.querySelector('.download');

        return `${text('.name')} by ${text('.maker')}: ${text('.mark')}${download ? `[${download.textContent}]` : ''}`;
    });

/** The visible text in place of the list. */
export const notice = (game) =>
    [...game.browser.querySelectorAll('.notice p, .notice button')]
        .filter((element) => isVisible(element) && element.textContent)
        .map((element) => element.textContent)
        .join('|');

export const message = (game) => messageIn(game.browser);

export const isError = (game) => isErrorIn(game.browser);

export const currentTabs = (game) =>
    [...game.browser.querySelectorAll('.tabs button[aria-pressed="true"]')].map((button) => button.textContent);

export const choose = (game, tab) => game.click(game.browser.querySelector('.tabs'), tab);

export function click(button) {
    button.focus();
    button.click();
}

export const pick = (game, level) => click(levelButton(game, level));

export const download = (game, level) => click(downloadButton(game, level));

// The level screen

export const levelScreen = (game) => game.window.document.getElementById('custom-level-copy');

export const levelTitle = (game) => levelScreen(game).querySelector('h2').textContent;

export const levelMessage = (game) => messageIn(levelScreen(game));

export const isLevelError = (game) => isErrorIn(levelScreen(game));

export const levelButtons = (game) =>
    [...levelScreen(game).querySelectorAll('button')].filter(isVisible).map((button) => button.textContent);

export const clickLevel = (game, text) => game.click(levelScreen(game), text);

/** Starts a game with these copies, and opens the level screen of the first one. */
export function openLevelScreen({ tab = 'All levels', ...options }) {
    const game = openBrowser(options);
    choose(game, tab);
    pick(game, options.copies[0][0]);

    return game;
}
