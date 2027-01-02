// Checks the functions of the loader that its store, catalog and screens share, and the stand-ins that test those.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createFakeCatalog } from './helpers/fake-catalog.js';
import { INDEX_URL, startGame } from './helpers/fake-game.js';

const SHA256 = '0123456789abcdef'.repeat(4);
const LAVA = { name: 'Lava Maze', maker: 'Sam', url: 'levels/Sam/Lava%20Maze.json' };
const ICE = { name: 'Ice Cave', maker: 'Alex', url: 'levels/Alex/Ice%20Cave.json' };

const indexOf = (...levels) => JSON.stringify({ levels });

/** Objects from the page have other prototypes than those of the tests, which a strict comparison rejects. */
const fromPage = (value) => structuredClone(value);

/** Sends a request, and collects how it ends. */
function send(game) {
    const ends = [];
    const cancel = game.internals.request(
        INDEX_URL,
        (bytes) => ends.push({ bytes: [...bytes], isUint8Array: bytes instanceof game.window.Uint8Array }),
        (status) => ends.push({ status }),
    );

    return { ends, cancel, sent: game.requests.at(-1) };
}

// Requests

test('a request gives the exact bytes of the answer', () => {
    const bytes = [0xef, 0xbb, 0xbf, 0x0d, 0x0a, 0x00, 0xff, 0xc3, 0xa9];
    const { ends, sent } = send(startGame());

    sent.respond(200, Uint8Array.from(bytes));

    assert.deepEqual(ends, [{ bytes, isUint8Array: true }]);
});

test('a request gives the UTF-8 bytes of an answer in text, and none for an empty one', () => {
    const text = send(startGame());
    text.sent.respond(200, '\uFEFFé\r\n');
    assert.deepEqual(text.ends, [{ bytes: [0xef, 0xbb, 0xbf, 0xc3, 0xa9, 0x0d, 0x0a], isUint8Array: true }]);

    const empty = send(startGame());
    empty.sent.respond(200, '');
    assert.deepEqual(empty.ends, [{ bytes: [], isUint8Array: true }]);
});

test('a request that fails gives the status, which is 0 without an answer', () => {
    const failures = {
        199: (game, sent) => sent.respond(199, 'text'),
        300: (game, sent) => sent.respond(300, 'text'),
        404: (game, sent) => sent.respond(404, 'text'),
        500: (game, sent) => sent.respond(500, 'text'),
        0: (game, sent) => sent.fail(),
    };
    for (const [status, fail] of Object.entries(failures)) {
        const game = startGame();
        const { ends, sent } = send(game);
        fail(game, sent);
        assert.deepEqual(ends, [{ status: Number(status) }]);
    }

    const game = startGame();
    const { ends } = send(game);
    game.wait(14.9);
    assert.deepEqual(ends, []);
    game.wait(0.1);
    assert.deepEqual(ends, [{ status: 0 }]);
});

test('a cancelled request never ends', () => {
    const game = startGame();
    const { ends, cancel, sent } = send(game);

    cancel();
    sent.respond(200, 'text');
    sent.fail();
    game.wait(20);

    assert.deepEqual(ends, []);
});

test('decodes UTF-8 without the byte order mark, and keeps line endings', () => {
    const { decode } = startGame().internals;
    const encode = (text) => new TextEncoder().encode(text);

    assert.equal(decode(encode('\uFEFF{"é": "火"}\r\n')), '{"é": "火"}\r\n');
    assert.equal(decode(encode('plain')), 'plain');
    assert.equal(decode(encode('')), '');
});

// Index

test('the index gives the hash and the info file of a level', () => {
    const { parseIndex } = startGame().internals;
    const level = { ...LAVA, sha256: SHA256, infoUrl: 'info/Sam/Lava%20Maze.json' };

    assert.deepEqual(fromPage(parseIndex(indexOf(level, { ...level, rating: 5 }))), [level, level]);
});

test('a level without a usable hash or info file stays in the index', () => {
    const { parseIndex } = startGame().internals;
    const hashes = [undefined, null, 7, '', SHA256.slice(1), `${SHA256}0`, SHA256.toUpperCase(), `${SHA256}\n`];
    for (const sha256 of hashes) {
        const [level] = parseIndex(indexOf({ ...LAVA, sha256, infoUrl: 'info.json' }));
        assert.equal(level.name, 'Lava Maze');
        assert.equal(level.sha256, undefined, String(sha256));
        assert.equal(level.infoUrl, 'info.json');
    }

    for (const infoUrl of [undefined, null, 7, {}]) {
        const [level] = parseIndex(indexOf({ ...LAVA, sha256: SHA256, infoUrl }));
        assert.equal(level.url, LAVA.url);
        assert.equal(level.sha256, SHA256);
        assert.equal(level.infoUrl, undefined, String(infoUrl));
    }
});

// Names

test('allows names of 1 to 64 characters, and makers of 1 to 39', () => {
    const { isAllowedName } = startGame().internals;
    const cases = [
        [{ name: 'a' }, true],
        [{ name: 'a'.repeat(64) }, true],
        [{ name: 'a'.repeat(65) }, false],
        [{ maker: 'a' }, true],
        [{ maker: 'a'.repeat(39) }, true],
        [{ maker: 'a'.repeat(40) }, false],
    ];
    for (const [part, expected] of cases) {
        assert.equal(isAllowedName({ ...LAVA, ...part }), expected, JSON.stringify(part));
    }
});

test('allows only the characters of a level name, and a letter or digit at both ends', () => {
    const { isAllowedName } = startGame().internals;

    for (const name of ['Lava Maze', 'a-b_c 1', '7', 'Z9', 'CONSOLE', 'CON 1', 'COM10']) {
        assert.equal(isAllowedName({ ...LAVA, name }), true, name);
    }
    for (const name of [' a', 'a ', '-a', 'a-', '_a', 'a_', 'a.b', 'é', 'a\n', 'a\tb', '-', ' ']) {
        assert.equal(isAllowedName({ ...LAVA, name }), false, JSON.stringify(name));
    }
});

test('allows only letters, digits, - and _ in a maker', () => {
    const { isAllowedName } = startGame().internals;

    for (const maker of ['Sam', 'sam-1', '-', '_', '-a_', 'console']) {
        assert.equal(isAllowedName({ ...LAVA, maker }), true, maker);
    }
    for (const maker of ['a b', ' a', 'a.b', 'é', 'a\n']) {
        assert.equal(isAllowedName({ ...LAVA, maker }), false, JSON.stringify(maker));
    }
});

test('allows no paths and no names that Windows reserves, as name and as maker', () => {
    const { isAllowedName } = startGame().internals;
    const paths = ['../x', '..', 'a/b', 'a\\b', 'C:x', '.', '', 'x.'];
    const reserved = ['CON', 'con', 'Con', 'PRN', 'AUX', 'nul', 'COM1', 'com9', 'LPT1', 'lpt9'];

    for (const text of [...paths, ...reserved]) {
        assert.equal(isAllowedName({ ...LAVA, name: text }), false, `name ${text}`);
        assert.equal(isAllowedName({ ...LAVA, maker: text }), false, `maker ${text}`);
    }
});

test('levels have the same key if maker and name are equal, ignoring capitals', () => {
    const { levelKey } = startGame().internals;
    const key = levelKey(LAVA);

    assert.equal(typeof key, 'string');
    assert.equal(levelKey({ name: 'lava maze', maker: 'SAM', hash: null }), key);
    assert.notEqual(levelKey({ ...LAVA, name: 'Lava' }), key);
    assert.notEqual(levelKey({ ...LAVA, maker: 'Alex' }), key);
    assert.notEqual(levelKey({ name: 'Sam', maker: 'Lava Maze' }), key);
    assert.notEqual(levelKey({ maker: 'a/b', name: 'c' }), levelKey({ maker: 'a', name: 'b/c' }));
});

// Catalog

/** Creates a catalog, and records its state at each change. */
function createCatalog() {
    const game = startGame();
    const catalog = game.internals.createCatalog(game.internals.createStore());
    const changes = [];
    catalog.subscribe((result) => {
        const levels = catalog.levels();
        changes.push({ names: levels && Array.from(levels, ({ name }) => name), failed: catalog.hasFailed(), result });
    });

    return { game, catalog, changes };
}

test('the catalog has no levels until the index arrives, and tells about both changes', () => {
    const { game, catalog, changes } = createCatalog();
    assert.equal(catalog.levels(), null);
    assert.equal(catalog.hasFailed(), false);
    assert.equal(game.requests.length, 0);

    catalog.loadIndex();
    assert.equal(game.requests[0].url, INDEX_URL);
    game.requests[0].respond(200, indexOf(LAVA, ICE));

    assert.deepEqual(changes, [
        { names: null, failed: false, result: undefined },
        { names: ['Lava Maze', 'Ice Cave'], failed: false, result: undefined },
    ]);
});

test('the catalog says when the index failed, until it is loaded again', () => {
    const failures = [(request) => request.fail(), (request) => request.respond(200, '{}')];
    for (const fail of failures) {
        const { game, catalog } = createCatalog();
        catalog.loadIndex();
        fail(game.requests[0]);
        assert.equal(catalog.levels(), null);
        assert.equal(catalog.hasFailed(), true);

        catalog.loadIndex();
        assert.equal(catalog.hasFailed(), false);
    }
});

test('loading the index again cancels the request that is running', () => {
    const { game, catalog } = createCatalog();
    catalog.loadIndex();
    catalog.loadIndex();

    game.requests[0].respond(200, indexOf(LAVA));
    assert.equal(catalog.levels(), null);

    game.requests[1].respond(200, indexOf(ICE));
    assert.deepEqual(
        Array.from(catalog.levels(), ({ name }) => name),
        ['Ice Cave'],
    );
});

test('closing the browser does not cancel the index', () => {
    const { game, catalog } = createCatalog();
    const browser = game.internals.createBrowser(catalog, () => {});
    browser.open(game.menu);

    game.click(game.browser, 'Close');
    game.requests[0].respond(200, indexOf(LAVA));

    assert.equal(catalog.levels().length, 1);
});

// Stand-ins

test('a game has its own empty folder, which Node in the page knows as APPDATA', () => {
    const [first, second] = [startGame(), startGame()];

    assert.notEqual(first.appData, second.appData);
    assert.deepEqual(readdirSync(first.appData), []);
    assert.equal(first.window.nodeRequire('process').env.APPDATA, first.appData);
    assert.equal(startGame({ appData: first.appData }).appData, first.appData);
});

test('Node in the page has the real modules, and can have some replaced or be missing', () => {
    const { window, appData } = startGame();
    const file = window.nodeRequire('path').join(appData, 'file');
    window.nodeRequire('fs').writeFileSync(file, window.Uint8Array.from([1, 2]));
    assert.deepEqual([...readFileSync(join(appData, 'file'))], [1, 2]);
    assert.equal(window.nodeRequire('crypto').createHash('sha256').update('').digest('hex').slice(0, 8), 'e3b0c442');
    assert.throws(() => window.nodeRequire('missing'), /missing/);

    const fs = { existsSync };
    const replaced = startGame({ nodeModules: { fs } }).window;
    assert.equal(replaced.nodeRequire('fs'), fs);
    assert.equal(typeof replaced.nodeRequire('path').join, 'function');

    assert.equal(startGame({ nodeModules: null }).window.nodeRequire, undefined);
});

test('a game gives its current menu, and the page has nothing of the loader', () => {
    const game = startGame();
    const { menu } = game;
    assert.equal(menu.customButton.label, 'Custom');

    game.playGameLevel();
    assert.notEqual(game.menu, menu);

    const added = Object.keys(game.window).filter((key) => /internals/i.test(key));
    assert.deepEqual(added, []);
});

test('the parts of the loader and the fake catalog have the members of the contract', () => {
    const { internals } = startGame();
    const store = internals.createStore();
    const catalog = internals.createCatalog(store);
    const functionsOf = (object) =>
        Object.keys(object)
            .filter((key) => typeof object[key] === 'function')
            .sort();

    assert.deepEqual(functionsOf(store), ['hash', 'list', 'read', 'remove', 'save']);
    assert.deepEqual(functionsOf(catalog), [
        'copies',
        'copyOf',
        'download',
        'hasFailed',
        'isDownloading',
        'levels',
        'loadIndex',
        'markOf',
        'read',
        'readCopies',
        'refresh',
        'refreshStep',
        'remove',
        'save',
        'subscribe',
    ]);
    assert.deepEqual(
        functionsOf(createFakeCatalog()).filter((key) => key !== 'notify'),
        functionsOf(catalog),
    );
    assert.deepEqual(functionsOf(internals.createLevelScreen(catalog)), ['open']);
    assert.deepEqual(functionsOf(internals.createBrowser(catalog, () => {})), ['open', 'reopen']);
});

test('the fake catalog answers from its state, which the test can change', () => {
    const bytes = Uint8Array.from([1]);
    const state = { copies: [{ name: 'Lava Maze', maker: 'Sam', hash: SHA256, mark: 'outdated', bytes }] };
    const catalog = createFakeCatalog(state);
    const lava = { ...LAVA, name: 'lava maze' };

    assert.equal(catalog.levels(), null);
    assert.equal(catalog.hasFailed(), false);
    assert.deepEqual(catalog.copies(), [{ name: 'Lava Maze', maker: 'Sam', hash: SHA256 }]);
    assert.deepEqual(catalog.copyOf(lava), { name: 'Lava Maze', maker: 'Sam', hash: SHA256 });
    assert.equal(catalog.markOf(lava), 'outdated');
    assert.equal(catalog.refreshStep(lava), null);
    assert.equal(catalog.read(lava), bytes);
    assert.equal(catalog.copyOf(ICE), null);
    assert.equal(catalog.markOf(ICE), null);
    assert.equal(catalog.isDownloading(ICE), false);
    assert.throws(() => catalog.read(ICE), Error);

    state.levels = [ICE];
    state.hasFailed = true;
    state.downloading = [ICE];
    state.copies[0].refreshStep = 'checking';
    assert.deepEqual(catalog.levels(), [ICE]);
    assert.equal(catalog.hasFailed(), true);
    assert.equal(catalog.isDownloading(ICE), true);
    assert.equal(catalog.refreshStep(lava), 'checking');

    state.copies = null;
    assert.equal(catalog.copies(), null);
    assert.equal(catalog.copyOf(lava), null);
});

test('the fake catalog records the actions, and passes on results', () => {
    const state = {};
    const catalog = createFakeCatalog(state);
    const results = [];
    catalog.subscribe((result) => results.push(result));

    catalog.loadIndex();
    catalog.readCopies();
    catalog.download(ICE);
    catalog.refresh(LAVA);
    assert.equal(catalog.save(ICE, 'bytes'), true);
    assert.equal(catalog.remove(LAVA), true);
    assert.deepEqual(catalog.actions, [
        { action: 'loadIndex' },
        { action: 'readCopies' },
        { action: 'download', level: ICE },
        { action: 'refresh', level: LAVA },
        { action: 'save', level: ICE, bytes: 'bytes' },
        { action: 'remove', level: LAVA },
    ]);

    state.canSave = false;
    state.canRemove = false;
    assert.equal(catalog.save(ICE, 'bytes'), false);
    assert.equal(catalog.remove(LAVA), false);

    const result = { action: 'refresh', level: LAVA, text: 'text', isError: false };
    catalog.notify(result);
    catalog.notify();
    assert.deepEqual(results, [result, undefined]);
});
