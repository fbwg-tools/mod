// Runs the loader in a browser-like page with a minimal stand-in for the game.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const LOADER = readFileSync(join(import.meta.dirname, '..', 'custom-level-loader.js'), 'utf8');

function createLevel() {
    return {
        layers: [
            { name: 'Ground', data: [0] },
            { name: 'Chars', objects: [1, 2, 3, 4].map((gid) => ({ gid })) },
            { name: 'Objects', objects: [{ properties: { id: 7 } }] },
        ],
        tilesets: [{ firstgid: 1, source: '../Chars.json' }],
    };
}

/** Opens the dialog in a fake game, plays `text`, and returns what the game and the player got. */
async function play(text, { propertiesAsList = false } = {}) {
    const { window } = new JSDOM('<body></body>', { runScripts: 'outside-only' });
    const result = { started: null, blob: null, error: null };

    class Menu {
        root = { addChild() {} };
        game = {
            state: { fade() {} },
            lang: { locale: (key) => key },
            cache: { getJSON: () => ({ tiles: propertiesAsList ? [] : {} }) },
            progress: { get: () => [{}] },
        };
        afterAddContent() {}
        layoutContent() {}
        skipToLevel(level) {
            result.started = level;
        }
    }
    class StoneButton {
        constructor(game, x, y, label, onClick) {
            this.click = onClick;
        }
    }

    window.requirejs = (names, callback) => callback(...(names[0] === 'init' ? [] : [Menu, StoneButton]));
    window.URL.createObjectURL = (blob) => {
        result.blob = blob;
        return 'blob:level';
    };
    window.eval(LOADER);

    const menu = new Menu();
    menu.afterAddContent();
    menu.customButton.click();
    window.document.querySelector('textarea').value = text;
    window.document.querySelector('button[type=submit]').click();

    result.error = window.document.querySelector('p').textContent;
    if (result.blob) {
        const reader = new window.FileReader();
        const loaded = new Promise((resolve) => (reader.onload = resolve));
        reader.readAsText(result.blob);
        await loaded;
        result.level = JSON.parse(reader.result);
    }

    return result;
}

test('starts a valid level, with properties in the format the game reads', async () => {
    const elements = await play(JSON.stringify(createLevel()));
    assert.equal(elements.error, '');
    assert.equal(elements.started.filename, 'custom-level.json');
    assert.deepEqual(elements.level.layers[2].objects[0].properties, { id: 7 });

    const fairyTales = await play(JSON.stringify(createLevel()), { propertiesAsList: true });
    assert.deepEqual(fairyTales.level.layers[2].objects[0].properties, [{ name: 'id', value: 7 }]);
});

test('explains why a level cannot be played instead of starting it', async () => {
    const level = createLevel();
    level.layers[1].objects.pop();

    const incomplete = await play(JSON.stringify(level));
    assert.equal(incomplete.error, 'The level has no Watergirl door');
    assert.equal(incomplete.started, null);

    assert.match((await play('{')).error, /^Not valid JSON/);
});
