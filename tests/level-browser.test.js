// Finds, plays and returns to levels in the level browser, in a stand-in for the game and the endpoint.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLevel, INDEX_URL, startGame } from './helpers/fake-game.js';

const LAVA = { name: 'Lava Maze', maker: 'Sam', url: 'levels/Sam/Lava%20Maze.json' };
const ICE = { name: 'Ice Cave', maker: 'Alex', url: 'levels/Alex/Ice%20Cave.json' };
const LAVA_URL = 'https://fbwg-tools.github.io/levels/api/v1/levels/Sam/Lava%20Maze.json';
const FAILED = "Couldn't load the levels. Check your internet connection.";

const indexOf = (...levels) => JSON.stringify({ levels });

/** A level that can be told apart from others by its `marker`. */
const levelText = (marker) => JSON.stringify({ ...createLevel(), marker });

const isOpen = (screen) => screen?.hidden === false;

/** Starts a game and opens the browser in it, with the index still loading. */
function openLoading(options) {
    const game = startGame(options);
    game.clickCustom();

    return game;
}

/** Starts a game and opens the browser in it, with these levels in the list. */
function openFilled(levels = [LAVA, ICE], options = undefined) {
    const game = openLoading(options);
    game.requests[0].respond(200, indexOf(...levels));

    return game;
}

/** The visible buttons of the levels, without those to download them. */
const levelButtons = (game) =>
    [...game.browser.querySelectorAll('.level button:not(.download)')].filter((button) => !button.closest('[hidden]'));

/** The levels in the list, as `name by maker`. */
const shown = (game) =>
    levelButtons(game).map(
        (button) => `${button.querySelector('.name').textContent} by ${button.querySelector('.maker').textContent}`,
    );

/** The visible text in place of the list. */
const notice = (game) =>
    [...game.browser.querySelectorAll('.notice *')]
        .filter((element) => element.children.length === 0 && !element.closest('[hidden]') && element.textContent)
        .map((element) => element.textContent.trim())
        .join('|');

const message = (game) => game.browser.querySelector('.message').textContent;

const searchBox = (game) => game.browser.querySelector('input');

function pick(game, name) {
    const button = levelButtons(game).find((candidate) => candidate.querySelector('.name').textContent === name);
    button.focus();
    button.click();
}

/** Picks Lava Maze in a filled browser, and starts it. */
function playLava(game) {
    pick(game, 'Lava Maze');
    game.requests.at(-1).respond(200, levelText('lava'));
}

/** Picks Ice Cave in a filled browser, and starts it. Picking Lava Maze again would open its level screen. */
function playIce(game) {
    pick(game, 'Ice Cave');
    game.requests.at(-1).respond(200, levelText('ice'));
}

function playPasted(game, text = levelText('pasted')) {
    game.click(game.browser, 'Load your own...');
    game.dialog.querySelector('textarea').value = text;
    game.click(game.dialog, 'Play');
}

// List

test('the browser and the dialog have their titles, and the search box its placeholder', () => {
    const game = openFilled();
    assert.equal(game.browser.querySelector('h2').textContent, 'Custom levels');
    assert.equal(searchBox(game).placeholder, 'Search by name or maker');

    game.click(game.browser, 'Load your own...');
    assert.equal(game.dialog.querySelector('h2').textContent, 'Play a custom level');
});

test('Custom requests the index once, and shows that it is loading until the answer arrives', () => {
    const game = openLoading();
    assert.deepEqual(
        game.requests.map(({ url }) => url),
        [INDEX_URL],
    );
    assert.equal(notice(game), 'Loading levels...');
    assert.equal(game.window.document.activeElement, searchBox(game));

    game.requests[0].respond(200, indexOf(LAVA));
    assert.equal(notice(game), '');
    assert.equal(game.requests.length, 1);
});

test('shows the levels with name and maker, in the order of the index', () => {
    assert.deepEqual(shown(openFilled([LAVA, ICE])), ['Lava Maze by Sam', 'Ice Cave by Alex']);
});

test('says so when there are no levels yet, whatever is in the search box', () => {
    const game = openFilled([]);
    assert.equal(notice(game), 'There are no levels yet.');

    game.search('lava');
    assert.equal(notice(game), 'There are no levels yet.');

    assert.equal(notice(openFilled([{ name: 'No maker or url' }])), 'There are no levels yet.');
});

test('leaves out unusable entries, and ignores unknown fields', () => {
    const broken = ['name', 'maker', 'url'].flatMap((field) => [
        { ...ICE, [field]: undefined },
        { ...ICE, [field]: 7 },
    ]);

    const game = openFilled([null, 'text', ...broken, { ...LAVA, rating: 5 }]);

    assert.deepEqual(shown(game), ['Lava Maze by Sam']);
});

test('shows the failed state when the index cannot be used', () => {
    const answers = {
        'network error': (request) => request.fail(),
        404: (request) => request.respond(404, indexOf(LAVA)),
        'status 199': (request) => request.respond(199, indexOf(LAVA)),
        'status 300': (request) => request.respond(300, indexOf(LAVA)),
        'invalid JSON': (request) => request.respond(200, '<html>'),
        null: (request) => request.respond(200, 'null'),
        'no levels': (request) => request.respond(200, '{}'),
        'levels is not a list': (request) => request.respond(200, '{"levels":{"length":1}}'),
    };

    for (const [name, answer] of Object.entries(answers)) {
        const game = openLoading();
        answer(game.requests[0]);

        assert.equal(notice(game), `${FAILED}|Try again`, name);
        assert.deepEqual(shown(game), [], name);
    }
});

test('accepts any 2xx status', () => {
    const game = openLoading();
    game.requests[0].respond(299, indexOf(LAVA));

    assert.deepEqual(shown(game), ['Lava Maze by Sam']);
});

test('gives up on the index after 15 seconds', () => {
    const late = openLoading();
    late.wait(15);
    assert.equal(notice(late), `${FAILED}|Try again`);

    const inTime = openLoading();
    inTime.wait(14.9);
    inTime.requests[0].respond(200, indexOf(LAVA));
    inTime.wait(10);
    assert.deepEqual(shown(inTime), ['Lava Maze by Sam']);
});

test('Try again requests the index again, and shows the list', () => {
    const game = openLoading();
    game.requests[0].fail();

    game.click(game.browser, 'Try again');
    assert.equal(game.requests.length, 2);
    assert.equal(game.requests[1].url, INDEX_URL);
    assert.equal(notice(game), 'Loading levels...');
    assert.equal(game.window.document.activeElement, searchBox(game));

    game.requests[1].respond(200, indexOf(LAVA));
    assert.deepEqual(shown(game), ['Lava Maze by Sam']);
    assert.equal(notice(game), '');
});

test('shows HTML in names and makers as plain text', () => {
    const html = '<img src=x onerror=alert(1)>';
    const game = openFilled([{ name: html, maker: `<b>${html}</b>`, url: 'a.json' }]);
    assert.deepEqual(shown(game), [`${html} by <b>${html}</b>`]);

    pick(game, html);
    assert.equal(message(game), `Loading ${html}...`);
    game.requests[1].fail();
    assert.equal(message(game), `Couldn't load ${html}.`);

    pick(game, html);
    game.requests[2].respond(200, html);
    assert.match(message(game), /^Not valid JSON/);
    assert.equal(game.window.document.querySelector('img, b'), null);
});

// Search

test('finds levels with every word in the name or the maker, ignoring capitals', () => {
    const game = openFilled();

    for (const text of ['lava', 'LAVA', 'sam lava', '  lava\t ', 'az am']) {
        game.search(text);
        assert.deepEqual(shown(game), ['Lava Maze by Sam'], text);
    }

    game.search('lava alex');
    assert.deepEqual(shown(game), []);
});

test('a word does not match across the name and the maker', () => {
    const game = openFilled();
    game.search('mazesam');

    assert.deepEqual(shown(game), []);
});

test('only spaces show all levels', () => {
    const game = openFilled();
    game.search('   ');

    assert.equal(shown(game).length, 2);
});

test('says so when nothing matches, and clearing the search shows all levels', () => {
    const game = openFilled();
    game.search('water');
    assert.equal(notice(game), 'No levels found.');

    game.search('');
    assert.equal(notice(game), '');
    assert.equal(shown(game).length, 2);
});

test('applies a search typed while the index is loading', () => {
    const game = openLoading();
    game.search('ice');
    assert.equal(notice(game), 'Loading levels...');

    game.requests[0].respond(200, indexOf(LAVA, ICE));
    assert.deepEqual(shown(game), ['Ice Cave by Alex']);
});

test('searching after a failure keeps the notice, and applies after Try again', () => {
    const game = openLoading();
    game.requests[0].fail();

    game.search('ice');
    assert.equal(notice(game), `${FAILED}|Try again`);

    game.click(game.browser, 'Try again');
    game.requests[1].respond(200, indexOf(LAVA, ICE));
    assert.equal(searchBox(game).value, 'ice');
    assert.deepEqual(shown(game), ['Ice Cave by Alex']);
});

test('searching scrolls the list back to the top', () => {
    const game = openFilled();
    const list = game.browser.querySelector('.levels');
    list.scrollTop = 120;

    game.search('a');

    assert.equal(list.scrollTop, 0);
});

// Playing

test('picking a level loads it from its url and starts it, with properties for the running game', async () => {
    for (const [propertiesAsList, properties] of [
        [false, { id: 7 }],
        [true, [{ name: 'id', value: 7 }]],
    ]) {
        const game = openFilled([LAVA, ICE], { propertiesAsList });
        assert.equal(game.requests.length, 1, 'no level is requested before one is picked');

        pick(game, 'Lava Maze');
        assert.equal(game.requests.length, 2);
        assert.equal(game.requests[1].url, LAVA_URL);
        assert.equal(message(game), 'Loading Lava Maze...');
        assert.equal(shown(game).length, 2);

        game.requests[1].respond(200, levelText('lava'));
        assert.equal(game.state, 'level');
        assert.equal(isOpen(game.browser), false);
        assert.deepEqual((await game.loadedLevel()).layers[2].objects[0].properties, properties);
    }
});

test('loads a level named custom-level from the endpoint, also after another custom level', async () => {
    const url = 'levels/Sam/data/custom-level.json';
    const game = openFilled([LAVA, { name: 'custom-level', maker: 'Sam', url }]);
    playLava(game);
    game.leaveLevel();

    pick(game, 'custom-level');
    assert.equal(game.requests.at(-1).url, new URL(url, INDEX_URL).href);
    game.requests.at(-1).respond(200, levelText('second'));

    assert.equal((await game.loadedLevel()).marker, 'second');
});

test('a level that cannot be loaded says so, and another can be picked', () => {
    const answers = {
        404: (game) => game.requests.at(-1).respond(404, levelText('lava')),
        'network error': (game) => game.requests.at(-1).fail(),
        'no answer': (game) => game.wait(15),
    };

    for (const [name, answer] of Object.entries(answers)) {
        const game = openFilled();
        pick(game, 'Lava Maze');
        answer(game);
        assert.equal(message(game), "Couldn't load Lava Maze.", name);
        assert.equal(isOpen(game.browser), true, name);
        assert.equal(game.state, 'menu', name);

        pick(game, 'Ice Cave');
        game.requests.at(-1).respond(200, levelText('ice'));
        assert.equal(game.state, 'level', name);
    }
});

test('a url that cannot be resolved counts as a failed request, and cancels the previous level', () => {
    const game = openFilled([LAVA, { ...ICE, url: 'https://' }]);
    pick(game, 'Lava Maze');

    pick(game, 'Ice Cave');
    assert.equal(message(game), "Couldn't load Ice Cave.");

    game.requests[1].respond(200, levelText('lava'));
    assert.deepEqual(game.started, []);
    assert.equal(message(game), "Couldn't load Ice Cave.");
});

test('a level that cannot be played shows the reason, and does not start', () => {
    const level = createLevel();
    level.layers[1].objects.pop();
    const game = openFilled();
    pick(game, 'Lava Maze');

    game.requests[1].respond(200, JSON.stringify(level));

    assert.equal(message(game), 'The level has no Watergirl door');
    assert.equal(isOpen(game.browser), true);
    assert.deepEqual(game.started, []);
});

test('picking a second level starts only that one, whichever answer arrives first', async () => {
    for (const order of [
        ['lava', 'ice'],
        ['ice', 'lava'],
    ]) {
        const game = openFilled();
        pick(game, 'Lava Maze');
        pick(game, 'Ice Cave');
        assert.equal(message(game), 'Loading Ice Cave...');

        const requests = { lava: game.requests[1], ice: game.requests[2] };
        for (const name of order) {
            requests[name].respond(200, levelText(name));
        }

        assert.equal(game.started.length, 1);
        assert.equal((await game.loadedLevel()).marker, 'ice');
    }
});

test('leaving the browser while a level is loading means it does not start', () => {
    const exits = {
        Close: (game) => game.click(game.browser, 'Close'),
        Escape: (game) => game.press('Escape'),
        'Load your own...': (game) => game.click(game.browser, 'Load your own...'),
    };

    for (const [name, leave] of Object.entries(exits)) {
        const game = openFilled();
        pick(game, 'Lava Maze');
        leave(game);
        game.requests[1].respond(200, levelText('lava'));

        assert.deepEqual(game.started, [], name);
        assert.equal(game.state, 'menu', name);
        assert.equal(isOpen(game.browser), false, name);
    }
});

test('an index that arrives after closing does not disturb the next one', () => {
    const game = openLoading();
    game.click(game.browser, 'Close');
    game.clickCustom();

    game.requests[0].respond(200, indexOf(LAVA));
    assert.equal(notice(game), 'Loading levels...');

    game.requests[1].respond(200, indexOf(ICE));
    assert.deepEqual(shown(game), ['Ice Cave by Alex']);
});

// Returning

test('after a level from the browser, it opens on the main menu as it was', () => {
    const game = openFilled();
    game.search('lava');
    const list = game.browser.querySelector('.levels');
    list.scrollTop = 120;
    playLava(game);
    list.scrollTop = 0; // Chromium loses the position of hidden elements

    game.leaveLevel();

    assert.equal(game.state, 'menu');
    assert.equal(isOpen(game.browser), true);
    assert.equal(searchBox(game).value, 'lava');
    assert.deepEqual(shown(game), ['Lava Maze by Sam']);
    assert.equal(list.scrollTop, 120);
    assert.equal(message(game), '');
    assert.equal(game.window.document.activeElement, searchBox(game));
    assert.equal(game.requests.length, 2, 'only the first index and the level');

    game.search('');
    playIce(game);
    assert.equal(game.started.length, 2, 'another level can be played');
});

test('retrying a level from the browser restarts it, and leaving it still returns to the browser', async () => {
    const game = openFilled();
    playLava(game);

    game.retryLevel();
    assert.equal(game.state, 'level');
    assert.equal(isOpen(game.browser), false);
    assert.equal(game.started.length, 2);
    assert.equal(game.started[1].filename, game.started[0].filename);
    assert.equal((await game.loadedLevel()).marker, 'lava');

    game.leaveLevel();
    assert.equal(game.state, 'menu');
    assert.equal(isOpen(game.browser), true);
});

test('after a pasted level, the main menu opens without the browser', () => {
    const fresh = openFilled();
    playPasted(fresh);
    fresh.leaveLevel();
    assert.equal(fresh.state, 'menu');
    assert.equal(isOpen(fresh.browser), false);
    assert.equal(isOpen(fresh.dialog), false);

    const afterBrowser = openFilled();
    playLava(afterBrowser);
    afterBrowser.leaveLevel();
    playPasted(afterBrowser);
    afterBrowser.retryLevel();
    afterBrowser.leaveLevel();
    assert.equal(afterBrowser.state, 'menu');
    assert.equal(isOpen(afterBrowser.browser), false);
});

test('a rejected level does not change where the last one returns to', () => {
    const game = openFilled();
    playLava(game);
    game.leaveLevel();
    playPasted(game, '{}');
    assert.equal(game.started.length, 1);

    game.click(game.dialog, 'Back');
    playIce(game);
    assert.equal(game.started.length, 2);
    game.leaveLevel();

    assert.equal(isOpen(game.browser), true);
});

test('after returning and closing, Custom starts over', () => {
    const game = openFilled();
    game.search('lava');
    const list = game.browser.querySelector('.levels');
    list.scrollTop = 120;
    playLava(game);
    game.leaveLevel();
    game.click(game.browser, 'Close');

    game.clickCustom();

    assert.equal(searchBox(game).value, '');
    assert.equal(list.scrollTop, 0);
    assert.equal(notice(game), 'Loading levels...');
    assert.equal(game.requests.length, 3);
    assert.equal(game.requests[2].url, INDEX_URL);
});

test('after returning and closing, a level of the game does not bring the browser back', () => {
    const game = openFilled();
    playLava(game);
    game.leaveLevel();
    game.click(game.browser, 'Close');

    game.playGameLevel();

    assert.equal(game.state, 'menu');
    assert.equal(isOpen(game.browser), false);
});

// Load your own

test('Load your own... works while the index is loading and after it failed', () => {
    const loading = openLoading();
    playPasted(loading);
    assert.equal(loading.state, 'level');

    const failed = openLoading();
    failed.requests[0].fail();
    playPasted(failed);
    assert.equal(failed.state, 'level');
});

test('the index keeps loading behind the dialog', () => {
    const game = openLoading();
    game.click(game.browser, 'Load your own...');
    assert.equal(isOpen(game.browser), false);
    assert.equal(isOpen(game.dialog), true);

    game.requests[0].respond(200, indexOf(LAVA));
    assert.equal(isOpen(game.browser), false);

    game.click(game.dialog, 'Back');
    assert.deepEqual(shown(game), ['Lava Maze by Sam']);
});

test('Back and Escape return to the browser as it was, without a message', () => {
    const exits = {
        Back: (game) => game.click(game.dialog, 'Back'),
        Escape: (game) => game.press('Escape'),
    };

    for (const [name, leave] of Object.entries(exits)) {
        const game = openFilled();
        game.search('lava');
        const list = game.browser.querySelector('.levels');
        list.scrollTop = 120;
        pick(game, 'Lava Maze');
        game.click(game.browser, 'Load your own...');
        list.scrollTop = 0; // Chromium loses the position of hidden elements
        leave(game);

        assert.equal(isOpen(game.dialog), false, name);
        assert.equal(isOpen(game.browser), true, name);
        assert.equal(searchBox(game).value, 'lava', name);
        assert.deepEqual(shown(game), ['Lava Maze by Sam'], name);
        assert.equal(list.scrollTop, 120, name);
        assert.equal(message(game), '', name);
        assert.equal(game.window.document.activeElement, searchBox(game), name);
        assert.equal(game.requests.length, 2, name);
    }
});

test('Escape closes the browser', () => {
    const game = openFilled();
    game.press('Escape');

    assert.equal(isOpen(game.browser), false);
    assert.equal(game.state, 'menu');
});

// Keys and mouse

test('no key reaches the game from either screen, also with the focus on the page', () => {
    for (const unfocus of [false, true]) {
        const game = openFilled();
        const press = (key) => {
            if (unfocus) {
                game.window.document.activeElement.blur();
            }
            game.press(key);
        };

        press('a');
        game.click(game.browser, 'Load your own...');
        press('b');
        press('Escape');
        assert.equal(isOpen(game.browser), true);
        press('Escape');
        assert.equal(isOpen(game.browser), false);
        assert.deepEqual(game.gameKeys, []);

        game.press('c');
        assert.deepEqual(game.gameKeys, ['c', 'c'], 'the game gets its keys back');
    }
});

test('holding Escape leaves only one screen', () => {
    const game = openFilled();
    game.click(game.browser, 'Load your own...');
    const hold = (repeat) =>
        game.window.document.body.dispatchEvent(
            new game.window.KeyboardEvent('keydown', { key: 'Escape', repeat, bubbles: true }),
        );

    hold(false);
    hold(true);
    assert.equal(isOpen(game.browser), true);

    game.press('Escape');
    hold(true);
    assert.equal(isOpen(game.browser), false);
});

test('the game gets the release of a key that was held when the browser opened', () => {
    const game = openFilled();
    game.click(game.browser, 'Close');
    const fire = (type, repeat = false) =>
        game.window.document.body.dispatchEvent(
            new game.window.KeyboardEvent(type, { key: 'ArrowLeft', repeat, bubbles: true }),
        );

    fire('keydown');
    game.clickCustom();
    fire('keydown', true);
    assert.deepEqual(game.gameKeys, ['ArrowLeft']);

    fire('keyup');
    assert.deepEqual(game.gameKeys, ['ArrowLeft', 'ArrowLeft']);
});

// Chromium before 137 sends these when several keys are held
test('the game gets the release of a held key whose repeats are not marked as such', () => {
    const game = openFilled();
    playLava(game);
    const fire = (type) =>
        game.window.document.body.dispatchEvent(
            new game.window.KeyboardEvent(type, { key: 'ArrowLeft', repeat: false, bubbles: true }),
        );

    fire('keydown');
    game.leaveLevel();
    assert.equal(isOpen(game.browser), true);
    fire('keydown');
    assert.deepEqual(game.gameKeys, ['ArrowLeft']);

    fire('keyup');
    assert.deepEqual(game.gameKeys, ['ArrowLeft', 'ArrowLeft']);

    fire('keydown');
    fire('keyup');
    assert.deepEqual(game.gameKeys, ['ArrowLeft', 'ArrowLeft'], 'a new press belongs to the browser');
});

test('no click or scroll reaches the game from either screen', () => {
    const game = openFilled();
    const reached = [];
    const types = ['mousedown', 'mouseup', 'click', 'wheel'];
    for (const type of types) {
        game.window.addEventListener(type, () => reached.push(type));
    }
    const fireOn = (screen) =>
        types.forEach((type) => screen.dispatchEvent(new game.window.MouseEvent(type, { bubbles: true })));

    fireOn(game.browser);
    game.click(game.browser, 'Load your own...');
    fireOn(game.dialog);

    assert.deepEqual(reached, []);
});
