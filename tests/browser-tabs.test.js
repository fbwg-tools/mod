// Uses the two tabs, the marks and the downloads of the level browser, on a stand-in for the catalog.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFakeCatalog } from './helpers/fake-catalog.js';
import { createLevel, INDEX_URL, startGame } from './helpers/fake-game.js';

const LAVA = { name: 'Lava Maze', maker: 'Sam', url: 'levels/Sam/Lava%20Maze.json' };
const ICE = { name: 'Ice Cave', maker: 'Alex', url: 'levels/Alex/Ice%20Cave.json' };
const TOWER = { name: 'Tower', maker: 'Kim', url: 'levels/Kim/Tower.json' };

const copyOf = ({ name, maker }, mark = null) => ({ name, maker, mark });

/** Opens a browser on a fake catalog with this state, which has Lava Maze and Ice Cave in its index by default. */
function openBrowser(state = {}) {
    const game = startGame();
    Object.assign(state, { levels: [LAVA, ICE], ...state });
    const catalog = createFakeCatalog(state);
    const opened = []; // the arguments of every call of `openLevel`
    const browser = game.internals.createBrowser(catalog, (menu, level, onBack) =>
        opened.push({ menu, level, onBack }),
    );
    browser.open(game.menu);

    return { game, state, catalog, opened, browser, screen: game.browser, list: game.browser.querySelector('.levels') };
}

const isVisible = (element) => !element.closest('[hidden]');

const rows = ({ screen }) => [...screen.querySelectorAll('.levels .level')].filter(isVisible);

const rowOf = (page, { name }) => rows(page).find((row) => row.querySelector('.name').textContent === name);

const levelButton = (page, level) => rowOf(page, level).querySelector('button:not(.download)');

const downloadButton = (page, level) => rowOf(page, level).querySelector('.download');

/** The levels in the list, as `name by maker: mark`, and then the text of the button next to it. */
const shown = (page) =>
    rows(page).map((row) => {
        const text = (selector) => row.querySelector(`button:not(.download) ${selector}`).textContent;
        const download = row.querySelector('.download');

        return `${text('.name')} by ${text('.maker')}: ${text('.mark')}${download ? `[${download.textContent}]` : ''}`;
    });

const notice = ({ screen }) =>
    [...screen.querySelectorAll('.notice p, .notice button')]
        .filter((element) => isVisible(element) && element.textContent)
        .map((element) => element.textContent)
        .join('|');

const message = ({ screen }) => screen.querySelector('.message').textContent;

const isError = ({ screen }) => screen.querySelector('.message').classList.contains('error');

const searchBox = ({ screen }) => screen.querySelector('input');

const focused = ({ game }) => game.window.document.activeElement;

const currentTabs = ({ screen }) =>
    [...screen.querySelectorAll('.tabs button[aria-pressed="true"]')].map((button) => button.textContent);

const choose = ({ game, screen }, tab) => game.click(screen.querySelector('.tabs'), tab);

const actions = ({ catalog }, name) => catalog.actions.filter(({ action }) => action === name);

function click(button) {
    button.focus();
    button.click();
}

const failedDownload = ({ name, maker }) => ({
    action: 'download',
    level: { name, maker },
    text: `Couldn't download ${name}.`,
    isError: true,
});

// Tabs

test('Custom opens All levels, and the tabs switch between all levels and the copies', () => {
    const page = openBrowser({ copies: [copyOf(ICE)] });
    const tabs = [...page.screen.querySelectorAll('.tabs button')].map((button) => button.textContent);
    assert.deepEqual(tabs, ['All levels', 'Downloaded']);
    assert.deepEqual(currentTabs(page), ['All levels']);
    assert.equal(rows(page).length, 2);

    choose(page, 'Downloaded');
    assert.deepEqual(currentTabs(page), ['Downloaded']);
    assert.deepEqual(shown(page), ['Ice Cave by Alex: ']);

    choose(page, 'All levels');
    assert.deepEqual(currentTabs(page), ['All levels']);
    assert.equal(rows(page).length, 2);
});

test('choosing a tab keeps the search, goes to the top and focuses the search box', () => {
    const page = openBrowser({ copies: [copyOf(ICE), copyOf(LAVA)] });
    page.game.search('ice');

    for (const tab of ['Downloaded', 'All levels']) {
        page.list.scrollTop = 120;
        choose(page, tab);

        assert.equal(searchBox(page).value, 'ice', tab);
        assert.deepEqual(
            rows(page).map((row) => row.querySelector('.name').textContent),
            ['Ice Cave'],
            tab,
        );
        assert.equal(page.list.scrollTop, 0, tab);
        assert.equal(focused(page), searchBox(page), tab);
    }
});

test('choosing a tab leaves a running pick and the message alone', () => {
    const page = openBrowser();
    click(levelButton(page, LAVA));

    choose(page, 'Downloaded');
    assert.equal(message(page), 'Loading Lava Maze...');

    page.game.requests[0].respond(200, JSON.stringify(createLevel()));
    assert.equal(page.game.state, 'level');
});

test('opening again starts on All levels, without the search, scroll position and message', () => {
    const page = openBrowser({ copies: [copyOf(ICE)] });
    choose(page, 'Downloaded');
    page.game.search('ice');
    page.list.scrollTop = 120;
    page.catalog.notify(failedDownload(LAVA));
    page.game.click(page.screen, 'Close');

    page.browser.open(page.game.menu);

    assert.deepEqual(currentTabs(page), ['All levels']);
    assert.equal(searchBox(page).value, '');
    assert.equal(rows(page).length, 2);
    assert.equal(page.list.scrollTop, 0);
    assert.equal(message(page), '');
    assert.equal(actions(page, 'loadIndex').length, 2);
});

// Downloaded

test('Downloaded lists the copies in the order of the catalog, whatever the state of the index', () => {
    for (const index of [
        { levels: null },
        { levels: null, hasFailed: true },
        { levels: [] },
        { levels: [LAVA, ICE, TOWER] },
    ]) {
        const page = openBrowser({ ...index, copies: [copyOf(ICE), copyOf(LAVA)] });
        choose(page, 'Downloaded');

        assert.deepEqual(shown(page), ['Ice Cave by Alex: ', 'Lava Maze by Sam: ']);
        assert.equal(notice(page), '');
    }
});

test('Downloaded says so when there are no copies, whatever is in the search box', () => {
    const page = openBrowser({ levels: null, hasFailed: true });
    choose(page, 'Downloaded');
    assert.equal(notice(page), "You haven't downloaded any levels yet.");

    page.game.search('lava');
    assert.equal(notice(page), "You haven't downloaded any levels yet.");
});

test('Downloaded says so when no copy matches the search', () => {
    const page = openBrowser({ copies: [copyOf(ICE), copyOf(LAVA)] });
    choose(page, 'Downloaded');

    page.game.search('SAM lava');
    assert.deepEqual(shown(page), ['Lava Maze by Sam: ']);

    page.game.search('tower');
    assert.equal(notice(page), 'No levels found.');
});

test('Downloaded says so when the copies cannot be read, and All levels keeps working', () => {
    const page = openBrowser({ copies: null });
    assert.equal(rows(page).length, 2);

    choose(page, 'Downloaded');
    assert.equal(notice(page), "Couldn't read the downloaded levels.");
});

test('the copies are read again on every way into the browser and into a tab', () => {
    const page = openBrowser({ copies: [copyOf(ICE)] });
    const ways = {
        open: () => page.browser.open(page.game.menu),
        reopen: () => page.browser.reopen(page.game.menu),
        Downloaded: () => choose(page, 'Downloaded'),
        'Downloaded again': () => choose(page, 'Downloaded'),
        'All levels': () => choose(page, 'All levels'),
        'back from a level screen': () => {
            click(levelButton(page, ICE));
            page.opened.at(-1).onBack();
        },
        'back from the dialog': () => {
            page.game.click(page.screen, 'Load your own...');
            page.game.click(page.game.dialog, 'Back');
        },
    };
    assert.equal(actions(page, 'readCopies').length, 1);

    for (const [name, enter] of Object.entries(ways)) {
        const before = actions(page, 'readCopies').length;
        enter();

        assert.equal(actions(page, 'readCopies').length, before + 1, name);
    }
});

test('a copy that was added or deleted on disk is right after choosing the tab again', () => {
    const page = openBrowser({ copies: [copyOf(ICE)] });
    choose(page, 'Downloaded');

    page.state.copies = [copyOf(LAVA)];
    choose(page, 'Downloaded');

    assert.deepEqual(shown(page), ['Lava Maze by Sam: ']);
});

// Marks

test('each level shows its mark, and only one without a copy can be downloaded', () => {
    const copies = [copyOf(LAVA), copyOf(ICE, 'outdated'), copyOf(TOWER, 'gone')];
    const page = openBrowser({ levels: [LAVA, ICE, TOWER, { ...LAVA, name: 'New' }], copies });
    assert.deepEqual(shown(page), [
        'Lava Maze by Sam: Downloaded',
        'Ice Cave by Alex: Update available',
        'Tower by Kim: Downloaded',
        'New by Sam: [Download]',
    ]);

    choose(page, 'Downloaded');
    assert.deepEqual(shown(page), [
        'Lava Maze by Sam: ',
        'Ice Cave by Alex: Update available',
        'Tower by Kim: No longer online',
    ]);
});

test('HTML in the name of a copy shows as plain text', () => {
    const html = { name: '<img src=x>', maker: '<b>Sam</b>' };
    const page = openBrowser({ copies: [html] });
    choose(page, 'Downloaded');

    assert.deepEqual(shown(page), ['<img src=x> by <b>Sam</b>: ']);
    assert.equal(page.screen.querySelector('img, b'), null);
});

// Downloading

test('Download downloads the level without starting it, and its mark follows', () => {
    const page = openBrowser();
    click(downloadButton(page, LAVA));
    assert.deepEqual(
        actions(page, 'download').map(({ level }) => level.url),
        [LAVA.url],
    );
    assert.equal(page.game.requests.length, 0);

    page.state.downloading = [LAVA];
    page.catalog.notify();
    assert.deepEqual(shown(page), ['Lava Maze by Sam: [Downloading...]', 'Ice Cave by Alex: [Download]']);

    page.state.downloading = [];
    page.state.copies = [copyOf(LAVA)];
    page.catalog.notify();
    assert.deepEqual(shown(page), ['Lava Maze by Sam: Downloaded', 'Ice Cave by Alex: [Download]']);
    assert.equal(page.game.state, 'menu');
    assert.equal(message(page), '');
});

test('Downloading... ignores clicks and keeps the focus, and its level can still be picked', () => {
    const page = openBrowser();
    click(downloadButton(page, LAVA));
    page.state.downloading = [LAVA];
    page.catalog.notify();

    const button = downloadButton(page, LAVA);
    assert.equal(button.getAttribute('aria-disabled'), 'true');
    assert.equal(button.disabled, false);
    assert.equal(focused(page), button);
    button.click();
    assert.equal(actions(page, 'download').length, 1);

    click(levelButton(page, LAVA));
    assert.equal(message(page), 'Loading Lava Maze...');

    page.state.downloading = [];
    page.catalog.notify(failedDownload(LAVA));
    assert.equal(downloadButton(page, LAVA).getAttribute('aria-disabled'), 'false');
    click(downloadButton(page, LAVA));
    assert.equal(actions(page, 'download').length, 2, 'it can be tried again');
});

test('a failed download shows its message, and the next download clears it', () => {
    const page = openBrowser();
    page.catalog.notify(failedDownload(LAVA));
    assert.equal(message(page), "Couldn't download Lava Maze.");
    assert.equal(isError(page), true);

    page.catalog.notify(failedDownload(ICE));
    assert.equal(message(page), "Couldn't download Ice Cave.");

    click(downloadButton(page, LAVA));
    assert.equal(message(page), '');
});

test('an error that arrives while the download starts stays', () => {
    const page = openBrowser();
    page.catalog.download = (level) => page.catalog.notify(failedDownload(level));

    click(downloadButton(page, LAVA));

    assert.equal(message(page), "Couldn't download Lava Maze.");
});

test('starting a download leaves the message of a running pick alone', () => {
    const page = openBrowser();
    click(levelButton(page, ICE));
    click(downloadButton(page, LAVA));

    assert.equal(message(page), 'Loading Ice Cave...');
});

test('the result of a download shows only while the browser is showing, but its mark does change', () => {
    const page = openBrowser();
    page.game.click(page.screen, 'Load your own...');
    page.state.copies = [copyOf(ICE)];
    page.catalog.notify(failedDownload(LAVA));
    page.game.click(page.game.dialog, 'Back');

    assert.equal(message(page), '');
    assert.deepEqual(shown(page), ['Lava Maze by Sam: [Download]', 'Ice Cave by Alex: Downloaded']);
});

test('the result of a refresh gives no message in the browser', () => {
    const page = openBrowser({ copies: [copyOf(LAVA)] });
    page.catalog.notify({ action: 'refresh', level: LAVA, text: 'This level is up to date.', isError: false });

    assert.equal(message(page), '');
});

// Focus and scroll position

test('a change keeps the scroll position, and the focus on the same button, in both tabs', () => {
    const changes = {
        mark: (page) => {
            page.state.copies = [copyOf(ICE, 'outdated')];
        },
        'a level before it': (page) => {
            page.state.levels = [TOWER, LAVA, ICE];
            page.state.copies = [copyOf(TOWER), copyOf(ICE)];
        },
    };
    const buttons = {
        'All levels': [(page) => levelButton(page, LAVA), (page) => downloadButton(page, LAVA), searchBox],
        Downloaded: [(page) => levelButton(page, ICE), searchBox],
    };

    for (const [name, change] of Object.entries(changes)) {
        for (const [tab, targets] of Object.entries(buttons)) {
            for (const target of targets) {
                const page = openBrowser({ copies: [copyOf(ICE)] });
                choose(page, tab);
                target(page).focus();
                page.list.scrollTop = 120;

                change(page);
                page.catalog.notify();

                assert.equal(focused(page), target(page), `${name} in ${tab}`);
                assert.equal(page.list.scrollTop, 120, `${name} in ${tab}`);
            }
        }
    }
});

test('a change puts back the focus without scrolling to it', () => {
    const page = openBrowser();
    levelButton(page, LAVA).focus();
    const options = [];
    const { prototype } = page.game.window.HTMLElement;
    const realFocus = prototype.focus;
    prototype.focus = function (option) {
        options.push(option && option.preventScroll);
        return realFocus.call(this, option);
    };

    page.state.levels = [TOWER, LAVA];
    page.catalog.notify();

    assert.deepEqual(options, [true]);
});

test('a press that started before a change still clicks, as the button stays in the page', () => {
    const page = openBrowser();
    const button = downloadButton(page, ICE);

    page.state.copies = [copyOf(LAVA)];
    page.catalog.notify();

    assert.equal(downloadButton(page, ICE), button);
});

test('when Download disappears the focus goes to its level, and when the level does, to the search box', () => {
    const page = openBrowser();
    downloadButton(page, LAVA).focus();

    page.state.copies = [copyOf(LAVA)];
    page.catalog.notify();
    assert.equal(focused(page), levelButton(page, LAVA));

    page.state.levels = [ICE];
    page.catalog.notify();
    assert.equal(focused(page), searchBox(page));
});

test('the focus goes to the search box when the last level or Try again disappears', () => {
    const last = openBrowser({ copies: [copyOf(LAVA)] });
    choose(last, 'Downloaded');
    levelButton(last, LAVA).focus();
    last.state.copies = [];
    last.catalog.notify();
    assert.equal(focused(last), searchBox(last));

    const failed = openBrowser({ levels: null, hasFailed: true });
    failed.screen.querySelector('.notice button').focus();
    failed.state.hasFailed = false;
    failed.catalog.notify();
    assert.equal(focused(failed), searchBox(failed));
});

test('a level that is in the index again is requested from its new address', () => {
    const page = openBrowser();
    page.state.levels = [{ ...LAVA, url: 'moved.json' }, ICE];
    page.catalog.notify();

    click(levelButton(page, LAVA));

    assert.equal(page.game.requests[0].url, new URL('moved.json', INDEX_URL).href);
});

// Picking

test('picking a level with a copy opens its level screen in both tabs, without a request', () => {
    for (const tab of ['All levels', 'Downloaded']) {
        const page = openBrowser({ copies: [copyOf(LAVA, 'outdated')] });
        choose(page, tab);
        click(levelButton(page, LAVA));

        assert.equal(page.opened.length, 1, tab);
        assert.equal(page.opened[0].menu, page.game.menu, tab);
        assert.equal(page.opened[0].level.name, 'Lava Maze', tab);
        assert.equal(page.opened[0].level.maker, 'Sam', tab);
        assert.equal(page.screen.hidden, true, tab);
        assert.equal(page.game.requests.length, 0, tab);
    }
});

test('the browser comes back from a level screen on the same tab, search and scroll position', () => {
    const page = openBrowser({ copies: [copyOf(ICE), copyOf(LAVA)] });
    choose(page, 'Downloaded');
    page.game.search('a');
    page.list.scrollTop = 120;
    click(levelButton(page, LAVA));
    page.list.scrollTop = 0; // Chromium loses the position of hidden elements

    page.state.copies = [copyOf(ICE)];
    page.catalog.notify();
    page.opened[0].onBack();

    assert.equal(page.screen.hidden, false);
    assert.deepEqual(currentTabs(page), ['Downloaded']);
    assert.equal(searchBox(page).value, 'a');
    assert.deepEqual(shown(page), ['Ice Cave by Alex: ']);
    assert.equal(page.list.scrollTop, 120);
    assert.equal(focused(page), searchBox(page));
    assert.equal(actions(page, 'loadIndex').length, 1);
});

test('opening a level screen cancels a pick that is loading', () => {
    const page = openBrowser({ copies: [copyOf(ICE)] });
    click(levelButton(page, LAVA));
    click(levelButton(page, ICE));

    page.game.requests[0].respond(200, JSON.stringify(createLevel()));

    assert.deepEqual(page.game.started, []);
    assert.deepEqual(actions(page, 'save'), []);
});

test('a picked level starts, and its exact bytes are saved', () => {
    const page = openBrowser();
    const bytes = new TextEncoder().encode(`\uFEFF${JSON.stringify({ ...createLevel(), note: 'é' })}\r\n`);
    click(levelButton(page, LAVA));
    page.game.requests[0].respond(200, bytes);

    assert.equal(page.game.state, 'level');
    const saves = actions(page, 'save');
    assert.deepEqual(
        saves.map(({ level }) => level.name),
        ['Lava Maze'],
    );
    assert.deepEqual([...saves[0].bytes], [...bytes]);

    page.state.copies = [copyOf(LAVA)];
    page.browser.reopen(page.game.menu);
    assert.equal(message(page), '');
    assert.deepEqual(shown(page), ['Lava Maze by Sam: Downloaded', 'Ice Cave by Alex: [Download]']);
});

test('a picked level that cannot be played is not saved', () => {
    const page = openBrowser();
    click(levelButton(page, LAVA));
    page.game.requests[0].respond(200, '{}');

    assert.equal(message(page), 'This is not a level: layers or tilesets are missing');
    assert.deepEqual(actions(page, 'save'), []);
});

test('a picked level that cannot be saved starts, and the browser says so once it is back', () => {
    const page = openBrowser({ canSave: false });
    click(levelButton(page, LAVA));
    page.game.requests[0].respond(200, JSON.stringify(createLevel()));
    assert.equal(page.game.state, 'level');

    page.catalog.notify(failedDownload(ICE)); // belongs to a screen that the player left
    page.browser.reopen(page.game.menu);
    assert.equal(message(page), "Couldn't save Lava Maze.");
    assert.equal(isError(page), true);

    page.game.click(page.screen, 'Load your own...');
    page.game.click(page.game.dialog, 'Back');
    assert.equal(message(page), '');
});
