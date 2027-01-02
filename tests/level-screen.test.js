// Plays, refreshes and removes one copy in the level screen, with a stand-in for the catalog.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFakeCatalog } from './helpers/fake-catalog.js';
import { createLevel, startGame } from './helpers/fake-game.js';

const LAVA = { name: 'Lava Maze', maker: 'Sam' };
const ICE = { name: 'Ice Cave', maker: 'Alex' };
const UP_TO_DATE = 'This level is up to date.';

/** The bytes of a level that can be told apart from others by its `marker`. */
const levelBytes = (marker) => new TextEncoder().encode(JSON.stringify({ ...createLevel(), marker }));

/** How a refresh of `level` ended. */
const refreshed = (level, text = UP_TO_DATE, isError = false) => ({ action: 'refresh', level, text, isError });

/** Creates the level screen for a catalog with Lava Maze, which gets the members of `copy`, and Ice Cave. */
function createScreen(copy = {}, options = undefined) {
    const game = startGame(options);
    const lava = { ...LAVA, bytes: levelBytes('lava'), ...copy };
    const state = { copies: [lava, { ...ICE, bytes: levelBytes('ice') }] };
    const catalog = createFakeCatalog(state);
    const levelScreen = game.internals.createLevelScreen(catalog);
    const screen = game.window.document.getElementById('custom-level-copy');
    let backs = 0;

    return {
        game,
        state,
        lava,
        catalog,
        screen,
        open(level = lava) {
            levelScreen.open(game.menu, level, () => {
                assert.equal(screen.hidden, true, 'the screen is hidden before going back');
                backs += 1;
            });
        },
        click: (text) => game.click(screen, text),
        backs: () => backs,
    };
}

/** Creates the level screen, and opens it for Lava Maze. */
function openLava(copy, options) {
    const opened = createScreen(copy, options);
    opened.open();

    return opened;
}

const title = ({ screen }) => screen.querySelector('h2').textContent;

const message = ({ screen }) => screen.querySelector('.message').textContent;

const isError = ({ screen }) => screen.querySelector('.message').classList.contains('error');

const buttons = ({ screen }) =>
    [...screen.querySelectorAll('button')]
        .filter((button) => !button.closest('[hidden]'))
        .map((button) => button.textContent);

const refreshButton = ({ screen }) =>
    [...screen.querySelectorAll('button')].find((button) => button.textContent === 'Refresh level');

const isRefreshDisabled = (opened) => refreshButton(opened).getAttribute('aria-disabled') === 'true';

/** The text of the focused button. */
const focused = ({ game }) => game.window.document.activeElement.textContent;

const actions = ({ catalog }) => catalog.actions.map(({ action, level }) => `${action} ${level.name}`);

// Opening

test('is hidden until it opens, and then shows the level, its buttons and the focus on Play', () => {
    const created = createScreen();
    assert.equal(created.screen.hidden, true);

    created.open();

    assert.equal(created.screen.hidden, false);
    assert.equal(title(created), 'Lava Maze');
    assert.equal(created.screen.querySelector('.maker').textContent, 'Sam');
    assert.equal(message(created), '');
    assert.deepEqual(buttons(created), ['Back', 'Remove', 'Refresh level', 'Play']);
    assert.equal(focused(created), 'Play');
    assert.equal(isRefreshDisabled(created), false);
    assert.deepEqual(actions(created), []);
});

test('shows the name and maker of the copy, also when it opens for an index entry with other capitals', () => {
    const created = createScreen();

    created.open({ name: 'lava maze', maker: 'SAM', url: 'lava.json' });

    assert.equal(title(created), 'Lava Maze');
    assert.equal(created.screen.querySelector('.maker').textContent, 'Sam');
});

test('opens for a copy that is no longer there', () => {
    const created = createScreen();
    created.state.copies = null;

    created.open(LAVA);

    assert.equal(title(created), 'Lava Maze');
});

test('says whether the copy is outdated or no longer online, and follows changes', () => {
    const opened = openLava({ mark: 'outdated' });
    assert.equal(message(opened), 'Update available');
    assert.equal(isError(opened), false);

    opened.lava.mark = 'gone';
    opened.catalog.notify();
    assert.equal(message(opened), 'No longer online');

    opened.lava.mark = null;
    opened.catalog.notify();
    assert.equal(message(opened), '');
});

test('shows HTML in names and makers as plain text', () => {
    const html = '<img src=x onerror=alert(1)>';
    const opened = openLava({ name: html, maker: `<b>${html}</b>` });
    assert.equal(title(opened), html);
    assert.equal(opened.screen.querySelector('.maker').textContent, `<b>${html}</b>`);

    opened.click('Remove');
    assert.equal(message(opened), `Remove ${html}?`);
    opened.click('Keep');
    opened.catalog.notify(refreshed(opened.lava, html, true));
    assert.equal(message(opened), html);

    assert.equal(opened.screen.querySelector('img, b'), null);
});

// Going back

test('Back and Escape each hide the screen and go back once', () => {
    const exits = {
        Back: (opened) => opened.click('Back'),
        Escape: (opened) => opened.game.press('Escape'),
    };
    for (const [name, leave] of Object.entries(exits)) {
        const opened = openLava();
        leave(opened);

        assert.equal(opened.screen.hidden, true, name);
        assert.equal(opened.backs(), 1, name);
        assert.deepEqual(actions(opened), [], name);
        assert.deepEqual(opened.game.gameKeys, [], name);
    }
});

// Playing

test('Play starts the copy from disk without a request, with properties for the running game', async () => {
    for (const [propertiesAsList, properties] of [
        [false, { id: 7 }],
        [true, [{ name: 'id', value: 7 }]],
    ]) {
        const bytes = Uint8Array.from([0xef, 0xbb, 0xbf, ...levelBytes('火')]);
        const opened = openLava({ mark: 'outdated', bytes }, { propertiesAsList });

        opened.click('Play');

        assert.equal(opened.game.state, 'level');
        assert.equal(opened.screen.hidden, true);
        assert.equal(opened.backs(), 0);
        assert.equal(opened.game.requests.length, 0);
        const level = await opened.game.loadedLevel();
        assert.equal(level.marker, '火');
        assert.deepEqual(level.layers[2].objects[0].properties, properties);
    }
});

test('after playing, the browser comes back and not the level screen', () => {
    const created = createScreen();
    created.game.clickCustom();
    created.game.click(created.game.browser, 'Close');
    created.open();

    created.click('Play');
    created.game.leaveLevel();

    assert.equal(created.game.browser.hidden, false);
    assert.equal(created.screen.hidden, true);
});

test('Play starts in the menu that the screen was last opened with', () => {
    const opened = openLava();
    opened.click('Back');
    opened.game.playGameLevel();
    opened.game.menu.skipToLevel = () => {
        opened.game.usedCurrentMenu = true;
    };

    opened.open();
    opened.click('Play');

    assert.equal(opened.game.usedCurrentMenu, true);
});

test('a copy that cannot be read or played shows why, and the screen stays open', () => {
    const copies = [
        [undefined, /^Couldn't load this level\.$/],
        [new TextEncoder().encode('{'), /^Not valid JSON/],
        [new TextEncoder().encode('{}'), /^This is not a level: layers or tilesets are missing$/],
    ];
    for (const [bytes, expected] of copies) {
        const opened = openLava({ bytes, mark: 'outdated' });
        opened.click('Play');

        assert.match(message(opened), expected);
        assert.equal(isError(opened), true);
        assert.equal(opened.screen.hidden, false);
        assert.equal(focused(opened), 'Play');
        assert.deepEqual(opened.game.started, []);
    }
});

// Refreshing

test('Refresh level refreshes this level, and forgets the last result', () => {
    const opened = openLava({ bytes: undefined });
    opened.click('Play');

    opened.click('Refresh level');

    assert.deepEqual(actions(opened), ['refresh Lava Maze']);
    assert.equal(message(opened), '');
    assert.equal(isError(opened), false);
});

test('shows the steps of a refresh, and only Refresh level ignores clicks but keeps the focus', () => {
    const opened = openLava({ mark: 'outdated' });
    opened.click('Refresh level');

    for (const [step, text] of [
        ['checking', 'Checking for an update...'],
        ['updating', 'Updating...'],
    ]) {
        opened.lava.refreshStep = step;
        opened.catalog.notify();
        assert.equal(message(opened), text);
        assert.equal(isRefreshDisabled(opened), true);
        assert.deepEqual(buttons(opened), ['Back', 'Remove', 'Refresh level', 'Play']);

        opened.click('Refresh level');
        assert.deepEqual(actions(opened), ['refresh Lava Maze']);
        assert.equal(focused(opened), 'Refresh level');
    }

    opened.lava.refreshStep = null;
    opened.catalog.notify(refreshed(opened.lava));
    assert.equal(isRefreshDisabled(opened), false);
    assert.equal(focused(opened), 'Refresh level');
    opened.click('Refresh level');
    assert.equal(opened.catalog.actions.length, 2);
});

test('shows every result of a refresh in place of the mark, and errors as errors', () => {
    const results = [
        [UP_TO_DATE, false],
        ['Updated to the newest version.', false],
        ["The new version isn't available yet. Try again in a few minutes.", false],
        ['No longer online', false],
        ["Couldn't refresh this level. Check your internet connection.", true],
        ['The level has no Fireboy', true],
        ["Couldn't save the new version.", true],
    ];
    const opened = openLava({ mark: 'outdated' });
    for (const [text, error] of results) {
        opened.catalog.notify(refreshed({ name: 'lava maze', maker: 'SAM' }, text, error));
        assert.equal(message(opened), text);
        assert.equal(isError(opened), error, text);

        opened.catalog.notify();
        assert.equal(message(opened), text, 'another change keeps the result');
    }
});

test('a result that the catalog gives at once shows', () => {
    const opened = openLava();
    opened.catalog.refresh = (level) => opened.catalog.notify(refreshed(level, 'No longer online'));

    opened.click('Refresh level');

    assert.equal(message(opened), 'No longer online');
});

test('results of other levels and of downloads do not show', () => {
    const opened = openLava({ mark: 'outdated' });

    opened.catalog.notify(refreshed(ICE));
    opened.catalog.notify(refreshed({ ...LAVA, maker: 'Alex' }));
    opened.catalog.notify({ ...refreshed(LAVA), action: 'download' });

    assert.equal(message(opened), 'Update available');
});

test('a result that arrives while the screen is hidden does not show later', () => {
    const opened = openLava();
    opened.click('Back');
    opened.catalog.notify(refreshed(LAVA));
    assert.equal(opened.screen.hidden, true);

    opened.open();

    assert.equal(message(opened), '');
});

test('opening again forgets the last result, but shows a refresh that is still running', () => {
    const opened = openLava();
    opened.catalog.notify(refreshed(LAVA));
    opened.click('Back');
    opened.open();
    assert.equal(message(opened), '');
    opened.click('Back');

    opened.lava.refreshStep = 'updating';
    opened.open();
    assert.equal(message(opened), 'Updating...');
    assert.equal(isRefreshDisabled(opened), true);
    assert.equal(focused(opened), 'Play');

    opened.click('Back');
    opened.open(ICE);
    assert.equal(title(opened), 'Ice Cave');
    assert.equal(message(opened), '');
    assert.equal(isRefreshDisabled(opened), false);
});

test('Play starts the copy while it is refreshing', () => {
    const opened = openLava({ refreshStep: 'updating' });

    opened.click('Play');

    assert.equal(opened.game.state, 'level');
});

// Removing

test('Remove asks first, with the focus on Keep, and deletes nothing', () => {
    const opened = openLava({ mark: 'outdated' });

    opened.click('Remove');

    assert.equal(message(opened), 'Remove Lava Maze?');
    assert.equal(isError(opened), false);
    assert.deepEqual(buttons(opened), ['Keep', 'Remove']);
    assert.equal(focused(opened), 'Keep');
    assert.deepEqual(actions(opened), []);
});

test('Keep and Escape each go back to the level screen, with the focus on Remove', () => {
    const answers = {
        Keep: (opened) => opened.click('Keep'),
        Escape: (opened) => opened.game.press('Escape'),
    };
    for (const [name, keep] of Object.entries(answers)) {
        const opened = openLava({ mark: 'outdated' });
        opened.click('Remove');
        keep(opened);

        assert.equal(opened.screen.hidden, false, name);
        assert.equal(message(opened), 'Update available', name);
        assert.deepEqual(buttons(opened), ['Back', 'Remove', 'Refresh level', 'Play'], name);
        assert.equal(focused(opened), 'Remove', name);
        assert.equal(opened.backs(), 0, name);
        assert.deepEqual(actions(opened), [], name);

        opened.game.press('Escape');
        assert.equal(opened.backs(), 1, name);
    }
});

test('the question stays during a refresh, and its result shows after Keep', () => {
    const opened = openLava({ refreshStep: 'checking' });
    opened.click('Remove');
    assert.equal(message(opened), 'Remove Lava Maze?');

    opened.lava.refreshStep = null;
    opened.catalog.notify(refreshed(LAVA, "Couldn't save the new version.", true));
    assert.equal(message(opened), 'Remove Lava Maze?');
    assert.equal(isError(opened), false);
    assert.equal(focused(opened), 'Keep');

    opened.click('Keep');
    assert.equal(message(opened), "Couldn't save the new version.");
    assert.equal(isError(opened), true);
});

test('confirming removes this copy and goes back', () => {
    const opened = openLava();
    opened.click('Remove');

    opened.click('Remove');

    assert.deepEqual(actions(opened), ['remove Lava Maze']);
    assert.equal(opened.screen.hidden, true);
    assert.equal(opened.backs(), 1);

    opened.open(ICE);
    assert.deepEqual(buttons(opened), ['Back', 'Remove', 'Refresh level', 'Play'], 'the next one does not ask');
    assert.equal(message(opened), '');
});

test('says so when the copy cannot be removed, and stays open', () => {
    const opened = openLava();
    opened.state.canRemove = false;
    opened.click('Remove');

    opened.click('Remove');

    assert.equal(message(opened), "Couldn't remove this level.");
    assert.equal(isError(opened), true);
    assert.equal(opened.screen.hidden, false);
    assert.equal(opened.backs(), 0);
    assert.deepEqual(buttons(opened), ['Back', 'Remove', 'Refresh level', 'Play']);
    assert.equal(focused(opened), 'Remove');
});
