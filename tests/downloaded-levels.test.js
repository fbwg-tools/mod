// Downloads, plays, refreshes and removes levels from the Custom button on, with the real files in a temporary folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { INDEX_URL } from './helpers/fake-game.js';
import {
    assertCopy,
    choose,
    clickLevel,
    currentTabs,
    deleteCopy,
    download,
    downloadButton,
    failingFs,
    filesIn,
    focused,
    ICE,
    indexOf,
    infoOf,
    isError,
    isLevelError,
    LAVA,
    levelButton,
    levelButtons,
    levelBytes,
    levelMessage,
    levelScreen,
    levelTitle,
    list,
    message,
    NEW,
    notice,
    OLD,
    openBrowser,
    openLevelScreen,
    pick,
    publish,
    requested,
    respond,
    rows,
    searchBox,
    shown,
    TOWER,
    writeCopy,
} from './helpers/downloads.js';

const LAVA_LEVEL = 'levels/Sam/Lava%20Maze.json';
const LAVA_INFO = 'api/v1/levels/Sam/Lava%20Maze.json';
const LAVA_FILES = ['Sam/', 'Sam/Lava Maze.json'];
const TABS = ['All levels', 'Downloaded'];

const UP_TO_DATE = 'This level is up to date.';
const UPDATED = 'Updated to the newest version.';
const REFRESH_FAILED = "Couldn't refresh this level. Check your internet connection.";

/** Every way in which a request can fail, other than a 404. */
const FAILURES = {
    'network error': (game) => game.requests.at(-1).fail(),
    'status 500': (game) => respond(game, 500, 'text'),
    'no answer': (game) => game.wait(15),
};

const withoutInfo = (entry) => ({ ...entry, infoUrl: undefined });

const markerOf = async (game) => (await game.loadedLevel()).marker;

/** Opens the level screen of an outdated copy of Lava Maze. */
const openOutdated = (options = {}) =>
    openLevelScreen({ copies: [[LAVA, OLD]], index: [publish(LAVA, NEW), ICE], ...options });

// Saving and playing

test('picking a level without a copy starts it, and saves the exact bytes of the answer', async () => {
    const game = openBrowser();
    pick(game, LAVA);
    respond(game, 200, NEW);

    assert.equal(game.state, 'level');
    assert.equal(await markerOf(game), 'new');
    assert.deepEqual(filesIn(game), LAVA_FILES);
    assertCopy(game, LAVA, NEW);
});

test('after loading the mod again, a saved level plays without a request for it, also without an index', async () => {
    const first = openBrowser();
    pick(first, LAVA);
    respond(first, 200, NEW);

    for (const index of [[LAVA], null]) {
        const game = openBrowser({ appData: first.appData, index });
        if (!index) {
            game.requests[0].fail();
        }
        choose(game, 'Downloaded');
        assert.deepEqual(shown(game), ['Lava Maze by Sam: ']);

        pick(game, LAVA);
        clickLevel(game, 'Play');

        assert.equal(game.state, 'level');
        assert.equal(await markerOf(game), 'new');
        assert.deepEqual(requested(game), []);
    }
});

test('picking a level with a copy opens its level screen, and Play starts the copy, also if it is outdated', async () => {
    for (const tab of TABS) {
        for (const published of [OLD, NEW]) {
            const game = openLevelScreen({ tab, copies: [[LAVA, OLD]], index: [publish(LAVA, published)] });
            assert.equal(game.browser.hidden, true, tab);
            assert.equal(levelScreen(game).hidden, false, tab);
            assert.equal(levelTitle(game), 'Lava Maze');
            assert.deepEqual(game.started, []);

            clickLevel(game, 'Play');
            assert.equal(game.state, 'level', tab);
            assert.equal(levelScreen(game).hidden, true, tab);
            assert.equal(await markerOf(game), 'old');
            assert.deepEqual(requested(game), [], tab);
        }
    }
});

test('a copy starts with properties for the running game, and its file does not change', async () => {
    for (const [propertiesAsList, properties] of [
        [false, { id: 7 }],
        [true, [{ name: 'id', value: 7 }]],
    ]) {
        const game = openLevelScreen({ copies: [[LAVA, OLD]], propertiesAsList });
        clickLevel(game, 'Play');

        const level = await game.loadedLevel();
        assert.deepEqual(level.layers[2].objects[0].properties, properties);
        assert.equal(level.note, 'é 火');
        assertCopy(game, LAVA, OLD);
    }
});

test('Download saves a level without starting it, and its mark changes', () => {
    const game = openBrowser();

    download(game, LAVA);
    assert.deepEqual(shown(game), ['Lava Maze by Sam: [Downloading...]', 'Ice Cave by Alex: [Download]']);
    respond(game, 200, NEW);

    assert.deepEqual(requested(game), [LAVA_LEVEL]);
    assertCopy(game, LAVA, NEW);
    assert.deepEqual(shown(game), ['Lava Maze by Sam: Downloaded', 'Ice Cave by Alex: [Download]']);
    assert.equal(message(game), '');
    assert.deepEqual(game.started, []);
});

test('three downloads are all saved, whatever the order of the answers, also if the browser is closed', () => {
    const levels = [LAVA, ICE, TOWER];
    for (const order of [
        [0, 1, 2],
        [2, 1, 0],
        [1, 2, 0],
    ]) {
        for (const isClosed of [false, true]) {
            const game = openBrowser({ index: levels });
            levels.forEach((level) => download(game, level));
            if (isClosed) {
                game.click(game.browser, 'Close');
            }

            order.forEach((i) => game.requests[i + 1].respond(200, levelBytes(levels[i].name)));

            levels.forEach((level) => assertCopy(game, level, levelBytes(level.name)));
            assert.equal(game.browser.hidden, isClosed);
            assert.deepEqual(game.started, []);
        }
    }
});

test('picking a second level while the first is loading starts and saves only the second', async () => {
    for (const order of [
        [1, 2],
        [2, 1],
    ]) {
        const game = openBrowser();
        pick(game, LAVA);
        pick(game, ICE);
        order.forEach((i) => game.requests[i].respond(200, levelBytes(i)));

        assert.equal(game.started.length, 1);
        assert.equal(await markerOf(game), 2);
        assert.deepEqual(filesIn(game), ['Alex/', 'Alex/Ice Cave.json']);
    }
});

test('a download that fails says so, saves nothing and can be tried again', () => {
    const failures = { ...FAILURES, 'status 404': (game) => respond(game, 404, NEW) };
    for (const [name, fail] of Object.entries(failures)) {
        const game = openBrowser();
        download(game, LAVA);
        fail(game);
        assert.equal(message(game), "Couldn't download Lava Maze.", name);
        assert.equal(isError(game), true, name);
        assert.deepEqual(filesIn(game), [], name);

        download(game, LAVA);
        assert.equal(message(game), '', name);
        respond(game, 200, NEW);
        assertCopy(game, LAVA, NEW, name);
    }
});

test('a level that cannot be played shows the reason and is not saved, for a pick and for Download', () => {
    for (const get of [pick, download]) {
        const game = openBrowser();
        get(game, LAVA);
        respond(game, 200, '{}');

        assert.equal(message(game), 'This is not a level: layers or tilesets are missing', get.name);
        assert.equal(isError(game), true, get.name);
        assert.deepEqual(filesIn(game), [], get.name);
        assert.deepEqual(game.started, [], get.name);
    }
});

test('without a folder that can be written to, a picked level starts, and both ways to save say that it failed', () => {
    for (const name of ['mkdirSync', 'writeFileSync', 'renameSync']) {
        const game = openBrowser({ nodeModules: { fs: failingFs(name) } });
        pick(game, LAVA);
        respond(game, 200, NEW);
        assert.equal(game.state, 'level', name);
        game.leaveLevel();
        assert.equal(message(game), "Couldn't save Lava Maze.", name);
        assert.equal(isError(game), true, name);

        download(game, ICE);
        respond(game, 200, NEW);
        assert.equal(message(game), "Couldn't save Ice Cave.", name);
        assert.deepEqual(shown(game), ['Lava Maze by Sam: [Download]', 'Ice Cave by Alex: [Download]'], name);
        assert.deepEqual(
            filesIn(game).filter((file) => !file.endsWith('/')),
            [],
            name,
        );
    }
});

test('without nodeRequire, a picked level starts, and Downloaded says that it cannot read the levels', () => {
    const game = openBrowser({ nodeModules: null });
    choose(game, 'Downloaded');
    assert.equal(notice(game), "Couldn't read the downloaded levels.");

    choose(game, 'All levels');
    pick(game, LAVA);
    respond(game, 200, NEW);
    assert.equal(game.state, 'level');
});

test('a level from Load your own... is never saved', () => {
    const game = openBrowser();
    game.click(game.browser, 'Load your own...');
    game.dialog.querySelector('textarea').value = new TextDecoder().decode(NEW);
    game.click(game.dialog, 'Play');

    assert.equal(game.state, 'level');
    assert.deepEqual(filesIn(game), []);
});

// Names

test('saves names of 1 and 64 characters and makers of 1 and 39, and none that are longer', () => {
    const cases = [
        [{ name: 'a' }, true],
        [{ name: 'a'.repeat(64) }, true],
        [{ name: 'a'.repeat(65) }, false],
        [{ maker: 'a' }, true],
        [{ maker: 'a'.repeat(39) }, true],
        [{ maker: 'a'.repeat(40) }, false],
    ];
    for (const [part, isSaved] of cases) {
        const level = { ...LAVA, ...part };
        const game = openBrowser({ index: [level] });
        download(game, level);
        respond(game, 200, NEW);

        const expected = isSaved ? [`${level.maker}/`, `${level.maker}/${level.name}.json`] : [];
        assert.deepEqual(filesIn(game), expected, JSON.stringify(part));
        assert.equal(message(game), isSaved ? '' : `Couldn't save ${level.name}.`);
    }
});

test('a name that could be a path or that Windows reserves writes nothing, as name and as maker', () => {
    const texts = ['../x', 'a/b', 'a\\b', 'C:x', '.', '', 'x.', 'CON', 'con', 'LPT1'];
    for (const text of texts) {
        for (const field of ['name', 'maker']) {
            const level = { ...LAVA, [field]: text };
            const game = openBrowser({ index: [level] });
            download(game, level);
            respond(game, 200, NEW);
            assert.equal(message(game), `Couldn't save ${level.name}.`, `${field} ${text}`);
            assert.deepEqual(filesIn(game), [], `${field} ${text}`);

            pick(game, level);
            respond(game, 200, NEW);
            assert.equal(game.state, 'level', `${field} ${text}`);
            assert.deepEqual(filesIn(game), [], `${field} ${text}`);
        }
    }
});

test('two makers can each have a copy of a level with the same name', () => {
    const other = { ...LAVA, maker: 'Alex', url: 'other.json' };
    const game = openBrowser({ index: [LAVA, other] });
    for (const [i, bytes] of [OLD, NEW].entries()) {
        rows(game)[i].querySelector('.download').click();
        respond(game, 200, bytes);
    }

    assertCopy(game, LAVA, OLD);
    assertCopy(game, other, NEW);
    choose(game, 'Downloaded');
    assert.deepEqual(shown(game), ['Lava Maze by Alex: ', 'Lava Maze by Sam: ']);
});

test('files that do not fit the pattern are not shown and not changed', () => {
    const files = ['Lava.Maze', '_x', 'CON'].map((name) => ({ name, maker: 'Sam' }));
    const game = openBrowser({ copies: [[LAVA, OLD], ...files.map((file) => [file, NEW])] });
    const unfinished = path.join(game.appData, 'fbwg-mod', 'levels', 'Sam', 'Ice Cave.json.0123.tmp');
    fs.writeFileSync(unfinished, '{');
    choose(game, 'Downloaded');
    assert.deepEqual(shown(game), ['Lava Maze by Sam: ']);

    pick(game, LAVA);
    clickLevel(game, 'Remove');
    clickLevel(game, 'Remove');

    assert.equal(notice(game), "You haven't downloaded any levels yet.");
    files.forEach((file) => assertCopy(game, file, NEW));
    assert.equal(fs.readFileSync(unfinished, 'utf8'), '{');
});

// Marks

test('a copy with another hash than the index shows an update in both tabs and on its level screen', () => {
    const index = [publish(LAVA, NEW), publish(ICE, NEW)];
    const copies = [
        [LAVA, OLD],
        [ICE, NEW],
    ];
    const game = openBrowser({ index, copies });
    assert.deepEqual(shown(game), ['Lava Maze by Sam: Update available', 'Ice Cave by Alex: Downloaded']);
    choose(game, 'Downloaded');
    assert.deepEqual(shown(game), ['Ice Cave by Alex: ', 'Lava Maze by Sam: Update available']);

    pick(game, LAVA);
    assert.equal(levelMessage(game), 'Update available');
    assert.equal(isLevelError(game), false);
    clickLevel(game, 'Back');
    pick(game, ICE);
    assert.equal(levelMessage(game), '');
});

test('an entry without a usable hash shows no update, and can be played and downloaded', () => {
    const { sha256 } = publish(LAVA, NEW);
    for (const unusable of [undefined, 7, sha256.slice(1), sha256.toUpperCase()]) {
        const index = [LAVA, ICE].map((level) => ({ ...level, sha256: unusable }));
        const game = openBrowser({ index, copies: [[LAVA, OLD]] });
        assert.deepEqual(shown(game), ['Lava Maze by Sam: Downloaded', 'Ice Cave by Alex: [Download]']);

        download(game, ICE);
        respond(game, 200, NEW);
        assertCopy(game, ICE, NEW);

        pick(game, LAVA);
        assert.equal(levelMessage(game), '');
        clickLevel(game, 'Play');
        assert.equal(game.state, 'level', String(unusable));
    }
});

test('a copy and an entry with other capitals are one level, and refreshing leaves one file', () => {
    const entry = publish({ ...LAVA, name: 'lava maze' }, NEW);
    const game = openBrowser({ index: [entry], copies: [[LAVA, OLD]] });
    assert.deepEqual(shown(game), ['lava maze by Sam: Update available']);

    pick(game, entry);
    clickLevel(game, 'Refresh level');
    respond(game, 200, infoOf(NEW));
    respond(game, 200, NEW);

    assert.equal(levelMessage(game), UPDATED);
    assert.deepEqual(filesIn(game), LAVA_FILES);
    assertCopy(game, LAVA, NEW);
});

// Refreshing

test('refreshing an up to date copy requests only its info file, and removes a mark that was wrong', () => {
    for (const tab of TABS) {
        const game = openOutdated({ tab });
        clickLevel(game, 'Refresh level');
        assert.equal(levelMessage(game), 'Checking for an update...');
        respond(game, 200, infoOf(OLD));

        assert.deepEqual(requested(game), [LAVA_INFO], tab);
        assert.equal(levelMessage(game), UP_TO_DATE, tab);
        assertCopy(game, LAVA, OLD);

        clickLevel(game, 'Back');
        assert.equal(shown(game)[0], tab === 'Downloaded' ? 'Lava Maze by Sam: ' : 'Lava Maze by Sam: Downloaded');
    }
});

test('refreshing an outdated copy replaces it and removes its mark, and changes no other copy', async () => {
    const game = openOutdated({
        copies: [
            [LAVA, OLD],
            [ICE, OLD],
        ],
        index: [publish(LAVA, NEW), publish(ICE, NEW)],
    });
    clickLevel(game, 'Refresh level');
    respond(game, 200, infoOf(NEW));
    assert.equal(levelMessage(game), 'Updating...');
    respond(game, 200, NEW);

    assert.deepEqual(requested(game), [LAVA_INFO, LAVA_LEVEL]);
    assert.equal(levelMessage(game), UPDATED);
    assert.equal(isLevelError(game), false);
    assertCopy(game, LAVA, NEW);
    assertCopy(game, ICE, OLD);

    clickLevel(game, 'Back');
    assert.deepEqual(shown(game), ['Lava Maze by Sam: Downloaded', 'Ice Cave by Alex: Update available']);
    pick(game, LAVA);
    clickLevel(game, 'Play');
    assert.equal(await markerOf(game), 'new');
});

test('the mark stays if the new version is not there yet', () => {
    const game = openOutdated();
    clickLevel(game, 'Refresh level');
    respond(game, 200, infoOf(NEW));
    respond(game, 200, OLD);

    assert.equal(levelMessage(game), "The new version isn't available yet. Try again in a few minutes.");
    assertCopy(game, LAVA, OLD);
    clickLevel(game, 'Back');
    assert.equal(shown(game)[0], 'Lava Maze by Sam: Update available');
});

test('a level whose info file is missing is no longer online, and its copy still plays', () => {
    const game = openOutdated({ tab: 'Downloaded' });
    clickLevel(game, 'Refresh level');
    respond(game, 404, 'text');
    assert.equal(levelMessage(game), 'No longer online');
    assert.deepEqual(requested(game), [LAVA_INFO]);

    clickLevel(game, 'Back');
    assert.deepEqual(shown(game), ['Lava Maze by Sam: No longer online']);
    pick(game, LAVA);
    assert.equal(levelMessage(game), 'No longer online');
    clickLevel(game, 'Play');
    assert.equal(game.state, 'level');
});

test('a refresh whose info file or level does not load says so, and the copy stays', () => {
    const { sha256 } = publish(LAVA, NEW);
    const answers = {
        'invalid JSON': '{',
        'no hash': '{}',
        'a number': '{"sha256": 7}',
        'hash of 63 characters': JSON.stringify({ sha256: sha256.slice(1) }),
        'hash in capitals': JSON.stringify({ sha256: sha256.toUpperCase() }),
    };
    const infoFailures = { ...FAILURES };
    for (const [name, body] of Object.entries(answers)) {
        infoFailures[name] = (game) => respond(game, 200, body);
    }
    const levelFailures = { ...FAILURES, 'status 404': (game) => respond(game, 404, 'text') };

    const check = (name, game) => {
        assert.equal(levelMessage(game), REFRESH_FAILED, name);
        assert.equal(isLevelError(game), true, name);
        assertCopy(game, LAVA, OLD, name);
    };
    for (const [name, fail] of Object.entries(infoFailures)) {
        const game = openOutdated();
        clickLevel(game, 'Refresh level');
        fail(game);
        check(`info file: ${name}`, game);
    }
    for (const [name, fail] of Object.entries(levelFailures)) {
        const game = openOutdated();
        clickLevel(game, 'Refresh level');
        respond(game, 200, infoOf(NEW));
        fail(game);
        check(`level: ${name}`, game);
    }
});

test('a new version that cannot be played or saved says why, and the copy stays', () => {
    const rejected = openOutdated();
    clickLevel(rejected, 'Refresh level');
    respond(rejected, 200, infoOf(NEW));
    respond(rejected, 200, '{}');
    assert.equal(levelMessage(rejected), 'This is not a level: layers or tilesets are missing');
    assert.equal(isLevelError(rejected), true);
    assertCopy(rejected, LAVA, OLD);

    const unsaved = openOutdated({ nodeModules: { fs: failingFs('renameSync') } });
    clickLevel(unsaved, 'Refresh level');
    respond(unsaved, 200, infoOf(NEW));
    respond(unsaved, 200, NEW);
    assert.equal(levelMessage(unsaved), "Couldn't save the new version.");
    assert.equal(isLevelError(unsaved), true);
    assertCopy(unsaved, LAVA, OLD);
    assert.deepEqual(filesIn(unsaved), LAVA_FILES);
});

test('without an info file, refreshing downloads the level and compares that', () => {
    const cases = [
        [OLD, UP_TO_DATE],
        [NEW, UPDATED],
    ];
    for (const [bytes, text] of cases) {
        const game = openOutdated({ index: [withoutInfo(LAVA)] });
        clickLevel(game, 'Refresh level');
        assert.equal(levelMessage(game), 'Updating...');
        respond(game, 200, bytes);

        assert.deepEqual(requested(game), [LAVA_LEVEL]);
        assert.equal(levelMessage(game), text);
        assertCopy(game, LAVA, bytes);
    }
});

test('refreshing waits for an index that is loading', () => {
    const game = openLevelScreen({ tab: 'Downloaded', copies: [[LAVA, OLD]], index: null });
    clickLevel(game, 'Refresh level');
    assert.equal(levelMessage(game), 'Checking for an update...');
    assert.equal(game.requests.length, 1);

    respond(game, 200, indexOf(publish(LAVA, NEW)));
    assert.deepEqual(requested(game), [LAVA_INFO]);
    respond(game, 200, infoOf(NEW));
    respond(game, 200, NEW);

    assert.equal(levelMessage(game), UPDATED);
    assertCopy(game, LAVA, NEW);
});

test('refreshing requests an index that failed again, and ends if that fails or has no entry', () => {
    const ends = [
        [(game) => game.requests.at(-1).fail(), REFRESH_FAILED],
        [(game) => respond(game, 200, '{}'), REFRESH_FAILED],
        [(game) => respond(game, 200, indexOf(ICE)), 'No longer online'],
    ];
    for (const [end, text] of ends) {
        const game = openLevelScreen({ tab: 'Downloaded', copies: [[LAVA, OLD]], index: null });
        game.requests[0].fail();

        clickLevel(game, 'Refresh level');
        assert.deepEqual(
            game.requests.map(({ url }) => url),
            [INDEX_URL, INDEX_URL],
        );
        end(game);

        assert.equal(levelMessage(game), text);
        assert.equal(game.requests.length, 2);
        assertCopy(game, LAVA, OLD);
    }
});

test('a running refresh cannot be started again, and goes on after Back without a message', () => {
    const game = openOutdated();
    clickLevel(game, 'Refresh level');
    clickLevel(game, 'Refresh level');
    assert.deepEqual(requested(game), [LAVA_INFO]);
    assert.equal(focused(game).textContent, 'Refresh level');
    assert.equal(focused(game).getAttribute('aria-disabled'), 'true');

    clickLevel(game, 'Back');
    respond(game, 200, infoOf(NEW));
    pick(game, LAVA);
    assert.equal(levelMessage(game), 'Updating...', 'the level screen opens with the progress');
    clickLevel(game, 'Back');
    respond(game, 200, NEW);

    assertCopy(game, LAVA, NEW);
    assert.equal(message(game), '');
    assert.equal(shown(game)[0], 'Lava Maze by Sam: Downloaded');
    pick(game, LAVA);
    assert.equal(levelMessage(game), '');
});

test('Play starts the copy during a refresh, which goes on', async () => {
    const game = openOutdated();
    clickLevel(game, 'Refresh level');
    clickLevel(game, 'Play');
    assert.equal(game.state, 'level');
    assert.equal(await markerOf(game), 'old');

    respond(game, 200, infoOf(NEW));
    respond(game, 200, NEW);

    assertCopy(game, LAVA, NEW);
    assert.equal(game.started.length, 1);
});

test('a copy that is not valid JSON says so on Play, can be removed, and is repaired by refreshing', async () => {
    const broken = new TextEncoder().encode('{');
    const open = () => openOutdated({ copies: [[LAVA, broken]] });

    const repaired = open();
    clickLevel(repaired, 'Play');
    assert.match(levelMessage(repaired), /^Not valid JSON/);
    assert.equal(isLevelError(repaired), true);
    assert.deepEqual(repaired.started, []);
    clickLevel(repaired, 'Refresh level');
    respond(repaired, 200, infoOf(NEW));
    respond(repaired, 200, NEW);
    clickLevel(repaired, 'Play');
    assert.equal(await markerOf(repaired), 'new');

    const removed = open();
    clickLevel(removed, 'Remove');
    clickLevel(removed, 'Remove');
    assert.deepEqual(filesIn(removed), []);
});

// Downloaded

test('Downloaded lists the copies by name and then by maker, and without marks if there is no index', () => {
    const copies = [
        { name: 'b', maker: 'Sam' },
        { name: 'C', maker: 'Sam' },
        { name: 'B', maker: 'alex' },
        { name: 'a', maker: 'Zoe' },
    ].map((level) => [level, OLD]);
    const expected = ['a by Zoe: ', 'B by alex: ', 'b by Sam: ', 'C by Sam: '];

    const game = openBrowser({ copies, index: null });
    choose(game, 'Downloaded');
    assert.deepEqual(shown(game), expected);

    game.requests[0].fail();
    assert.deepEqual(shown(game), expected);
    assert.equal(notice(game), '');
});

test('Downloaded says whether there are no copies, or none that match', () => {
    const empty = openBrowser();
    empty.search('lava');
    choose(empty, 'Downloaded');
    assert.equal(notice(empty), "You haven't downloaded any levels yet.");

    const filled = openBrowser({ copies: [[LAVA, OLD]] });
    choose(filled, 'Downloaded');
    filled.search('tower');
    assert.equal(notice(filled), 'No levels found.');
});

test('searching works the same in Downloaded, and the text stays when choosing the other tab', () => {
    const copies = [
        [LAVA, OLD],
        [ICE, OLD],
    ];
    const game = openBrowser({ copies });
    choose(game, 'Downloaded');
    const names = () => rows(game).map((row) => row.querySelector('.name').textContent);

    for (const text of ['lava', 'LAVA', 'sam lava', '  lava\t ', 'az am']) {
        game.search(text);
        assert.deepEqual(names(), ['Lava Maze'], text);
    }
    for (const text of ['lava alex', 'mazesam']) {
        game.search(text);
        assert.deepEqual(names(), [], text);
    }
    game.search('   ');
    assert.equal(names().length, 2);

    game.search('ice');
    for (const tab of ['All levels', 'Downloaded']) {
        choose(game, tab);
        assert.equal(searchBox(game).value, 'ice', tab);
        assert.deepEqual(names(), ['Ice Cave'], tab);
    }
});

test('a copy without an entry is no longer online once the index is loaded, and plays', () => {
    const game = openBrowser({ copies: [[LAVA, OLD]], index: null });
    choose(game, 'Downloaded');
    assert.deepEqual(shown(game), ['Lava Maze by Sam: ']);
    game.requests[0].fail();
    assert.deepEqual(shown(game), ['Lava Maze by Sam: ']);

    choose(game, 'All levels');
    game.click(game.browser, 'Try again');
    choose(game, 'Downloaded');
    respond(game, 200, indexOf(ICE));
    assert.deepEqual(shown(game), ['Lava Maze by Sam: No longer online']);

    pick(game, LAVA);
    assert.equal(levelMessage(game), 'No longer online');
    clickLevel(game, 'Play');
    assert.equal(game.state, 'level');
});

test('a copy that was added or deleted outside the game is right after choosing the tab again', () => {
    const game = openBrowser({ copies: [[LAVA, OLD]] });
    choose(game, 'Downloaded');
    writeCopy(game, ICE, OLD);
    deleteCopy(game, LAVA);

    choose(game, 'Downloaded');

    assert.deepEqual(shown(game), ['Ice Cave by Alex: ']);
});

// Removing

test('Remove asks first and deletes nothing, and Keep and Escape each go back to the level screen', () => {
    const answers = {
        Keep: (game) => clickLevel(game, 'Keep'),
        Escape: (game) => game.press('Escape'),
    };
    for (const [name, keep] of Object.entries(answers)) {
        const game = openOutdated();
        clickLevel(game, 'Remove');
        assert.equal(levelMessage(game), 'Remove Lava Maze?');
        assert.deepEqual(levelButtons(game), ['Keep', 'Remove']);
        assert.equal(focused(game).textContent, 'Keep');

        keep(game);
        assert.equal(levelScreen(game).hidden, false, name);
        assert.equal(levelMessage(game), 'Update available', name);
        assert.deepEqual(levelButtons(game), ['Back', 'Remove', 'Refresh level', 'Play'], name);
        assert.equal(focused(game).textContent, 'Remove', name);
        assertCopy(game, LAVA, OLD, name);

        game.press('Escape');
        assert.equal(levelScreen(game).hidden, true, name);
    }
});

test('confirming deletes the file, and the folder of the maker only if it is empty', () => {
    const tower = { ...TOWER, maker: 'Sam' };
    const copies = [
        [LAVA, OLD],
        [tower, OLD],
    ];
    const game = openLevelScreen({ tab: 'Downloaded', copies });
    clickLevel(game, 'Remove');
    clickLevel(game, 'Remove');
    assert.equal(levelScreen(game).hidden, true);
    assert.equal(game.browser.hidden, false);
    assert.deepEqual(shown(game), ['Tower by Sam: No longer online']);
    assert.deepEqual(filesIn(game), ['Sam/', 'Sam/Tower.json']);

    pick(game, tower);
    clickLevel(game, 'Remove');
    clickLevel(game, 'Remove');
    assert.equal(notice(game), "You haven't downloaded any levels yet.");
    assert.deepEqual(filesIn(game), []);

    choose(game, 'All levels');
    download(game, LAVA);
    respond(game, 200, NEW);
    assertCopy(game, LAVA, NEW);
});

test('a copy that is removed while it is refreshing does not come back', () => {
    const steps = { checking: [], updating: [infoOf(NEW)] };
    for (const [name, answers] of Object.entries(steps)) {
        const game = openOutdated();
        clickLevel(game, 'Refresh level');
        answers.forEach((body) => respond(game, 200, body));
        const count = game.requests.length;

        clickLevel(game, 'Remove');
        clickLevel(game, 'Remove');
        respond(game, 200, name === 'checking' ? infoOf(NEW) : NEW);

        assert.equal(game.requests.length, count, name);
        assert.deepEqual(filesIn(game), [], name);
        assert.equal(shown(game)[0], 'Lava Maze by Sam: [Download]', name);
        assert.equal(message(game), '', name);
    }
});

test('a copy that cannot be deleted says so, and stays in the list', () => {
    const game = openOutdated({ tab: 'Downloaded', nodeModules: { fs: failingFs('unlinkSync') } });
    clickLevel(game, 'Remove');
    clickLevel(game, 'Remove');
    assert.equal(levelMessage(game), "Couldn't remove this level.");
    assert.equal(isLevelError(game), true);
    assert.equal(levelScreen(game).hidden, false);
    assert.equal(focused(game).textContent, 'Remove');
    assert.deepEqual(levelButtons(game), ['Back', 'Remove', 'Refresh level', 'Play']);

    clickLevel(game, 'Back');
    assert.deepEqual(shown(game), ['Lava Maze by Sam: Update available']);
});

// Browser

test('Custom opens on All levels with an empty search and no message, also after Downloaded', () => {
    const game = openBrowser({ copies: [[LAVA, OLD]] });
    download(game, ICE);
    respond(game, 404, 'text');
    assert.notEqual(message(game), '');
    choose(game, 'Downloaded');
    game.search('lava');
    list(game).scrollTop = 120;
    game.click(game.browser, 'Close');

    game.clickCustom();
    respond(game, 200, indexOf(LAVA, ICE));

    assert.deepEqual(currentTabs(game), ['All levels']);
    assert.equal(searchBox(game).value, '');
    assert.equal(list(game).scrollTop, 0);
    assert.equal(message(game), '');
    assert.equal(rows(game).length, 2);
});

test('after a level the browser comes back on its tab, search and scroll position, with the saved level marked', () => {
    const picked = openBrowser();
    picked.search('a');
    list(picked).scrollTop = 120;
    pick(picked, LAVA);
    respond(picked, 200, NEW);
    list(picked).scrollTop = 0; // Chromium loses the position of hidden elements
    picked.leaveLevel();
    assert.deepEqual(currentTabs(picked), ['All levels']);
    assert.equal(searchBox(picked).value, 'a');
    assert.equal(list(picked).scrollTop, 120);
    assert.deepEqual(shown(picked), ['Lava Maze by Sam: Downloaded', 'Ice Cave by Alex: [Download]']);

    choose(picked, 'Downloaded');
    list(picked).scrollTop = 60;
    pick(picked, LAVA);
    list(picked).scrollTop = 0;
    clickLevel(picked, 'Play');
    picked.leaveLevel();
    assert.equal(picked.browser.hidden, false);
    assert.equal(levelScreen(picked).hidden, true);
    assert.deepEqual(currentTabs(picked), ['Downloaded']);
    assert.equal(searchBox(picked).value, 'a');
    assert.equal(list(picked).scrollTop, 60);
    assert.equal(picked.requests.length, 2, 'only the index and the picked level');
});

test('Back and Escape return from the level screen to the same tab, search and scroll position', () => {
    const exits = {
        Back: (game) => clickLevel(game, 'Back'),
        Escape: (game) => game.press('Escape'),
    };
    for (const [name, leave] of Object.entries(exits)) {
        for (const tab of TABS) {
            const game = openBrowser({ copies: [[LAVA, OLD]] });
            choose(game, tab);
            game.search('lava');
            list(game).scrollTop = 120;
            pick(game, LAVA);
            assert.equal(focused(game).textContent, 'Play');
            list(game).scrollTop = 0; // Chromium loses the position of hidden elements
            leave(game);

            assert.equal(levelScreen(game).hidden, true, name);
            assert.equal(game.browser.hidden, false, name);
            assert.deepEqual(currentTabs(game), [tab], name);
            assert.equal(searchBox(game).value, 'lava', name);
            assert.equal(list(game).scrollTop, 120, name);
            assert.equal(rows(game).length, 1, name);
            assert.equal(game.requests.length, 1, name);
            assert.deepEqual(game.gameKeys, [], name);
        }
    }
});

test('the focus and scroll position stay when a download finishes', () => {
    const game = openBrowser();
    download(game, ICE);
    list(game).scrollTop = 120;
    downloadButton(game, LAVA).focus();

    respond(game, 200, NEW);
    assert.equal(focused(game), downloadButton(game, LAVA));
    assert.equal(list(game).scrollTop, 120);

    download(game, LAVA);
    respond(game, 200, NEW);
    assert.equal(focused(game), levelButton(game, LAVA), 'as its own button is gone');
    assert.equal(list(game).scrollTop, 120);
});

test('the focus and scroll position stay when the index arrives', () => {
    const game = openBrowser({ copies: [[LAVA, OLD]], index: null });
    choose(game, 'Downloaded');
    levelButton(game, LAVA).focus();
    list(game).scrollTop = 120;

    respond(game, 200, indexOf(publish(LAVA, NEW)));

    assert.deepEqual(shown(game), ['Lava Maze by Sam: Update available']);
    assert.equal(focused(game), levelButton(game, LAVA));
    assert.equal(list(game).scrollTop, 120);
});
