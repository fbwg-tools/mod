// Uses the two tabs, the marks and the downloads of the level browser, on a real catalog and store.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    choose,
    click,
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
    isError,
    LAVA,
    levelButton,
    list,
    message,
    NEW,
    notice,
    OLD,
    openBrowser,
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
import { INDEX_URL, startGame } from './helpers/fake-game.js';

const CAVE = { ...ICE, name: 'A Cave' }; // the first in both tabs

/** Opens a browser on a catalog that the test can use too, with this store or else the real one. */
function openOnCatalog({ copies = [], store = undefined } = {}) {
    const game = startGame();
    copies.forEach((level) => writeCopy(game, level, OLD));
    const catalog = game.internals.createCatalog(store ?? game.internals.createStore());
    const browser = game.internals.createBrowser(catalog, () => {});
    browser.open(game.menu);

    return { game, catalog };
}

// Tabs

test('Custom opens All levels, and the tabs switch between all levels and the copies', () => {
    const game = openBrowser({ copies: [[ICE, OLD]] });
    const tabs = [...game.browser.querySelectorAll('.tabs button')].map((button) => button.textContent);
    assert.deepEqual(tabs, ['All levels', 'Downloaded']);
    assert.deepEqual(currentTabs(game), ['All levels']);
    assert.equal(rows(game).length, 2);

    choose(game, 'Downloaded');
    assert.deepEqual(currentTabs(game), ['Downloaded']);
    assert.deepEqual(shown(game), ['Ice Cave by Alex: ']);

    choose(game, 'All levels');
    assert.deepEqual(currentTabs(game), ['All levels']);
    assert.equal(rows(game).length, 2);
});

test('choosing a tab goes to the top and focuses the search box', () => {
    const game = openBrowser({ copies: [[ICE, OLD]] });

    for (const tab of ['Downloaded', 'All levels']) {
        list(game).scrollTop = 120;
        choose(game, tab);

        assert.equal(list(game).scrollTop, 0, tab);
        assert.equal(focused(game), searchBox(game), tab);
    }
});

test('choosing a tab leaves a running pick and the message alone', () => {
    const game = openBrowser();
    pick(game, LAVA);

    choose(game, 'Downloaded');
    assert.equal(message(game), 'Loading Lava Maze...');

    respond(game, 200, NEW);
    assert.equal(game.state, 'level');
});

// Downloaded

test('Downloaded lists the copies, also when there are no levels in the index', () => {
    const game = openBrowser({ index: [], copies: [[LAVA, OLD]] });
    assert.equal(notice(game), 'There are no levels yet.');

    choose(game, 'Downloaded');

    assert.deepEqual(shown(game), ['Lava Maze by Sam: No longer online']);
    assert.equal(notice(game), '');
});

test('Downloaded says that there are no copies without Try again, also after the index failed', () => {
    const game = openBrowser({ index: null });
    game.requests[0].fail();

    choose(game, 'Downloaded');
    assert.equal(notice(game), "You haven't downloaded any levels yet.");

    game.search('lava');
    assert.equal(notice(game), "You haven't downloaded any levels yet.");
});

test('Downloaded says so when the folder cannot be read, and All levels keeps working', () => {
    const game = openBrowser({ nodeModules: { fs: failingFs('readdirSync') } });
    assert.equal(rows(game).length, 2);

    choose(game, 'Downloaded');
    assert.equal(notice(game), "Couldn't read the downloaded levels.");
});

test('the copies are read again on every way into the browser and into a tab', () => {
    const ways = {
        Custom(game) {
            game.click(game.browser, 'Close');
            game.clickCustom();
            respond(game, 200, indexOf(LAVA, ICE, TOWER));
        },
        'after a level'(game) {
            pick(game, LAVA);
            clickLevel(game, 'Play');
            writeCopy(game, TOWER, OLD);
            game.leaveLevel();
        },
        Downloaded: (game) => choose(game, 'Downloaded'),
        'All levels': (game) => choose(game, 'All levels'),
        'back from a level screen'(game) {
            pick(game, LAVA);
            clickLevel(game, 'Back');
        },
        'back from the dialog'(game) {
            game.click(game.browser, 'Load your own...');
            game.click(game.dialog, 'Back');
        },
    };

    for (const [name, enter] of Object.entries(ways)) {
        const game = openBrowser({ index: [LAVA, ICE, TOWER], copies: [[LAVA, OLD]] });
        writeCopy(game, TOWER, OLD);
        enter(game);

        assert.match(shown(game).at(-1), /^Tower by Kim: (Downloaded)?$/, name);
    }
});

// Marks

test('each level shows its mark, and only one without a copy can be downloaded', () => {
    const levels = [publish(LAVA, OLD), publish(ICE, NEW), TOWER];
    const game = openBrowser({
        index: [...levels, { ...LAVA, name: 'New' }],
        copies: levels.map((level) => [level, OLD]),
    });
    pick(game, TOWER);
    clickLevel(game, 'Refresh level');
    respond(game, 404, 'text');
    clickLevel(game, 'Back');
    assert.deepEqual(shown(game), [
        'Lava Maze by Sam: Downloaded',
        'Ice Cave by Alex: Update available',
        'Tower by Kim: Downloaded',
        'New by Sam: [Download]',
    ]);

    choose(game, 'Downloaded');
    assert.deepEqual(shown(game), [
        'Ice Cave by Alex: Update available',
        'Lava Maze by Sam: ',
        'Tower by Kim: No longer online',
    ]);
});

test('HTML in the name of a copy shows as plain text', () => {
    const html = { name: '<img src=x>', maker: '<b>Sam</b>', hash: null };
    const { game } = openOnCatalog({ store: { list: () => [html] } }); // as the real one allows no such names
    choose(game, 'Downloaded');

    assert.deepEqual(shown(game), ['<img src=x> by <b>Sam</b>: ']);
    assert.equal(game.browser.querySelector('img, b'), null);
});

// Downloading

test('Downloading... ignores clicks and keeps the focus, and its level can still be picked', () => {
    const game = openBrowser();
    download(game, LAVA);

    const button = downloadButton(game, LAVA);
    assert.equal(button.textContent, 'Downloading...');
    assert.equal(button.getAttribute('aria-disabled'), 'true');
    assert.equal(button.disabled, false);
    assert.equal(focused(game), button);
    button.click();
    assert.equal(requested(game).length, 1);

    pick(game, LAVA);
    assert.equal(message(game), 'Loading Lava Maze...');

    game.requests[1].fail();
    assert.equal(downloadButton(game, LAVA).getAttribute('aria-disabled'), 'false');
    download(game, LAVA);
    assert.equal(requested(game).length, 3, 'it can be tried again');
});

test('the message of a failed download replaces the last one, and the next download clears it', () => {
    const game = openBrowser();
    for (const level of [LAVA, ICE]) {
        download(game, level);
    }
    game.requests[1].fail();
    assert.equal(message(game), "Couldn't download Lava Maze.");
    game.requests[2].fail();
    assert.equal(message(game), "Couldn't download Ice Cave.");
    assert.equal(isError(game), true);

    download(game, LAVA);
    assert.equal(message(game), '');
});

test('a click on Downloading... leaves the message of another level alone', () => {
    const game = openBrowser();
    download(game, LAVA);
    download(game, ICE);
    game.requests[1].fail();

    click(downloadButton(game, ICE));

    assert.equal(message(game), "Couldn't download Lava Maze.");
});

test('an error that arrives while the download starts stays', () => {
    const game = openBrowser({ index: [{ ...LAVA, url: 'https://[' }] });

    download(game, LAVA);

    assert.equal(message(game), "Couldn't download Lava Maze.");
    assert.equal(downloadButton(game, LAVA).textContent, 'Download');
});

test('starting a download leaves the message of a running pick alone', () => {
    const game = openBrowser();
    pick(game, ICE);
    download(game, LAVA);

    assert.equal(message(game), 'Loading Ice Cave...');
});

test('the result of a download shows only while the browser is showing, but its mark does change', () => {
    const game = openBrowser();
    download(game, LAVA);
    download(game, ICE);
    game.click(game.browser, 'Load your own...');
    game.requests[2].respond(200, NEW);
    game.requests[1].fail();
    game.click(game.dialog, 'Back');

    assert.equal(message(game), '');
    assert.deepEqual(shown(game), ['Lava Maze by Sam: [Download]', 'Ice Cave by Alex: Downloaded']);
});

// Focus and scroll position

test('a change keeps the scroll position, and the focus on the same button, in both tabs', () => {
    const buttons = {
        'All levels': [
            (game) => levelButton(game, LAVA),
            (game) => levelButton(game, TOWER),
            (game) => downloadButton(game, TOWER),
            searchBox,
        ],
        Downloaded: [(game) => levelButton(game, LAVA), searchBox],
    };

    for (const [tab, targets] of Object.entries(buttons)) {
        for (const target of targets) {
            const game = openBrowser({ index: [CAVE, LAVA, TOWER], copies: [[LAVA, OLD]] });
            download(game, CAVE);
            choose(game, tab);
            target(game).focus();
            list(game).scrollTop = 120;

            respond(game, 200, NEW); // in Downloaded, this adds a level before the other

            assert.match(shown(game)[0], /^A Cave by Alex: (Downloaded)?$/);
            assert.equal(focused(game), target(game), tab);
            assert.equal(list(game).scrollTop, 120, tab);
        }
    }
});

test('a change puts back the focus without scrolling to it', () => {
    const game = openBrowser({ index: [CAVE, LAVA], copies: [[LAVA, OLD]] });
    download(game, CAVE);
    choose(game, 'Downloaded');
    levelButton(game, LAVA).focus();
    const options = [];
    const { prototype } = game.window.HTMLElement;
    const realFocus = prototype.focus;
    prototype.focus = function (option) {
        options.push(option && option.preventScroll);
        return realFocus.call(this, option);
    };

    respond(game, 200, NEW);

    assert.deepEqual(options, [true]);
});

test('a press that started before a change still clicks, as the button stays in the page', () => {
    const game = openBrowser();
    download(game, LAVA);
    const button = downloadButton(game, ICE);

    respond(game, 200, NEW);

    assert.equal(downloadButton(game, ICE), button);
});

test('the focus goes to the search box when the level or Try again that had it disappears', () => {
    const last = openOnCatalog({ copies: [LAVA, ICE] });
    choose(last.game, 'Downloaded');
    for (const level of [LAVA, ICE]) {
        levelButton(last.game, level).focus();
        deleteCopy(last.game, level);
        last.catalog.readCopies();
        assert.equal(focused(last.game), searchBox(last.game), level.name);
    }

    const failed = openOnCatalog();
    failed.game.requests[0].fail();
    failed.game.browser.querySelector('.notice button').focus();
    failed.catalog.loadIndex();
    assert.equal(focused(failed.game), searchBox(failed.game));
});

test('a level that is in the index again is requested from its new address', () => {
    const { game, catalog } = openOnCatalog();
    respond(game, 200, indexOf(LAVA));
    catalog.loadIndex();
    respond(game, 200, indexOf({ ...LAVA, url: 'moved.json' }));

    pick(game, LAVA);

    assert.equal(game.requests.at(-1).url, new URL('moved.json', INDEX_URL).href);
});

// Picking

test('a change behind the level screen shows when the browser comes back, and its scroll position stays', () => {
    const game = openBrowser({ index: [CAVE, LAVA], copies: [[LAVA, OLD]] });
    download(game, CAVE);
    choose(game, 'Downloaded');
    list(game).scrollTop = 120;
    pick(game, LAVA);
    list(game).scrollTop = 0; // Chromium loses the position of hidden elements

    respond(game, 200, NEW);
    clickLevel(game, 'Back');

    assert.deepEqual(shown(game), ['A Cave by Alex: ', 'Lava Maze by Sam: ']);
    assert.equal(list(game).scrollTop, 120);
    assert.equal(focused(game), searchBox(game));
});

test('opening a level screen cancels a pick that is loading', () => {
    const game = openBrowser({ copies: [[ICE, OLD]] });
    pick(game, LAVA);
    pick(game, ICE);

    respond(game, 200, NEW);

    assert.deepEqual(game.started, []);
    assert.deepEqual(filesIn(game), ['Alex/', 'Alex/Ice Cave.json']);
    clickLevel(game, 'Back');
    assert.equal(message(game), '');
});

test('that a picked level was not saved shows once the browser is back, and no longer after leaving it', () => {
    const game = openBrowser({ nodeModules: { fs: failingFs('renameSync') } });
    download(game, ICE);
    pick(game, LAVA);
    respond(game, 200, NEW);
    assert.equal(game.state, 'level');

    game.requests[1].fail(); // belongs to a screen that the player left
    game.leaveLevel();
    assert.equal(message(game), "Couldn't save Lava Maze.");
    assert.equal(isError(game), true);

    game.click(game.browser, 'Load your own...');
    game.click(game.dialog, 'Back');
    assert.equal(message(game), '');
});
