// Plays, refreshes and removes one copy in the level screen, on its own with a real catalog and store.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    clickLevel,
    deleteCopy,
    focused,
    ICE,
    indexOf,
    infoOf,
    isLevelError,
    LAVA,
    levelButtons,
    levelMessage,
    levelScreen,
    levelTitle,
    NEW,
    OLD,
    publish,
    requested,
    respond,
    TOWER,
    writeCopy,
} from './helpers/downloads.js';
import { startGame } from './helpers/fake-game.js';

const UP_TO_DATE = 'This level is up to date.';
const MAIN_BUTTONS = ['Back', 'Remove', 'Refresh level', 'Play'];

/** Creates the level screen for a catalog with old copies of Lava Maze and Ice Cave, and this index. */
function createScreen({ bytes = OLD, index = [LAVA, ICE, TOWER] } = {}) {
    const game = startGame();
    writeCopy(game, LAVA, bytes);
    writeCopy(game, ICE, OLD);
    const catalog = game.internals.createCatalog(game.internals.createStore());
    const screen = game.internals.createLevelScreen(catalog);
    catalog.readCopies();
    catalog.loadIndex();
    respond(game, 200, indexOf(...index));
    let backs = 0;

    return {
        game,
        catalog,
        open(level = LAVA) {
            screen.open(game.menu, level, () => {
                backs += 1;
            });
        },
        backs: () => backs,
    };
}

/** Creates the level screen, and opens it for Lava Maze. */
function openLava(options) {
    const opened = createScreen(options);
    opened.open();

    return opened;
}

const makerText = (game) => levelScreen(game).querySelector('.maker').textContent;

const isRefreshDisabled = (game) => {
    const button = [...levelScreen(game).querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Refresh level',
    );

    return button.getAttribute('aria-disabled') === 'true';
};

// Opening

test('is hidden until it opens, and then shows the level, its buttons and the focus on Play', () => {
    const { game, open } = createScreen();
    assert.equal(levelScreen(game).hidden, true);

    open();

    assert.equal(levelScreen(game).hidden, false);
    assert.equal(levelTitle(game), 'Lava Maze');
    assert.equal(makerText(game), 'Sam');
    assert.equal(levelMessage(game), '');
    assert.deepEqual(levelButtons(game), MAIN_BUTTONS);
    assert.equal(focused(game).textContent, 'Play');
    assert.equal(isRefreshDisabled(game), false);
    assert.deepEqual(requested(game), []);
});

test('shows the name and maker of the copy, also when it opens for an index entry with other capitals', () => {
    const { game, open } = createScreen();

    open({ ...LAVA, name: 'lava maze', maker: 'SAM' });

    assert.equal(levelTitle(game), 'Lava Maze');
    assert.equal(makerText(game), 'Sam');
});

test('opens for a copy that is no longer there', () => {
    const { game, open } = createScreen();

    open(TOWER);

    assert.equal(levelTitle(game), 'Tower');
    assert.equal(levelMessage(game), '');
});

test('the mark follows changes while the screen is open', () => {
    const { game, catalog } = openLava({ index: [publish(LAVA, NEW)] });
    assert.equal(levelMessage(game), 'Update available');
    assert.equal(isLevelError(game), false);

    for (const [index, mark] of [
        [[ICE], 'No longer online'],
        [[publish(LAVA, OLD)], ''],
    ]) {
        catalog.loadIndex();
        respond(game, 200, indexOf(...index));
        assert.equal(levelMessage(game), mark);
    }
});

test('shows HTML in names, makers and reasons as plain text', () => {
    const html = '<img src=x onerror=alert(1)>';
    const { game, open } = createScreen({ bytes: new TextEncoder().encode(html) });
    open({ name: html, maker: `<b>${html}</b>` });
    assert.equal(levelTitle(game), html);
    assert.equal(makerText(game), `<b>${html}</b>`);
    clickLevel(game, 'Remove');
    assert.equal(levelMessage(game), `Remove ${html}?`);
    assert.equal(levelScreen(game).querySelector('img, b'), null);

    open(LAVA);
    clickLevel(game, 'Play');
    assert.match(levelMessage(game), /^Not valid JSON.*</);
    assert.equal(levelScreen(game).querySelector('img, b'), null);
});

// Playing

test('Play starts in the menu that the screen was last opened with', () => {
    const { game, open } = openLava();
    clickLevel(game, 'Back');
    game.playGameLevel();
    let usedCurrentMenu = false;
    game.menu.skipToLevel = () => {
        usedCurrentMenu = true;
    };

    open();
    clickLevel(game, 'Play');

    assert.equal(usedCurrentMenu, true);
});

test('a copy that cannot be read or played shows why, and the screen stays open', () => {
    const copies = [
        [OLD, (game) => deleteCopy(game, LAVA), /^Couldn't load this level\.$/],
        [new TextEncoder().encode('{'), () => {}, /^Not valid JSON/],
        [new TextEncoder().encode('{}'), () => {}, /^This is not a level: layers or tilesets are missing$/],
    ];
    for (const [bytes, damage, expected] of copies) {
        const { game } = openLava({ bytes, index: [publish(LAVA, NEW)] });
        damage(game);
        clickLevel(game, 'Play');

        assert.match(levelMessage(game), expected);
        assert.equal(isLevelError(game), true);
        assert.equal(levelScreen(game).hidden, false);
        assert.equal(focused(game).textContent, 'Play');
        assert.deepEqual(game.started, []);
    }
});

// Refreshing

test('Refresh level forgets the last result', () => {
    const { game } = openLava({ bytes: new TextEncoder().encode('{') });
    clickLevel(game, 'Play');
    assert.equal(isLevelError(game), true);

    clickLevel(game, 'Refresh level');

    assert.equal(levelMessage(game), 'Checking for an update...');
    assert.equal(isLevelError(game), false);
});

test('during a refresh only Refresh level ignores clicks, and it keeps the focus', () => {
    const { game } = openLava({ index: [publish(LAVA, NEW)] });
    clickLevel(game, 'Refresh level');

    for (const [text, count, body] of [
        ['Checking for an update...', 1, infoOf(NEW)],
        ['Updating...', 2, NEW],
    ]) {
        assert.equal(levelMessage(game), text);
        assert.equal(isRefreshDisabled(game), true);
        assert.deepEqual(levelButtons(game), MAIN_BUTTONS);

        clickLevel(game, 'Refresh level');
        assert.equal(requested(game).length, count);
        assert.equal(focused(game).textContent, 'Refresh level');
        respond(game, 200, body);
    }

    assert.equal(isRefreshDisabled(game), false);
    assert.equal(focused(game).textContent, 'Refresh level');
    clickLevel(game, 'Refresh level');
    assert.equal(requested(game).length, 3);
});

test('the error of Play shows during a refresh, until the next step or the result', () => {
    const { game, catalog } = openLava({ bytes: new TextEncoder().encode('{'), index: [publish(LAVA, NEW)] });
    const assertPlayFails = () => {
        clickLevel(game, 'Play');
        assert.match(levelMessage(game), /^Not valid JSON/);
        assert.equal(isLevelError(game), true);
        assert.equal(isRefreshDisabled(game), true);
    };
    clickLevel(game, 'Refresh level');

    assertPlayFails();
    catalog.readCopies();
    assert.match(levelMessage(game), /^Not valid JSON/, 'another change keeps the error');

    respond(game, 200, infoOf(NEW));
    assert.equal(levelMessage(game), 'Updating...');
    assert.equal(isLevelError(game), false);

    assertPlayFails();
    respond(game, 200, NEW);
    assert.equal(levelMessage(game), 'Updated to the newest version.');
    assert.equal(isLevelError(game), false);
});

test('a copy that cannot be read shows its error during a refresh, until the result', () => {
    const { game } = openLava();
    clickLevel(game, 'Refresh level');
    deleteCopy(game, LAVA);

    clickLevel(game, 'Play');
    assert.equal(levelMessage(game), "Couldn't load this level.");
    assert.equal(isLevelError(game), true);

    respond(game, 404, 'text');
    assert.equal(levelMessage(game), 'No longer online');
    assert.equal(isLevelError(game), false);
});

test('another change keeps the result of a refresh', () => {
    const { game, catalog } = openLava({ index: [publish(LAVA, NEW)] });
    clickLevel(game, 'Refresh level');
    respond(game, 404, 'text');
    assert.equal(isLevelError(game), false);
    clickLevel(game, 'Refresh level');
    respond(game, 500, 'text');
    const failed = "Couldn't refresh this level. Check your internet connection.";
    assert.equal(levelMessage(game), failed);

    catalog.readCopies();

    assert.equal(levelMessage(game), failed);
    assert.equal(isLevelError(game), true);
});

test('a result that the catalog gives at once shows', () => {
    const { game } = openLava({ index: [ICE] });

    clickLevel(game, 'Refresh level');

    assert.deepEqual(requested(game), []);
    assert.equal(levelMessage(game), 'No longer online');
    assert.equal(isRefreshDisabled(game), false);
});

test('results of other levels and of downloads do not show', () => {
    const sameName = { ...LAVA, maker: 'Alex' };
    const { game, catalog } = openLava({ index: [publish(LAVA, NEW), ICE, sameName] });
    const ends = [() => catalog.refresh(ICE), () => catalog.refresh(sameName), () => catalog.download(LAVA)];

    for (const start of ends) {
        start();
        respond(game, 500, 'text');
        assert.equal(levelMessage(game), 'Update available');
    }
});

test('opening again forgets the last result, but shows a refresh that is still running', () => {
    const { game, open } = openLava();
    clickLevel(game, 'Refresh level');
    respond(game, 200, infoOf(OLD));
    assert.equal(levelMessage(game), UP_TO_DATE);
    clickLevel(game, 'Back');
    open();
    assert.equal(levelMessage(game), '');

    clickLevel(game, 'Refresh level');
    clickLevel(game, 'Back');
    respond(game, 200, infoOf(NEW));
    open();
    assert.equal(levelMessage(game), 'Updating...');
    assert.equal(isRefreshDisabled(game), true);
    assert.equal(focused(game).textContent, 'Play');

    clickLevel(game, 'Back');
    open(ICE);
    assert.equal(levelTitle(game), 'Ice Cave');
    assert.equal(levelMessage(game), '');
    assert.equal(isRefreshDisabled(game), false);
});

// Removing

test('the question stays during a refresh, and its result shows after Keep', () => {
    const { game } = openLava({ index: [publish(LAVA, NEW)] });
    clickLevel(game, 'Refresh level');
    clickLevel(game, 'Remove');
    assert.equal(levelMessage(game), 'Remove Lava Maze?');

    respond(game, 500, 'text');
    assert.equal(levelMessage(game), 'Remove Lava Maze?');
    assert.equal(isLevelError(game), false);
    assert.equal(focused(game).textContent, 'Keep');

    clickLevel(game, 'Keep');
    assert.match(levelMessage(game), /^Couldn't refresh this level/);
    assert.equal(isLevelError(game), true);
});

test('after removing one copy, the screen goes back once and does not ask for the next one', () => {
    const { game, open, backs } = openLava();
    clickLevel(game, 'Remove');
    clickLevel(game, 'Remove');
    assert.equal(levelScreen(game).hidden, true);
    assert.equal(backs(), 1);

    open(ICE);

    assert.deepEqual(levelButtons(game), MAIN_BUTTONS);
    assert.equal(levelMessage(game), '');
});
