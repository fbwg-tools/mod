// Checks what the catalog knows about levels, and how it downloads, refreshes and removes copies.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { createLevel, INDEX_URL, startGame } from './helpers/fake-game.js';

const API = 'https://fbwg-tools.github.io/levels/api/v1/';
const SHA256 = '0123456789abcdef'.repeat(4);

const UP_TO_DATE = 'This level is up to date.';
const UPDATED = 'Updated to the newest version.';
const NOT_YET = "The new version isn't available yet. Try again in a few minutes.";
const GONE = 'No longer online';
const REFRESH_FAILED = "Couldn't refresh this level. Check your internet connection.";
const SAVE_FAILED = "Couldn't save the new version.";

const encode = (text) => new TextEncoder().encode(text);
const hashOf = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const keyOf = ({ name, maker }) => `${maker}/${name}`.toLowerCase();

/** The bytes of a playable level, different for each version. */
const levelBytes = (version) => encode(`\uFEFF${JSON.stringify({ ...createLevel(), version })}\r\n`);

const OLD = levelBytes('old');
const NEW = levelBytes('new é');

const LAVA = {
    name: 'Lava Maze',
    maker: 'Sam',
    url: '../../levels/Sam/Lava%20Maze.json',
    sha256: hashOf(NEW),
    infoUrl: 'levels/Sam/Lava%20Maze.json',
};
const ICE = {
    name: 'Ice Cave',
    maker: 'Alex',
    url: '../../levels/Alex/Ice%20Cave.json',
    sha256: hashOf(NEW),
    infoUrl: 'levels/Alex/Ice%20Cave.json',
};
const LAVA_URL = 'https://fbwg-tools.github.io/levels/levels/Sam/Lava%20Maze.json';
const LAVA_INFO_URL = `${API}levels/Sam/Lava%20Maze.json`;

/** A store that keeps the copies in memory. Each action named in `broken` throws. */
function createMemoryStore(copies) {
    const files = new Map();
    const broken = new Set();
    const check = (action) => {
        if (broken.has(action)) throw new Error(`Cannot ${action}`);
    };
    const put = ({ name, maker }, bytes) => {
        const existing = files.get(keyOf({ name, maker }));
        files.set(keyOf({ name, maker }), { name, maker, ...existing, bytes: Uint8Array.from(bytes) });
    };
    copies.forEach(([level, bytes]) => put(level, bytes));

    return {
        broken,
        put,
        delete: (level) => files.delete(keyOf(level)),
        /** The bytes on the disk, or `undefined`. */
        bytesOf: (level) => files.get(keyOf(level))?.bytes,
        size: () => files.size,

        list() {
            check('list');

            return [...files.values()].map(({ name, maker, bytes }) => ({
                name,
                maker,
                hash: broken.has('read') ? null : hashOf(bytes),
            }));
        },
        read(level) {
            check('read');
            if (!files.has(keyOf(level))) throw new Error('There is no such file');

            return files.get(keyOf(level)).bytes;
        },
        save(level, bytes) {
            check('save');
            if (!/^[\w -]+$/.test(level.name)) throw new Error('This name is not allowed');

            put(level, bytes);
        },
        remove(level) {
            check('remove');
            files.delete(keyOf(level));
        },
        hash: hashOf,
    };
}

/** Creates a catalog with these copies, given as `[level, bytes]`, and with `index` loaded unless it is null. */
function setUp({ copies = [], index = [LAVA, ICE] } = {}) {
    const game = startGame();
    const store = createMemoryStore(copies);
    const catalog = game.internals.createCatalog(store);
    const results = [];
    catalog.readCopies();
    if (index) {
        catalog.loadIndex();
        game.requests[0].respond(200, JSON.stringify({ levels: index }));
    }
    catalog.subscribe((result) => {
        if (result) {
            results.push(structuredClone(result));
        }
    });
    const first = game.requests.length;

    return {
        game,
        store,
        catalog,
        results,
        /** The addresses requested after the set-up. */
        urls: () => game.requests.slice(first).map(({ url }) => url),
        /** Answers the last request. */
        respond: (status, body) => game.requests.at(-1).respond(status, body),
        respondInfo: (bytes) => game.requests.at(-1).respond(200, JSON.stringify({ sha256: hashOf(bytes) })),
        respondIndex: (...levels) => game.requests.at(-1).respond(200, JSON.stringify({ levels })),
        texts: () => results.map(({ text }) => text),
    };
}

const namesOf = (copies) => Array.from(copies, ({ name, maker }) => `${name} by ${maker}`);

/** Every way in which a request can fail, other than a 404. */
const FAILURES = {
    'network error': ({ game }) => game.requests.at(-1).fail(),
    'status 500': ({ respond }) => respond(500, 'text'),
    'no answer': ({ game }) => game.wait(15),
};

// Copies

test('lists the copies by name and then by maker, ignoring capitals', () => {
    const copies = [
        { name: 'b', maker: 'Sam' },
        { name: 'C', maker: 'Sam' },
        { name: 'B', maker: 'alex' },
        { name: 'a', maker: 'Zoe' },
        { name: 'B 1', maker: 'Abe' },
    ];
    const { catalog } = setUp({ copies: copies.map((copy) => [copy, OLD]), index: null });

    assert.deepEqual(namesOf(catalog.copies()), ['a by Zoe', 'B by alex', 'b by Sam', 'B 1 by Abe', 'C by Sam']);
});

test('finds the copy of a level, ignoring capitals', () => {
    const { catalog } = setUp({ copies: [[LAVA, OLD]] });

    const copy = catalog.copyOf({ ...LAVA, name: 'lava maze', maker: 'SAM' });

    assert.deepEqual(structuredClone(copy), { name: 'Lava Maze', maker: 'Sam', hash: hashOf(OLD) });
    assert.equal(catalog.copyOf(ICE), null);
    assert.equal(catalog.copyOf({ ...LAVA, maker: 'Alex' }), null);
});

test('a name that is not allowed never has a copy, and is never the entry of one', () => {
    const copy = { name: 'Lava K', maker: 'Sam' };
    const kelvin = { ...LAVA, name: 'Lava \u212A' }; // the Kelvin sign, which is a k in lower case
    const { catalog } = setUp({ copies: [[copy, OLD]], index: [kelvin] });

    assert.equal(catalog.copyOf(kelvin), null);
    assert.equal(catalog.markOf(copy), 'gone');
});

test('reading the copies again finds what changed outside the game', () => {
    const { catalog, store } = setUp({ copies: [[LAVA, OLD]] });
    store.delete(LAVA);
    store.put(ICE, OLD);

    catalog.readCopies();

    assert.deepEqual(namesOf(catalog.copies()), ['Ice Cave by Alex']);
    assert.equal(catalog.copyOf(LAVA), null);
});

test('there are no copies to list while the folder cannot be read', () => {
    const { catalog, store } = setUp({ copies: [[LAVA, OLD]] });

    store.broken.add('list');
    catalog.readCopies();
    assert.equal(catalog.copies(), null);
    assert.equal(catalog.copyOf(LAVA), null);
    assert.equal(catalog.markOf(LAVA), null);

    store.broken.delete('list');
    assert.equal(catalog.save(ICE, NEW), true);
    assert.equal(catalog.copies().length, 2);
});

test('reads the bytes of a copy, and throws if that fails', () => {
    const { catalog, store } = setUp({ copies: [[LAVA, OLD]] });
    assert.deepEqual(catalog.read(LAVA), OLD);

    store.broken.add('read');
    assert.throws(() => catalog.read(LAVA), /Cannot read/);
});

test('saves a copy, and says whether that worked', () => {
    const { catalog, store } = setUp();
    assert.equal(catalog.save(LAVA, NEW), true);
    assert.deepEqual(store.bytesOf(LAVA), NEW);
    assert.equal(catalog.copyOf(LAVA).hash, hashOf(NEW));

    store.broken.add('save');
    assert.equal(catalog.save(ICE, NEW), false);
    assert.equal(catalog.copyOf(ICE), null);
});

test('saving over a copy with other capitals keeps one copy with its own name', () => {
    const { catalog } = setUp({ copies: [[LAVA, OLD]] });

    catalog.save({ ...LAVA, name: 'lava maze' }, NEW);

    assert.deepEqual(structuredClone(catalog.copies()), [{ name: 'Lava Maze', maker: 'Sam', hash: hashOf(NEW) }]);
});

test('tells about copies that were read, saved and removed', () => {
    const { catalog } = setUp();
    const counts = [];
    catalog.subscribe(() => counts.push(catalog.copies().length));

    catalog.save(LAVA, NEW);
    catalog.remove(LAVA);
    catalog.readCopies();

    assert.deepEqual(counts, [1, 0, 0]);
});

// Marks

test('a copy is outdated if its hash differs from the index, ignoring capitals in the name', () => {
    const { catalog } = setUp({
        copies: [
            [LAVA, OLD],
            [ICE, NEW],
        ],
        index: [{ ...LAVA, name: 'lava maze' }, ICE],
    });

    assert.equal(catalog.markOf(LAVA), 'outdated');
    assert.equal(catalog.markOf(ICE), null);
});

test('an entry without a usable hash gives no mark', () => {
    for (const sha256 of [undefined, 7, SHA256.slice(1), SHA256.toUpperCase()]) {
        const { catalog } = setUp({ copies: [[LAVA, OLD]], index: [{ ...LAVA, sha256 }] });
        assert.equal(catalog.markOf(LAVA), null, String(sha256));
    }
});

test('a level without a copy has no mark', () => {
    assert.equal(setUp().catalog.markOf(LAVA), null);
});

test('a copy that cannot be read is never outdated, but can be gone', () => {
    const { catalog, store, respondIndex } = setUp({ copies: [[LAVA, OLD]] });
    store.broken.add('read');
    catalog.readCopies();
    assert.equal(catalog.copyOf(LAVA).hash, null);
    assert.equal(catalog.markOf(LAVA), null);

    catalog.loadIndex();
    respondIndex(ICE);
    assert.equal(catalog.markOf(LAVA), 'gone');
});

test('a copy without an entry is gone only once the index is loaded', () => {
    const { catalog, game, respondIndex } = setUp({ copies: [[LAVA, OLD]], index: null });
    assert.equal(catalog.markOf(LAVA), null);

    catalog.loadIndex();
    assert.equal(catalog.markOf(LAVA), null);
    game.requests.at(-1).fail();
    assert.equal(catalog.markOf(LAVA), null);

    catalog.loadIndex();
    respondIndex(ICE);
    assert.equal(catalog.markOf(LAVA), 'gone');
});

// Downloading

test('a download saves the exact bytes, without a result', () => {
    const { catalog, store, results, urls, respond } = setUp();

    catalog.download(LAVA);
    assert.equal(catalog.isDownloading({ ...LAVA, name: 'lava maze' }), true);
    assert.equal(catalog.isDownloading(ICE), false);
    respond(200, NEW);

    assert.deepEqual(urls(), [LAVA_URL]);
    assert.deepEqual(store.bytesOf(LAVA), NEW);
    assert.equal(catalog.isDownloading(LAVA), false);
    assert.equal(catalog.copyOf(LAVA).hash, hashOf(NEW));
    assert.deepEqual(results, []);
});

test('a download that is running cannot be started again', () => {
    const { catalog, urls } = setUp();

    catalog.download(LAVA);
    catalog.download({ ...LAVA, name: 'lava maze' });

    assert.equal(urls().length, 1);
});

test('downloads next to each other are all saved, whatever the order of the answers', () => {
    const third = { ...LAVA, name: 'Tower' };
    const { catalog, game, store } = setUp({ index: [LAVA, ICE, third] });
    const levels = [LAVA, ICE, third];
    levels.forEach((level) => catalog.download(level));
    const requests = game.requests.slice(-3);

    for (const i of [2, 0, 1]) {
        requests[i].respond(200, levelBytes(i));
    }

    levels.forEach((level, i) => assert.deepEqual(store.bytesOf(level), levelBytes(i)));
});

test('a download that fails says so, saves nothing and can be tried again', () => {
    const failures = { ...FAILURES, 'status 404': ({ respond }) => respond(404, 'text') };
    for (const [name, fail] of Object.entries(failures)) {
        const context = setUp();
        const { catalog, store, results, respond } = context;
        catalog.download(LAVA);
        fail(context);
        assert.deepEqual(
            results,
            [{ action: 'download', level: LAVA, text: "Couldn't download Lava Maze.", isError: true }],
            name,
        );
        assert.equal(store.size(), 0);
        assert.equal(catalog.isDownloading(LAVA), false);

        catalog.download(LAVA);
        respond(200, NEW);
        assert.deepEqual(store.bytesOf(LAVA), NEW);
    }
});

test('an address that cannot be resolved is a failed download', () => {
    const level = { ...LAVA, url: 'https://[' };
    const { catalog, texts, urls } = setUp({ index: [level] });

    catalog.download(level);

    assert.deepEqual(texts(), ["Couldn't download Lava Maze."]);
    assert.deepEqual(urls(), []);
    assert.equal(catalog.isDownloading(level), false);
});

test('a copy is downloaded from the address in the index', () => {
    const { catalog, urls, texts } = setUp();

    catalog.download({ name: 'Lava Maze', maker: 'Sam', hash: null });
    assert.deepEqual(urls(), [LAVA_URL]);

    catalog.download({ name: 'Tower', maker: 'Sam', hash: null });
    assert.deepEqual(urls(), [LAVA_URL]);
    assert.deepEqual(texts(), ["Couldn't download Tower."]);
});

test('a downloaded level that cannot be played gives the reason, and is not saved', () => {
    const { catalog, store, results, respond } = setUp();

    catalog.download(LAVA);
    respond(200, '{}');

    assert.equal(results.length, 1);
    assert.match(results[0].text, /This is not a level/);
    assert.equal(results[0].isError, true);
    assert.equal(store.size(), 0);
});

test('a download that cannot be saved says so', () => {
    const { catalog, store, results, respond } = setUp();

    store.broken.add('save');
    catalog.download(LAVA);
    respond(200, NEW);

    assert.deepEqual(results, [{ action: 'download', level: LAVA, text: "Couldn't save Lava Maze.", isError: true }]);
    assert.equal(catalog.copyOf(LAVA), null);
});

// Refreshing

test('refreshing requests only the info file if the copy is up to date, and removes the mark', () => {
    const { catalog, results, urls, respondInfo } = setUp({ copies: [[LAVA, OLD]] });
    assert.equal(catalog.markOf(LAVA), 'outdated');

    catalog.refresh(LAVA);
    assert.equal(catalog.refreshStep({ ...LAVA, name: 'lava maze' }), 'checking');
    respondInfo(OLD);

    assert.deepEqual(urls(), [LAVA_INFO_URL]);
    assert.deepEqual(results, [{ action: 'refresh', level: LAVA, text: UP_TO_DATE, isError: false }]);
    assert.equal(catalog.refreshStep(LAVA), null);
    assert.equal(catalog.markOf(LAVA), null);
});

test('refreshing replaces an outdated copy, and no other', () => {
    const { catalog, store, results, urls, respond, respondInfo } = setUp({
        copies: [
            [LAVA, OLD],
            [ICE, OLD],
        ],
    });

    catalog.refresh(LAVA);
    respondInfo(NEW);
    assert.equal(catalog.refreshStep(LAVA), 'updating');
    respond(200, NEW);

    assert.deepEqual(urls(), [LAVA_INFO_URL, LAVA_URL]);
    assert.deepEqual(results, [{ action: 'refresh', level: LAVA, text: UPDATED, isError: false }]);
    assert.deepEqual(store.bytesOf(LAVA), NEW);
    assert.equal(catalog.refreshStep(LAVA), null);
    assert.equal(catalog.markOf(LAVA), null);
    assert.deepEqual(store.bytesOf(ICE), OLD);
    assert.equal(catalog.markOf(ICE), 'outdated');
});

test('refreshing a copy with other capitals than the index leaves one copy', () => {
    const { catalog, respond, respondInfo } = setUp({
        copies: [[LAVA, OLD]],
        index: [{ ...LAVA, name: 'lava maze' }],
    });

    catalog.refresh(catalog.copyOf(LAVA));
    respondInfo(NEW);
    respond(200, NEW);

    assert.deepEqual(namesOf(catalog.copies()), ['Lava Maze by Sam']);
    assert.equal(catalog.markOf(LAVA), null);
});

test('the copy stays outdated if the new version is not there yet', () => {
    const { catalog, store, texts, respond, respondInfo } = setUp({
        copies: [[LAVA, OLD]],
        index: [{ ...LAVA, sha256: hashOf(OLD) }],
    });

    catalog.refresh(LAVA);
    respondInfo(NEW);
    respond(200, OLD);

    assert.deepEqual(texts(), [NOT_YET]);
    assert.deepEqual(store.bytesOf(LAVA), OLD);
    assert.equal(catalog.markOf(LAVA), 'outdated');
});

test('a level whose info file is missing is gone until the index is loaded again', () => {
    const { catalog, texts, urls, respond, respondIndex } = setUp({ copies: [[LAVA, OLD]] });

    catalog.refresh(LAVA);
    respond(404, 'text');
    assert.deepEqual(texts(), [GONE]);
    assert.equal(urls().length, 1);
    assert.equal(catalog.markOf(LAVA), 'gone');
    assert.deepEqual(catalog.read(LAVA), OLD);

    catalog.loadIndex();
    assert.equal(catalog.markOf(LAVA), null);
    respondIndex(LAVA);
    assert.equal(catalog.markOf(LAVA), 'outdated');
});

test('an index that arrives counts over an info file that arrived before it', () => {
    const { catalog, game, respondIndex } = setUp({ copies: [[LAVA, OLD]] });
    catalog.refresh(LAVA);
    const info = game.requests.at(-1);
    catalog.loadIndex();

    info.respond(404, 'text');
    assert.equal(catalog.markOf(LAVA), 'gone');

    respondIndex(LAVA);
    assert.equal(catalog.markOf(LAVA), 'outdated');
});

test('a refresh fails if the info file cannot be used', () => {
    const answer =
        (body) =>
        ({ respond }) =>
            respond(200, body);
    const failures = {
        ...FAILURES,
        'invalid JSON': answer('{'),
        null: answer('null'),
        'no hash': answer('{}'),
        'hash in capitals': answer(JSON.stringify({ sha256: SHA256.toUpperCase() })),
        'hash of 63 characters': answer(JSON.stringify({ sha256: SHA256.slice(1) })),
        'hash in a list': answer(JSON.stringify({ sha256: [SHA256] })),
    };
    for (const [name, fail] of Object.entries(failures)) {
        const context = setUp({ copies: [[LAVA, OLD]] });
        const { catalog, store, results, urls } = context;
        catalog.refresh(LAVA);
        fail(context);
        assert.deepEqual(results, [{ action: 'refresh', level: LAVA, text: REFRESH_FAILED, isError: true }], name);
        assert.equal(urls().length, 1);
        assert.equal(catalog.refreshStep(LAVA), null);
        assert.equal(catalog.markOf(LAVA), 'outdated');
        assert.deepEqual(store.bytesOf(LAVA), OLD);
    }
});

test('a refresh fails if the level does not load after the info file, also with a 404', () => {
    const failures = { ...FAILURES, 'status 404': ({ respond }) => respond(404, 'text') };
    for (const [name, fail] of Object.entries(failures)) {
        const context = setUp({ copies: [[LAVA, OLD]] });
        const { catalog, store, texts, respondInfo } = context;
        catalog.refresh(LAVA);
        respondInfo(NEW);
        fail(context);
        assert.deepEqual(texts(), [REFRESH_FAILED], name);
        assert.equal(catalog.refreshStep(LAVA), null);
        assert.equal(catalog.markOf(LAVA), 'outdated');
        assert.deepEqual(store.bytesOf(LAVA), OLD);
    }
});

test('a refresh fails if an address cannot be resolved', () => {
    for (const field of ['url', 'infoUrl']) {
        const { catalog, texts, respondInfo } = setUp({
            copies: [[LAVA, OLD]],
            index: [{ ...LAVA, [field]: 'https://[' }],
        });
        catalog.refresh(LAVA);
        if (field === 'url') {
            respondInfo(NEW);
        }
        assert.deepEqual(texts(), [REFRESH_FAILED], field);
        assert.equal(catalog.refreshStep(LAVA), null);
    }
});

test('a new version that cannot be played gives the reason, and the copy stays', () => {
    const { catalog, store, results, respond, respondInfo } = setUp({ copies: [[LAVA, OLD]] });

    catalog.refresh(LAVA);
    respondInfo(NEW);
    respond(200, 'text');

    assert.match(results[0].text, /^Not valid JSON/);
    assert.equal(results[0].isError, true);
    assert.deepEqual(store.bytesOf(LAVA), OLD);
});

test('a new version that cannot be saved says so, and the copy stays', () => {
    const { catalog, store, results, respond, respondInfo } = setUp({ copies: [[LAVA, OLD]] });

    store.broken.add('save');
    catalog.refresh(LAVA);
    respondInfo(NEW);
    respond(200, NEW);

    assert.deepEqual(results, [{ action: 'refresh', level: LAVA, text: SAVE_FAILED, isError: true }]);
    assert.deepEqual(store.bytesOf(LAVA), OLD);
    assert.equal(catalog.markOf(LAVA), 'outdated');
});

test('without an info file, refreshing compares the level itself', () => {
    const level = { ...LAVA, infoUrl: undefined, sha256: undefined };
    const cases = [
        [OLD, UP_TO_DATE],
        [NEW, UPDATED],
    ];
    for (const [bytes, text] of cases) {
        const { catalog, store, texts, urls, respond } = setUp({ copies: [[LAVA, OLD]], index: [level] });
        catalog.refresh(LAVA);
        assert.equal(catalog.refreshStep(LAVA), 'updating');
        respond(200, bytes);
        assert.deepEqual(urls(), [LAVA_URL]);
        assert.deepEqual(texts(), [text]);
        assert.deepEqual(store.bytesOf(LAVA), bytes);
    }
});

test('refreshing compares with the file as it is now', () => {
    const damaged = setUp({ copies: [[LAVA, NEW]] });
    damaged.store.put(LAVA, encode('{'));
    damaged.catalog.refresh(LAVA);
    damaged.respondInfo(NEW);
    damaged.respond(200, NEW);
    assert.deepEqual(damaged.texts(), [UPDATED]);
    assert.deepEqual(damaged.store.bytesOf(LAVA), NEW);

    const updated = setUp({ copies: [[LAVA, OLD]] });
    updated.store.put(LAVA, NEW); // by the other game
    updated.catalog.refresh(LAVA);
    updated.respondInfo(NEW);
    assert.deepEqual(updated.texts(), [UP_TO_DATE]);
    assert.equal(updated.catalog.markOf(LAVA), null);
});

test('refreshing repairs a copy that cannot be read, and one that was deleted', () => {
    const breakages = [(store) => store.broken.add('read'), (store) => store.delete(LAVA)];
    for (const damage of breakages) {
        for (const infoUrl of [LAVA.infoUrl, undefined]) {
            const { catalog, store, texts, respond, respondInfo } = setUp({
                copies: [[LAVA, NEW]],
                index: [{ ...LAVA, infoUrl }],
            });
            damage(store);
            catalog.refresh(LAVA);
            if (infoUrl) {
                respondInfo(NEW);
            }
            respond(200, NEW);
            assert.deepEqual(texts(), [UPDATED]);
            assert.deepEqual(store.bytesOf(LAVA), NEW);
            assert.equal(catalog.copyOf(LAVA).hash, hashOf(NEW));
        }
    }
});

test('a level without an entry in the index is gone, without a request', () => {
    const { catalog, results, urls } = setUp({ copies: [[LAVA, OLD]], index: [ICE] });

    catalog.refresh(LAVA);

    assert.deepEqual(results, [{ action: 'refresh', level: LAVA, text: GONE, isError: false }]);
    assert.deepEqual(urls(), []);
    assert.equal(catalog.refreshStep(LAVA), null);
});

test('refreshing waits for the index, also when it is loaded again', () => {
    const { catalog, game, texts, urls, respondIndex, respondInfo } = setUp({ copies: [[LAVA, OLD]], index: null });
    catalog.loadIndex();
    catalog.refresh(LAVA);
    assert.equal(catalog.refreshStep(LAVA), 'checking');
    assert.deepEqual(urls(), [INDEX_URL]);

    catalog.loadIndex();
    game.requests[0].respond(200, '{"levels": []}');
    assert.equal(catalog.refreshStep(LAVA), 'checking');
    respondIndex(LAVA);
    assert.deepEqual(urls(), [INDEX_URL, INDEX_URL, LAVA_INFO_URL]);
    respondInfo(OLD);

    assert.deepEqual(texts(), [UP_TO_DATE]);
});

test('refreshing requests an index that is not there, and fails or is gone with it', () => {
    const ends = [
        [({ game }) => game.requests.at(-1).fail(), REFRESH_FAILED],
        [({ respond }) => respond(200, '{}'), REFRESH_FAILED],
        [({ respondIndex }) => respondIndex(ICE), GONE],
    ];
    for (const [end, text] of ends) {
        const context = setUp({ copies: [[LAVA, OLD]], index: null });
        const { catalog, game, texts, urls } = context;
        catalog.loadIndex();
        game.requests[0].fail();

        catalog.refresh(LAVA);
        assert.deepEqual(urls(), [INDEX_URL, INDEX_URL]);
        end(context);
        assert.deepEqual(texts(), [text]);
        assert.equal(catalog.refreshStep(LAVA), null);
        assert.equal(urls().length, 2);
    }

    const never = setUp({ index: null });
    never.catalog.refresh(LAVA);
    assert.deepEqual(never.urls(), [INDEX_URL]);
});

test('a refresh that is running cannot be started again', () => {
    const { catalog, urls, texts, respondInfo } = setUp({ copies: [[LAVA, OLD]] });

    catalog.refresh(LAVA);
    catalog.refresh({ ...LAVA, name: 'lava maze' });
    assert.equal(urls().length, 1);

    respondInfo(OLD);
    assert.equal(texts().length, 1);
    catalog.refresh(LAVA);
    assert.equal(urls().length, 2);
});

test('refreshes of different levels do not affect each other', () => {
    const { catalog, game, results } = setUp({
        copies: [
            [LAVA, OLD],
            [ICE, OLD],
        ],
    });
    catalog.refresh(LAVA);
    catalog.refresh(ICE);
    const [lava, ice] = game.requests.slice(-2);

    ice.fail();
    assert.equal(catalog.refreshStep(LAVA), 'checking');
    lava.respond(200, JSON.stringify({ sha256: hashOf(OLD) }));

    assert.deepEqual(
        results.map(({ level, text }) => [level.name, text]),
        [
            ['Ice Cave', REFRESH_FAILED],
            ['Lava Maze', UP_TO_DATE],
        ],
    );
});

test('tells about every step, and the last one is over when its result comes', () => {
    const { catalog, respond, respondInfo } = setUp({ copies: [[LAVA, OLD]] });
    const states = [];
    catalog.subscribe((result) => {
        const state = [catalog.refreshStep(LAVA), catalog.isDownloading(ICE), catalog.markOf(LAVA), result?.text];
        states.push(state);
    });

    catalog.refresh(LAVA);
    respondInfo(NEW);
    respond(200, NEW);
    catalog.download(ICE);
    respond(200, NEW);

    assert.deepEqual(states, [
        ['checking', false, 'outdated', undefined],
        ['updating', false, 'outdated', undefined],
        [null, false, null, UPDATED],
        [null, true, null, undefined],
        [null, false, null, undefined],
    ]);
});

// Removing

test('removes a copy, which can be downloaded again', () => {
    const { catalog, store, respond } = setUp({ copies: [[LAVA, OLD]] });

    assert.equal(catalog.remove({ ...LAVA, name: 'lava maze' }), true);
    assert.equal(catalog.copyOf(LAVA), null);
    assert.equal(store.size(), 0);

    catalog.download(LAVA);
    respond(200, NEW);
    assert.equal(catalog.copyOf(LAVA).hash, hashOf(NEW));
});

test('a copy that cannot be removed stays', () => {
    const { catalog, store } = setUp({ copies: [[LAVA, OLD]] });
    store.broken.add('remove');

    assert.equal(catalog.remove(LAVA), false);
    assert.equal(catalog.copyOf(LAVA).hash, hashOf(OLD));
});

test('after removing a copy, nothing that was running for it writes or reports', () => {
    const begin = {
        'waiting for the index': ({ catalog }) => {
            catalog.loadIndex();
            catalog.refresh(LAVA);
        },
        checking: ({ catalog }) => catalog.refresh(LAVA),
        updating: ({ catalog, respondInfo }) => {
            catalog.refresh(LAVA);
            respondInfo(NEW);
        },
        downloading: ({ catalog }) => catalog.download(LAVA),
    };
    for (const [name, start] of Object.entries(begin)) {
        const context = setUp({ copies: [[LAVA, OLD]] });
        const { catalog, store, results, urls, respond } = context;
        start(context);
        const count = urls().length;

        catalog.remove(LAVA);
        assert.equal(catalog.refreshStep(LAVA), null, name);
        assert.equal(catalog.isDownloading(LAVA), false, name);
        respond(200, name === 'waiting for the index' ? JSON.stringify({ levels: [LAVA] }) : NEW);

        assert.deepEqual(results, [], name);
        assert.equal(urls().length, count, name);
        assert.equal(store.size(), 0, name);
        assert.equal(catalog.copyOf(LAVA), null, name);
    }
});

test('removing a copy does not stop what is running for other levels', () => {
    const { catalog, store, respond } = setUp({ copies: [[LAVA, OLD]] });
    catalog.download(ICE);

    catalog.remove(LAVA);
    respond(200, NEW);

    assert.deepEqual(store.bytesOf(ICE), NEW);
});
