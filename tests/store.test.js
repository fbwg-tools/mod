// Checks the copies on disk, in a real temporary folder.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startGame } from './helpers/fake-game.js';

const LAVA = { name: 'Lava Maze', maker: 'Sam' };
const TOWER = { name: 'Tower', maker: 'Sam' };
const OLD = bytesOf('old');
const NEW = bytesOf('new');

function bytesOf(text) {
    return new TextEncoder().encode(text);
}

function sha256(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

/** Creates a store in a new folder, or in the one of `options.appData`. */
function createStore(options) {
    const game = startGame(options);
    const folder = path.join(game.appData, 'fbwg-mod', 'levels');

    return {
        game,
        store: game.internals.createStore(),
        folder,
        fileOf: ({ name, maker }) => path.join(folder, maker, `${name}.json`),
    };
}

/** Replaces functions of `fs`. The others stay real. */
function withFs(replaced) {
    return { nodeModules: { fs: { ...fs, ...replaced } } };
}

function failWith(code) {
    throw Object.assign(new Error(`${code}: made to fail`), { code });
}

/** Writes a file that isn't from the store, and the folders it is in. */
function writeFile(file, content = 'foreign') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
}

/** Returns the content of every file below the folder, and null for every folder, by relative path. */
function contentsOf(folder) {
    const contents = {};
    for (const name of fs.readdirSync(folder, { recursive: true }).sort()) {
        const file = path.join(folder, name);
        contents[name.split(path.sep).join('/')] = fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null;
    }

    return contents;
}

/** Returns the copies in a fixed order, as objects of the test. */
function listOf(store) {
    const keyOf = ({ maker, name }) => `${maker}/${name}`;

    return structuredClone(store.list()).sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));
}

// Saving and reading

test('a saved copy has the exact bytes, and can be read and listed by a store that is made later', () => {
    const contents = {
        'byte order mark': Uint8Array.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]),
        'Windows line endings': bytesOf('{\r\n}\r\n'),
        'outside ASCII': bytesOf('{"é": "火"}'),
        'not UTF-8': Uint8Array.from([0xff, 0x00, 0xc3]),
        empty: new Uint8Array(),
    };
    for (const [description, content] of Object.entries(contents)) {
        const { game, store, folder, fileOf } = createStore();

        store.save(LAVA, game.window.Uint8Array.from(content));

        assert.deepEqual([...fs.readFileSync(fileOf(LAVA))], [...content], description);
        assert.deepEqual(fs.readdirSync(folder, { recursive: true }).length, 2, 'only the folder and the copy');
        const later = createStore({ appData: game.appData }).store;
        assert.deepEqual([...later.read(LAVA)], [...content], description);
        assert.deepEqual(listOf(later), [{ ...LAVA, hash: sha256(content) }]);
    }
});

test('saving again replaces the bytes, and no other copy', () => {
    const { store, folder } = createStore();
    store.save(LAVA, OLD);
    store.save(TOWER, OLD);

    store.save(LAVA, NEW);

    assert.deepEqual(contentsOf(folder), { Sam: null, 'Sam/Lava Maze.json': 'new', 'Sam/Tower.json': 'old' });
});

test('a level with other capitals is the same copy', () => {
    const { store, folder } = createStore();
    const lava = { name: 'lava maze', maker: 'SAM' };
    store.save(LAVA, OLD);

    store.save(lava, NEW);

    assert.deepEqual(contentsOf(folder), { Sam: null, 'Sam/Lava Maze.json': 'new' });
    assert.deepEqual([...store.read(lava)], [...NEW]);
    store.remove(lava);
    assert.deepEqual(contentsOf(folder), {});
});

test('two makers can have a level with the same name', () => {
    const { store } = createStore();
    store.save(LAVA, OLD);
    store.save({ ...LAVA, maker: 'Alex' }, NEW);

    assert.deepEqual(listOf(store), [
        { ...LAVA, maker: 'Alex', hash: sha256(NEW) },
        { ...LAVA, hash: sha256(OLD) },
    ]);
});

test('reading a level without a copy throws', () => {
    const { store } = createStore();
    assert.throws(() => store.read(LAVA), /Lava Maze/);

    store.save(TOWER, OLD);
    assert.throws(() => store.read(LAVA), /Lava Maze/);
});

test('hashes with SHA-256, in lowercase hexadecimal characters', () => {
    const { store } = createStore();

    assert.equal(store.hash(bytesOf('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

// Names

test('saves names of 1 and 64 characters, and makers of 1 and 39', () => {
    const levels = [
        { ...LAVA, name: 'a' },
        { ...LAVA, name: 'a'.repeat(64) },
        { ...LAVA, maker: 'a' },
        { ...LAVA, maker: 'a'.repeat(39) },
    ];
    for (const level of levels) {
        const { store } = createStore();
        store.save(level, NEW);
        assert.deepEqual(listOf(store), [{ ...level, hash: sha256(NEW) }]);
    }
});

test('a name that is not allowed never becomes a path', () => {
    const outer = startGame().appData;
    const appData = path.join(outer, 'a', 'b');
    fs.mkdirSync(appData, { recursive: true });
    const { store, folder } = createStore({ appData });
    store.save(LAVA, OLD);
    // What some of the names would lead to
    writeFile(path.join(folder, 'x.json'));
    writeFile(path.join(folder, 'a', 'b.json'));
    writeFile(path.join(folder, '..', 'x', 'Lava Maze.json'));
    const before = contentsOf(outer);

    const texts = ['../x', 'a/b', 'a\\b', 'C:x', '.', '..', '', 'x.', 'CON', 'con', 'LPT1'];
    const levels = [
        ...texts.flatMap((text) => [
            { ...LAVA, name: text },
            { ...LAVA, maker: text },
        ]),
        { ...LAVA, name: 'a'.repeat(65) },
        { ...LAVA, maker: 'a'.repeat(40) },
    ];
    for (const level of levels) {
        const description = JSON.stringify(level);
        assert.throws(() => store.save(level, NEW), /not allowed/, description);
        assert.throws(() => store.read(level), /not allowed/, description);
        assert.throws(() => store.remove(level), /not allowed/, description);
    }

    assert.deepEqual(contentsOf(outer), before);
});

// Listing

test('without a folder there are no copies, and listing does not create it', () => {
    const { game, store } = createStore();

    assert.deepEqual(listOf(store), []);
    assert.deepEqual(contentsOf(game.appData), {});
});

test('files and folders that do not fit the pattern are not listed and not changed', () => {
    const { store, folder } = createStore();
    store.save(LAVA, OLD);
    const foreign = [
        'Loose.json',
        'a b/Level.json',
        'Sam/notes.txt',
        'Sam/Tower',
        'Sam/Tower.json.tmp',
        'Sam/a.b.json',
        'Sam/-Tower.json',
        'Sam/.json',
        'Sam/Folder.json/Level.json',
    ];
    foreign.forEach((file) => writeFile(path.join(folder, file)));
    const before = contentsOf(folder);

    assert.deepEqual(listOf(store), [{ ...LAVA, hash: sha256(OLD) }]);

    store.save(LAVA, OLD);
    store.save(TOWER, NEW);
    store.remove(TOWER);
    assert.deepEqual(contentsOf(folder), before);
});

test('a copy that cannot be read is listed without a hash', () => {
    const readFileSync = (file, ...rest) =>
        path.basename(file) === 'Tower.json' ? failWith('EACCES') : fs.readFileSync(file, ...rest);
    const { store } = createStore(withFs({ readFileSync }));
    store.save(LAVA, OLD);
    store.save(TOWER, OLD);

    assert.deepEqual(listOf(store), [
        { ...LAVA, hash: sha256(OLD) },
        { ...TOWER, hash: null },
    ]);
    assert.throws(() => store.read(TOWER), /EACCES/);
});

test('a file that disappears while listing does not hide the others', () => {
    const { game, store } = createStore();
    store.save(LAVA, OLD);
    store.save(TOWER, OLD);
    const lstatSync = (file) => (path.basename(file) === 'Tower.json' ? failWith('ENOENT') : fs.lstatSync(file));

    const later = createStore({ appData: game.appData, ...withFs({ lstatSync }) }).store;

    assert.deepEqual(listOf(later), [{ ...LAVA, hash: sha256(OLD) }]);
});

test('the folder of a maker that cannot be read is skipped with a warning', () => {
    const { game, store } = createStore();
    store.save(LAVA, OLD);
    store.save({ ...LAVA, maker: 'Alex' }, OLD);
    const readdirSync = (folder) => (path.basename(folder) === 'Sam' ? failWith('EACCES') : fs.readdirSync(folder));
    const later = createStore({ appData: game.appData, ...withFs({ readdirSync }) });
    const warnings = [];
    later.game.window.console.warn = (...parts) => warnings.push(parts.join(' '));

    assert.deepEqual(listOf(later.store), [{ ...LAVA, maker: 'Alex', hash: sha256(OLD) }]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Sam.*EACCES/);

    // It may hold a copy, so this must not pass for a removal
    assert.throws(() => later.store.remove(LAVA), /EACCES/);
});

test('listing throws if the folder with all levels cannot be read', () => {
    const { store, folder } = createStore();
    writeFile(folder);

    assert.throws(() => store.list(), /ENOTDIR|ENOENT/);
});

// Failed writes

test('a write that fails keeps the old copy, and leaves no file behind', () => {
    const failures = {
        renameSync: () => failWith('EPERM'),
        writeFileSync(file, bytes, ...rest) {
            fs.writeFileSync(file, bytes.subarray(0, 1), ...rest);
            failWith('ENOSPC');
        },
    };
    for (const [name, fail] of Object.entries(failures)) {
        const { game, store, folder } = createStore();
        store.save(LAVA, OLD);
        const failing = createStore({ appData: game.appData, ...withFs({ [name]: fail }) }).store;

        assert.throws(() => failing.save(LAVA, NEW), /made to fail/, name);
        assert.throws(() => failing.save(TOWER, NEW), /made to fail/, name);

        assert.deepEqual(contentsOf(folder), { Sam: null, 'Sam/Lava Maze.json': 'old' }, name);
    }
});

test('a write that is cut off is not a copy, and does not stop a later one', () => {
    const cutOff = { renameSync: () => failWith('EPERM'), unlinkSync: () => failWith('EPERM') };
    const { game, store: failing, folder } = createStore(withFs(cutOff));
    assert.throws(() => failing.save(LAVA, OLD), /made to fail/);
    assert.throws(() => failing.save(LAVA, OLD), /made to fail/);
    assert.equal(fs.readdirSync(path.join(folder, 'Sam')).length, 2, 'each write has its own file');
    const { store } = createStore({ appData: game.appData });
    assert.deepEqual(listOf(store), []);

    store.save(LAVA, NEW);

    assert.deepEqual(listOf(store), [{ ...LAVA, hash: sha256(NEW) }]);
});

// Removing

test('removing deletes the copy, and the folder of its maker only if that is empty', () => {
    const { store, folder } = createStore();
    store.save(LAVA, OLD);
    store.save(TOWER, OLD);

    store.remove(LAVA);
    assert.deepEqual(contentsOf(folder), { Sam: null, 'Sam/Tower.json': 'old' });

    store.remove(TOWER);
    assert.deepEqual(contentsOf(folder), {});

    store.save(LAVA, NEW);
    assert.deepEqual(contentsOf(folder), { Sam: null, 'Sam/Lava Maze.json': 'new' });
});

test('a copy that is already gone counts as removed', () => {
    const { store, fileOf, folder } = createStore();
    store.remove(LAVA);

    store.save(LAVA, OLD);
    fs.unlinkSync(fileOf(LAVA));
    store.remove(LAVA);
    assert.deepEqual(contentsOf(folder), {});

    // Deleted by the other game, just after the store found it
    const unlinkSync = (file) => {
        fs.unlinkSync(file);
        failWith('ENOENT');
    };
    const racing = createStore(withFs({ unlinkSync }));
    racing.store.save(LAVA, OLD);
    racing.store.remove(LAVA);
    assert.deepEqual(contentsOf(racing.folder), {});
});

test('removing throws if the file cannot be deleted', () => {
    const { store } = createStore(withFs({ unlinkSync: () => failWith('EPERM') }));
    store.save(LAVA, OLD);

    assert.throws(() => store.remove(LAVA), /EPERM/);
    assert.equal(store.list().length, 1);
});

// Without Node or its folder

test('without nodeRequire or APPDATA the store can be created, and its members throw', () => {
    const noFolder = { nodeModules: { process: { env: {} } } };
    for (const options of [{ nodeModules: null }, noFolder]) {
        const { store } = createStore(options);

        assert.throws(() => store.list(), /nodeRequire|APPDATA/);
        assert.throws(() => store.read(LAVA), /nodeRequire|APPDATA/);
        assert.throws(() => store.save(LAVA, NEW), /nodeRequire|APPDATA/);
        assert.throws(() => store.remove(LAVA), /nodeRequire|APPDATA/);
    }
});
