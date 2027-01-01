// Plays levels through the dialog for pasted JSON and files, in a stand-in for the game.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createLevel, INDEX_URL, startGame } from './helpers/fake-game.js';

/** Starts a game and opens the dialog in it. */
function openDialog(options) {
    const game = startGame(options);
    game.clickCustom();
    game.click(game.browser, 'Load your own...');

    return game;
}

function paste(game, text) {
    game.dialog.querySelector('textarea').value = text;
    game.click(game.dialog, 'Play');
}

/** Picks a file with this text in the file input. */
function pickFile(game, text) {
    const input = game.dialog.querySelector('input[type=file]');
    const file = new game.window.File([text], 'level.json');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new game.window.Event('change', { bubbles: true }));
}

/** Waits until `condition` holds, as files are read in the background. */
async function until(condition) {
    for (let tries = 0; tries < 200; tries += 1) {
        if (condition()) return;

        await delay(5);
    }
    assert.fail('Nothing happened in time');
}

const errorIn = (game) => game.dialog.querySelector('p').textContent;

test('starts a valid level, with properties in the format the game reads', async () => {
    const elements = openDialog();
    paste(elements, JSON.stringify(createLevel()));
    assert.equal(errorIn(elements), '');
    assert.equal(elements.dialog.hidden, true);
    assert.equal(elements.started[0].filename, 'custom-level.json');
    assert.deepEqual((await elements.loadedLevel()).layers[2].objects[0].properties, { id: 7 });

    const fairyTales = openDialog({ propertiesAsList: true });
    paste(fairyTales, JSON.stringify(createLevel()));
    assert.deepEqual((await fairyTales.loadedLevel()).layers[2].objects[0].properties, [{ name: 'id', value: 7 }]);
});

test('explains why a level cannot be played instead of starting it', () => {
    const level = createLevel();
    level.layers[1].objects.pop();
    const game = openDialog();

    paste(game, JSON.stringify(level));
    assert.equal(errorIn(game), 'The level has no Watergirl door');
    assert.equal(game.dialog.hidden, false);

    paste(game, '{');
    assert.match(errorIn(game), /^Not valid JSON/);
    assert.deepEqual(game.started, []);
});

test('plays a level from a file', async () => {
    const game = openDialog();

    pickFile(game, JSON.stringify(createLevel()));
    await until(() => game.started.length > 0);

    assert.equal(game.dialog.hidden, true);
    assert.deepEqual((await game.loadedLevel()).layers[2].objects[0].properties, { id: 7 });
});

test('explains why a file cannot be played', async () => {
    const game = openDialog();

    pickFile(game, '{}');
    await until(() => errorIn(game) !== '');

    assert.equal(errorIn(game), 'This is not a level: layers or tilesets are missing');
    assert.deepEqual(game.started, []);
});

test('explains that a file cannot be read', async () => {
    const game = openDialog();
    game.window.FileReader = class {
        readAsText() {
            setTimeout(() => this.onerror());
        }
    };

    pickFile(game, JSON.stringify(createLevel()));
    await until(() => errorIn(game) !== '');

    assert.equal(errorIn(game), 'Could not read the file');
    assert.deepEqual(game.started, []);
});

test('after a level from a file, the main menu opens without the browser', async () => {
    for (const playedBrowserLevel of [false, true]) {
        const game = startGame();
        game.clickCustom();
        game.requests[0].respond(200, JSON.stringify({ levels: [{ name: 'Lava Maze', maker: 'Sam', url: 'a.json' }] }));
        if (playedBrowserLevel) {
            game.browser.querySelector('.levels button').click();
            assert.equal(game.requests[1].url, new URL('a.json', INDEX_URL).href);
            game.requests[1].respond(200, JSON.stringify(createLevel()));
            game.leaveLevel();
            assert.equal(game.browser.hidden, false);
        }

        const startedBefore = game.started.length;
        game.click(game.browser, 'Load your own...');
        pickFile(game, JSON.stringify(createLevel()));
        await until(() => game.started.length > startedBefore);
        game.leaveLevel();

        assert.equal(game.state, 'menu');
        assert.equal(game.browser.hidden, true);
        assert.equal(game.dialog.hidden, true);
    }
});

test('does not play a file that is read after the dialog was left', async () => {
    const game = openDialog();

    pickFile(game, JSON.stringify(createLevel()));
    game.click(game.dialog, 'Back');
    await delay(50);

    assert.deepEqual(game.started, []);
    assert.equal(game.browser.hidden, false);
});
