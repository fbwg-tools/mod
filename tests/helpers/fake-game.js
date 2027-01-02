// A stand-in for the game and the endpoint of the levels site, in jsdom. It behaves like the real
// games where the loader depends on it, as checked in `init.js` of Elements and Fairy Tales.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';

export const INDEX_URL = 'https://fbwg-tools.github.io/levels/api/v1/levels.json';

const INTERNALS = [
    'request',
    'decode',
    'parseIndex',
    'isAllowedName',
    'levelKey',
    'createStore',
    'createCatalog',
    'createLevelScreen',
    'createBrowser',
];

const LOADER = exposeInternals(
    fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'custom-level-loader.js'), 'utf8'),
);

const temporaryFolders = [];
process.on('exit', () => temporaryFolders.forEach((folder) => fs.rmSync(folder, { recursive: true, force: true })));

/** Makes the loader put its internal functions on the window, as it exposes nothing itself. */
function exposeInternals(loader) {
    const end = loader.lastIndexOf('})();');
    if (end === -1) throw new Error('The loader does not end with })();');

    return `${loader.slice(0, end)}window.loaderInternals = { ${INTERNALS.join(', ')} };\n${loader.slice(end)}`;
}

function createTemporaryFolder() {
    const folder = fs.mkdtempSync(path.join(tmpdir(), 'fbwg-mod-'));
    temporaryFolders.push(folder);

    return folder;
}

/** Gives the page the modules of Node, as both games do. */
function installNode(window, appData, nodeModules) {
    const modules = { fs, path, crypto, process: { env: { APPDATA: appData }, pid: process.pid }, ...nodeModules };
    window.nodeRequire = (name) => {
        if (!Object.hasOwn(modules, name)) throw new Error(`Cannot find module '${name}'`);

        return modules[name];
    };
}

/** A minimal level that `parseLevel` accepts, with an object property `id: 7` in `layers[2].objects[0]`. */
export function createLevel() {
    return {
        layers: [
            { name: 'Ground', data: [0] },
            { name: 'Chars', objects: [1, 2, 3, 4].map((gid) => ({ gid })) },
            { name: 'Objects', objects: [{ properties: { id: 7 } }] },
        ],
        tilesets: [{ firstgid: 1, source: '../Chars.json' }],
    };
}

/**
 * Puts a fake `XMLHttpRequest` and blob URLs on the window.
 *
 * Web requests wait for the test to answer them, blob URLs answer by themselves, and anything else
 * fails, as there are no game files.
 */
function installNetwork(window) {
    const blobs = new Map();
    const requests = [];
    const running = new Map(); // from each unanswered web request to when it is due, and its timeout handler
    let blobCount = 0;
    let now = 0; // milliseconds, only moved by `wait`

    window.URL.createObjectURL = (blob) => {
        blobCount += 1;
        const url = `blob:fake-${blobCount}`;
        blobs.set(url, blob);

        return url;
    };
    window.URL.revokeObjectURL = (url) => {
        blobs.delete(url);
    };

    window.XMLHttpRequest = class {
        timeout = 0;
        status = 0;
        responseType = '';
        onload = null;
        onerror = null;
        ontimeout = null;
        #url;
        #blob;
        #body = null; // the bytes of the answer, if any
        #request = null; // the unanswered request, if any

        get response() {
            if (this.responseType !== 'arraybuffer') return this.responseText;

            return this.#body && new window.Uint8Array(this.#body).buffer;
        }

        get responseText() {
            if (this.responseType !== '' && this.responseType !== 'text') {
                throw new window.DOMException('The answer is not text', 'InvalidStateError');
            }

            return new TextDecoder().decode(this.#body ?? new Uint8Array());
        }

        open(method, url) {
            this.abort();
            this.#url = new URL(url, window.document.baseURI).href;
            this.#blob = blobs.get(this.#url); // looked up here, so revoking the URL later does no harm
        }

        send() {
            const request = {
                url: this.#url,
                respond: (status, body) => this.#finish(request, 'load', status, body),
                fail: () => this.#finish(request, 'error'),
            };
            this.#request = request;

            if (/^https?:/.test(request.url)) {
                const sentAt = now;
                running.set(request, {
                    dueAt: () => (this.timeout > 0 ? sentAt + this.timeout : Infinity),
                    expire: () => this.#finish(request, 'timeout'),
                });
                requests.push(request);
            } else if (this.#blob) {
                const reader = new window.FileReader();
                reader.onload = () => request.respond(200, reader.result);
                reader.readAsText(this.#blob);
            } else {
                setTimeout(request.fail);
            }
        }

        abort() {
            running.delete(this.#request);
            this.#request = null;
            this.status = 0;
            this.#body = null;
        }

        #finish(request, type, status = 0, body = null) {
            if (this.#request !== request) return;

            running.delete(request);
            this.#request = null;
            this.status = status;
            this.#body = typeof body === 'string' ? new TextEncoder().encode(body) : body;
            this[`on${type}`]?.({ type, target: this });
        }
    };

    return {
        requests,
        wait(seconds) {
            const end = now + seconds * 1000;

            // One at a time and in order, as a handler can cancel requests or start new ones
            for (;;) {
                const [next] = [...running.values()].sort((a, b) => a.dueAt() - b.dueAt());
                if (!next || next.dueAt() > end) break;

                now = Math.max(now, next.dueAt());
                next.expire();
            }
            now = end;
        },
    };
}

/**
 * Loads the loader into a new page, and shows the main menu.
 *
 * @param {object} [options]
 * @param {boolean} [options.propertiesAsList] true for Fairy Tales, which reads object properties as a
 *     list, and false for Elements
 * @param {string} [options.appData] the folder in `APPDATA`, by default a new temporary folder that is
 *     deleted when the process exits. Pass the one of an earlier game to load the mod again
 * @param {object | null} [options.nodeModules] modules by name, which `nodeRequire` gives instead of the
 *     real ones. Without `nodeRequire` if `null`
 * @returns {object} the page and the game, with the members below and:
 *     - `started`: the data of every level that started, such as its `filename`, in order
 *     - `requests`: every web request that was sent, in order. Each has its `url`, and is answered with
 *       `respond(status, body)` or `fail()`, where `body` is a text or a `Uint8Array`
 *     - `gameKeys`: the key of every `keydown`, `keyup` and `keypress` that reached the game, in order
 *     - `appData`: the folder in `APPDATA`
 *     - `menu`: the current main menu, or the last one while a level is running
 *     - `internals`: the functions of the loader in `INTERNALS`. What they return was made in the page, so
 *       its prototypes differ from those of the test: `assert.deepEqual` needs a `structuredClone`, and
 *       `assert.throws` needs a pattern or `window.Error` instead of `Error`
 *     - `wait(seconds)`: moves the clock of the requests, which makes the overdue ones time out
 */
export function startGame({ propertiesAsList = false, appData = createTemporaryFolder(), nodeModules = {} } = {}) {
    const { window } = new JSDOM('<body></body>', { runScripts: 'outside-only', url: 'file:///game/index.html' });
    const { document } = window;
    const { requests, wait } = installNetwork(window);
    window.TextDecoder = TextDecoder; // jsdom has none
    if (nodeModules) {
        installNode(window, appData, nodeModules);
    }
    const started = [];
    const gameKeys = [];
    let current = null; // name of the current state
    let menu = null;

    const game = {
        realWidth: 1280,
        realHeight: 720,
        lang: { locale: (key) => key },
        cache: { getJSON: () => ({ tiles: propertiesAsList ? [] : {} }) },
        progress: { get: () => [{ id: 'temple' }] },
        state: {
            fading: false,
            fade(name, clearWorld, clearCache, data) {
                if (this.fading) return;

                this.fading = true;
                current = name;
                if (name === 'level') {
                    started.push(data);
                }
                if (name === 'menu') {
                    menu = new Menu();
                    menu.afterAddContent();
                    menu.layoutContent();
                }
                this.fading = false;
            },
        },
    };

    class Menu {
        game = game;
        root = {
            children: [],
            addChild(child) {
                this.children.push(child);
            },
        };

        afterAddContent() {}

        layoutContent() {}

        skipToLevel(level) {
            this.game.state.fade('level', true, false, level);
        }
    }

    class StoneButton {
        sprite = { width: 200 };

        constructor(game, x, y, label, onClick) {
            Object.assign(this, { x, y, label, onClick });
        }
    }

    const modules = { init: undefined, 'States/Menu/Menu': Menu, 'States/Common/StoneButton': StoneButton };
    window.requirejs = (names, callback) => callback(...names.map((name) => modules[name]));
    window.eval(LOADER);
    const internals = window.loaderInternals;
    delete window.loaderInternals;

    for (const type of ['keydown', 'keyup', 'keypress']) {
        window.addEventListener(type, (event) => gameKeys.push(event.key));
    }
    game.state.fade('menu', true, false);

    // Browsers take the focus away from an element that gets hidden, jsdom doesn't
    const focused = () => {
        const element = document.activeElement;

        return !element || element.closest('[hidden]') ? document.body : element;
    };

    return {
        window,
        started,
        requests,
        gameKeys,
        appData,
        internals,
        wait,

        get menu() {
            return menu;
        },

        get state() {
            return current;
        },

        get browser() {
            return document.getElementById('custom-level-browser');
        },

        get dialog() {
            return document.getElementById('custom-level-dialog');
        },

        /** Clicks the Custom button of the current menu. */
        clickCustom() {
            if (current !== 'menu') throw new Error(`There is no Custom button in the state ${current}`);

            menu.root.children.find(({ label }) => label === 'Custom').onClick();
        },

        /** Does what the game does on both finish and quit. */
        leaveLevel() {
            if (current !== 'level') throw new Error(`There is no level to leave in the state ${current}`);

            game.state.fade('levelMenu', true, false, game.currentTemple);
        },

        /** Does what the game does on retry: starts the same level again. */
        retryLevel() {
            if (current !== 'level') throw new Error(`There is no level to retry in the state ${current}`);

            game.state.fade('level', true, false, started.at(-1));
        },

        /** Plays and leaves one of the game's own levels, and goes back to the main menu. */
        playGameLevel() {
            menu.skipToLevel({ id: 1, filename: 'level-1.json', time: 60 });
            this.leaveLevel();
            game.state.fade('menu', true, false);
        },

        /** Requests the custom level as the game does, and returns the parsed answer. */
        async loadedLevel() {
            const text = await new Promise((resolve, reject) => {
                const request = new window.XMLHttpRequest();
                request.open('GET', 'data/custom-level.json?v=dev-no-cache', true);
                request.onload = () => resolve(request.responseText);
                request.onerror = () => reject(new Error('The game could not load data/custom-level.json'));
                request.send();
            });

            return JSON.parse(text);
        },

        /** Focuses and clicks the visible button in `screen` with exactly this text. */
        click(screen, text) {
            const buttons = [...screen.querySelectorAll('button')].filter(
                (button) => button.textContent.trim() === text && !button.closest('[hidden]'),
            );
            if (buttons.length !== 1) throw new Error(`Found ${buttons.length} visible buttons with the text ${text}`);

            buttons[0].focus();
            buttons[0].click();
        },

        /** Sets the search box of the browser, and fires `input`. */
        search(text) {
            const input = this.browser.querySelector('input');
            input.value = text;
            input.dispatchEvent(new window.Event('input', { bubbles: true }));
        },

        /** Fires `keydown` and `keyup` on the focused element, or else on the body. */
        press(key) {
            for (const type of ['keydown', 'keyup']) {
                focused().dispatchEvent(new window.KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
            }
        },
    };
}
