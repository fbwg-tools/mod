// Custom level loader for Fireboy & Watergirl: Elements and Fairy Tales.
// Adds a "Custom" button to the main menu that plays a level from the levels site, pasted JSON or a file.
// The games ship with Electron 3 (Chromium 66), so avoid newer syntax such as `?.` and `??`.
(function () {
    const INDEX_URL = 'https://fbwg-tools.github.io/levels/api/v1/levels.json'; // lists the levels on the site
    const REQUEST_TIMEOUT = 15000; // milliseconds
    const FILENAME = 'custom-level.json'; // not a real file, requests for it are answered with the loaded level
    const TIME_GOAL = 300; // seconds to beat for the time objective, levels don't store their own

    let loaded = null; // the last loaded level: its blob URL in `url`, and whether it came from the browser in `fromBrowser`
    let playing = null; // `loaded` while that level is running
    let returning = false; // whether the browser has to open on the next main menu

    // Send the game's request for the custom level to our JSON instead. The game adds `?v=dev-no-cache` to it.
    const realOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        if (loaded && String(url).split('?')[0] === `data/${FILENAME}`) {
            url = loaded.url;
        }
        return realOpen.call(this, method, url, ...(rest.length ? rest : [true]));
    };

    // Calls `onDone` with the bytes of the answer as a Uint8Array, or `onFail` with the status, which is 0 on a
    // network error or timeout. Returns a function that cancels the request, after which neither is called.
    function request(url, onDone, onFail) {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url);
        xhr.responseType = 'arraybuffer';
        xhr.timeout = REQUEST_TIMEOUT;
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                onDone(new Uint8Array(xhr.response));
            } else {
                onFail(xhr.status);
            }
        };
        xhr.onerror = () => onFail(0);
        xhr.ontimeout = () => onFail(0);
        xhr.send();

        return () => xhr.abort();
    }

    // Returns the text of UTF-8 bytes, without a byte order mark
    function decode(bytes) {
        return new TextDecoder().decode(bytes);
    }

    // Tiled used to save properties as an object and now saves a list.
    // Elements only reads the former, Fairy Tales only the latter.
    function convertProperties(properties, asList) {
        if (Array.isArray(properties) === asList) return properties;
        if (asList) return Object.keys(properties).map((name) => ({ name, value: properties[name] }));

        const object = {};
        properties.forEach((p) => {
            object[p.name] = p.value;
        });
        return object;
    }

    // A hint is a text and the area that triggers it, linked by an id. The game crashes on
    // incomplete ones, so leave those out.
    function completeHints(objects) {
        const id = (o) => (o.properties ? convertProperties(o.properties, false).id : undefined);
        const isText = (o) => Boolean(o.text) || o.type === 'decal';
        return objects.filter(
            (o) => id(o) !== undefined && objects.some((other) => id(other) === id(o) && isText(other) !== isText(o)),
        );
    }

    // Parse a level and check for everything the game would otherwise crash on
    function parseLevel(text, asList) {
        let map;
        try {
            map = JSON.parse(text);
        } catch (e) {
            throw new Error('Not valid JSON: ' + e.message);
        }
        if (!map || !Array.isArray(map.layers) || !Array.isArray(map.tilesets)) {
            throw new Error('This is not a level: layers or tilesets are missing');
        }

        const layer = (name) => {
            const found = map.layers.find((l) => l.name === name);
            if (!found) throw new Error('Missing layer: ' + name);
            return found;
        };
        if (!Array.isArray(layer('Ground').data)) {
            throw new Error('The Ground layer must be saved as CSV, on a map that is not infinite');
        }
        for (const name of ['Chars', 'Objects']) {
            if (!Array.isArray(layer(name).objects)) throw new Error(name + ' must be an object layer');
        }

        const chars = map.tilesets.find((t) => /(^|[/\\])Chars\.json$/.test(t.source));
        if (!chars) throw new Error('Missing tileset: Chars.json');
        ['Fireboy', 'Watergirl', 'Fireboy door', 'Watergirl door'].forEach((name, id) => {
            if (!layer('Chars').objects.some((o) => o.gid === chars.firstgid + id)) {
                throw new Error('The level has no ' + name);
            }
        });

        for (const l of map.layers) {
            if (/^Tutorial/.test(l.name) && l.objects) {
                l.objects = completeHints(l.objects);
            }
            for (const o of l.objects || []) {
                if (o.properties) {
                    o.properties = convertProperties(o.properties, asList);
                }
            }
        }
        return map;
    }

    function play(menu, text, fromBrowser) {
        const game = menu.game;
        // The game's own tilesets are in the same format as its levels
        const asList = Array.isArray(game.cache.getJSON('Objects').tiles);
        const map = parseLevel(text, asList);

        if (loaded) {
            URL.revokeObjectURL(loaded.url);
        }
        loaded = { url: URL.createObjectURL(new Blob([JSON.stringify(map)])), fromBrowser };

        // The level takes its looks from the current temple, which is unset until one is visited
        if (!game.currentTemple) {
            game.currentTemple = game.progress.get('temples')[0];
        }
        if (game.menuMusic) {
            game.menuMusic.fadeOut(500);
            game.menuMusic.onFadeComplete.addOnce((music) => music.stop());
        }
        menu.skipToLevel({ id: 'custom', filename: FILENAME, time: TIME_GOAL });
    }

    // Fairy Tales marks texts it has no translation for, such as the hints in custom levels
    function patchTranslations(lang) {
        const realLocale = lang.locale;
        lang.locale = (text) => {
            const translated = realLocale(text);
            return playing ? translated.replace('|no-locale', '') : translated;
        };
    }

    // Finishing or quitting goes to the temple's level select, send custom levels to the main menu
    function patchFade(state) {
        const realFade = state.fade;
        state.fade = function (name, clearWorld, clearCache, data) {
            if (this.fading) return;
            if (name === 'levelMenu' && playing) {
                returning = playing.fromBrowser;
                return this.fade('menu', true, false);
            }

            playing = name === 'level' && data.filename === FILENAME ? loaded : null;
            return realFade.call(this, name, clearWorld, clearCache, data);
        };
    }

    const SCREEN_STYLES = `
      .custom-level-screen { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 9999;
        display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, .7);
        font: 16px sans-serif; color: #f3e3b3; }
      .custom-level-screen[hidden], .custom-level-screen [hidden] { display: none !important; }
      .custom-level-screen .panel { box-sizing: border-box; width: 600px; max-width: 90%; padding: 24px;
        background: #3a3124; border: 3px solid #8a7040; border-radius: 8px; }
      .custom-level-screen h2 { margin: 0 0 16px; font-size: 22px; }
      .custom-level-screen textarea, .custom-level-screen input { display: block; box-sizing: border-box;
        width: 100%; padding: 8px; background: #1d1811; color: inherit; border: 1px solid #8a7040; }
      .custom-level-screen .message { min-height: 20px; margin: 12px 0; overflow-wrap: break-word; }
      .custom-level-screen .error { color: #ff9d80; }
      .custom-level-screen button { padding: 10px 18px; background: #8a7040; color: #fff; border: 0;
        border-radius: 4px; font: inherit; cursor: pointer; }
      .custom-level-screen button:hover { background: #a5884f; }
      .custom-level-screen button[aria-disabled="true"] { background: #5a4a2c; color: #cbbf9f; cursor: default; }
      .custom-level-screen button:focus, .custom-level-screen textarea:focus, .custom-level-screen input:focus {
        outline: 2px solid #ffe08a; outline-offset: -2px; }
      .custom-level-screen .buttons { display: flex; }
      .custom-level-screen .buttons button { margin-left: 8px; }
      .custom-level-screen .buttons button:first-child { margin: 0 auto 0 0; }`;

    let openScreen = null; // the screen that is showing, if any

    // Creates a hidden screen on top of the game. `markup` is set as HTML, so it must be fixed text.
    // `onEscape` is called when Escape is pressed in the screen.
    function createScreen(id, markup, onEscape) {
        const overlay = document.createElement('div');
        overlay.id = id;
        overlay.className = 'custom-level-screen';
        overlay.hidden = true;
        overlay.innerHTML = `<style>${SCREEN_STYLES}</style>${markup}`;
        document.body.appendChild(overlay);

        // Stop the game reacting to clicks and scrolling in the screen
        ['mousedown', 'mouseup', 'click', 'wheel'].forEach((type) =>
            overlay.addEventListener(type, (e) => e.stopPropagation()),
        );

        const screen = {
            overlay,
            onEscape,
            show() {
                overlay.hidden = false;
                openScreen = screen;
            },
            hide() {
                overlay.hidden = true;
                openScreen = null;
            },
        };

        return screen;
    }

    // Stop the game reacting to keys while a screen is open. Listeners on the screen itself would miss
    // the keys pressed while nothing in it has the focus. The game has to miss the release of a key that
    // closed a screen too, and has to get the release of a key that it saw being pressed. `repeat` alone
    // can't tell those apart: before Chromium 137 it is false on repeats while several keys are held.
    function captureKeys() {
        const pressed = new Set(); // keys that went down in a screen, and aren't released yet
        const seenByGame = new Set(); // keys that the game saw going down, and aren't released yet
        const keyOf = (e) => e.code || e.key;

        window.addEventListener(
            'keydown',
            (e) => {
                if (!e.repeat) {
                    if (!openScreen) {
                        pressed.delete(keyOf(e));
                    } else if (!seenByGame.has(keyOf(e))) {
                        pressed.add(keyOf(e));
                    }
                }
                if (!openScreen && !pressed.has(keyOf(e))) {
                    seenByGame.add(keyOf(e));
                    return;
                }

                e.stopImmediatePropagation();
                if (openScreen && e.key === 'Escape' && !e.repeat) {
                    openScreen.onEscape();
                }
            },
            true,
        );
        window.addEventListener(
            'keypress',
            (e) => {
                if (openScreen || pressed.has(keyOf(e))) {
                    e.stopImmediatePropagation();
                }
            },
            true,
        );
        window.addEventListener(
            'keyup',
            (e) => {
                seenByGame.delete(keyOf(e));
                if (pressed.delete(keyOf(e))) {
                    e.stopImmediatePropagation();
                }
            },
            true,
        );
    }

    // Returns the usable levels of the index, and throws if it isn't an index. Each has a `name`, `maker` and
    // `url`, and a `sha256` and `infoUrl` that are undefined if the index has no usable one.
    function parseIndex(text) {
        const index = JSON.parse(text);
        if (!index || !Array.isArray(index.levels)) throw new Error('This is not an index: levels is missing');

        return index.levels
            .filter((level) => level && ['name', 'maker', 'url'].every((field) => typeof level[field] === 'string'))
            .map(({ name, maker, url, sha256, infoUrl }) => ({
                name,
                maker,
                url,
                sha256: typeof sha256 === 'string' && /^[0-9a-f]{64}$/.test(sha256) ? sha256 : undefined,
                infoUrl: typeof infoUrl === 'string' ? infoUrl : undefined,
            }));
    }

    // Whether the name and maker of a level can be a file and a folder. They come from the site, so nothing
    // else may become part of a path.
    function isAllowedName({ name, maker }) {
        const isReserved = (text) => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(text); // by Windows

        return (
            /^[A-Za-z0-9]([A-Za-z0-9 _-]{0,62}[A-Za-z0-9])?$/.test(name) &&
            /^[A-Za-z0-9_-]{1,39}$/.test(maker) &&
            !isReserved(name) &&
            !isReserved(maker)
        );
    }

    // Returns a text that is equal for two levels if their maker and name are, ignoring capitals
    function levelKey({ name, maker }) {
        return JSON.stringify([maker.toLowerCase(), name.toLowerCase()]);
    }

    // Every word has to be in the name or in the maker
    function searchLevels(levels, text) {
        const words = text.toLowerCase().split(/\s+/).filter(Boolean);

        return levels.filter(({ name, maker }) =>
            words.every((word) => name.toLowerCase().includes(word) || maker.toLowerCase().includes(word)),
        );
    }

    let browser = null;

    function openBrowser(menu) {
        if (!browser) {
            const catalog = createCatalog(createStore());
            const levelScreen = createLevelScreen(catalog);
            browser = createBrowser(catalog, (currentMenu, level, onBack) =>
                levelScreen.open(currentMenu, level, onBack),
            );
        }
        browser.open(menu);
    }

    // The copies on disk. A copy is `{ name, maker, hash }`, where `hash` is null if its file can't be read.
    // Every `level` is a copy or an entry of the index. All members are synchronous, and throw on failure:
    // - `list()`: all copies, in any order. Empty if the folder doesn't exist.
    // - `read(level)`: the bytes of the copy.
    // - `save(level, bytes)`: writes the copy as a whole, over the file of an existing copy if there is one.
    // - `remove(level)`: deletes the copy, and the folder of its maker if that is empty.
    // - `hash(bytes)`: the SHA-256, as 64 lowercase hexadecimal characters.
    function createStore() {
        const node = (name) => {
            if (typeof window.nodeRequire !== 'function') throw new Error('The game does not offer nodeRequire');

            return window.nodeRequire(name);
        };

        // Returns the path of something in the folder with all levels
        function pathOf(...parts) {
            const appData = node('process').env.APPDATA;
            if (!appData) throw new Error('APPDATA is not set');

            return node('path').join(appData, 'fbwg-mod', 'levels', ...parts);
        }

        function checkName(level) {
            if (!isAllowedName(level)) {
                throw new Error(`The name ${level.name} or the maker ${level.maker} is not allowed in a path`);
            }
        }

        // Returns what `action` does, or `fallback` if the file or folder that it needs doesn't exist. The other
        // game can delete files at any moment.
        function unlessMissing(action, fallback) {
            try {
                return action();
            } catch (e) {
                if (e.code !== 'ENOENT') throw e;

                return fallback;
            }
        }

        const readNames = (...parts) => unlessMissing(() => node('fs').readdirSync(pathOf(...parts)), []);

        // Not following links, as those aren't from the mod
        const statOf = (...parts) => unlessMissing(() => node('fs').lstatSync(pathOf(...parts)), null);

        // Returns the name and maker of the copies in the folder of a maker
        function copiesIn(maker) {
            const folder = statOf(maker);
            if (!folder || !folder.isDirectory()) return [];

            return readNames(maker)
                .filter((file) => file.endsWith('.json'))
                .map((file) => ({ name: file.slice(0, -'.json'.length), maker }))
                .filter((copy) => {
                    if (!isAllowedName(copy)) return false;

                    const file = statOf(maker, `${copy.name}.json`);
                    return file !== null && file.isFile();
                });
        }

        // Returns the folders of the maker of the level. Where the file system tells capitals apart, there can be more.
        const foldersOf = (level) => readNames().filter((folder) => folder.toLowerCase() === level.maker.toLowerCase());

        // Returns the files of the copies of the level, normally one or none
        function filesOf(level) {
            const copies = [].concat(...foldersOf(level).map(copiesIn));

            return copies
                .filter((copy) => levelKey(copy) === levelKey(level))
                .map(({ name, maker }) => pathOf(maker, `${name}.json`));
        }

        // Creates the folder of a maker and those it is in, but not APPDATA itself
        function createFolder(maker) {
            [pathOf('..'), pathOf(), pathOf(maker)].forEach((folder) => {
                try {
                    node('fs').mkdirSync(folder);
                } catch (e) {
                    if (e.code !== 'EEXIST') throw e;
                }
            });
        }

        function hash(bytes) {
            return node('crypto').createHash('sha256').update(bytes).digest('hex');
        }

        function hashOf({ name, maker }) {
            try {
                return hash(node('fs').readFileSync(pathOf(maker, `${name}.json`)));
            } catch (e) {
                console.warn(`Could not read the level ${name} by ${maker}:`, e.message);
                return null;
            }
        }

        function list() {
            const copies = [];
            readNames().forEach((maker) => {
                try {
                    copies.push(...copiesIn(maker));
                } catch (e) {
                    console.warn(`Could not read the levels by ${maker}:`, e.message);
                }
            });

            return copies.map((copy) => ({ name: copy.name, maker: copy.maker, hash: hashOf(copy) }));
        }

        function read(level) {
            checkName(level);
            const [file] = filesOf(level);
            if (!file) throw new Error(`There is no copy of ${level.name} by ${level.maker}`);

            return new Uint8Array(node('fs').readFileSync(file));
        }

        function save(level, bytes) {
            checkName(level);
            const fs = node('fs');
            let [file] = filesOf(level);
            if (!file) {
                createFolder(level.maker);
                file = pathOf(level.maker, `${level.name}.json`);
            }

            // Renaming replaces the copy at once, so there is never half a copy. The random part keeps writes apart,
            // also those of the other game.
            const temporary = `${file}.${node('crypto').randomBytes(8).toString('hex')}.tmp`;
            try {
                fs.writeFileSync(temporary, bytes, { flag: 'wx' });
                fs.renameSync(temporary, file);
            } catch (e) {
                try {
                    unlessMissing(() => fs.unlinkSync(temporary));
                } catch (unlinkError) {
                    console.warn('Could not delete an unfinished write:', unlinkError.message);
                }
                throw e;
            }
        }

        function remove(level) {
            checkName(level);
            const fs = node('fs');
            const folders = foldersOf(level);

            filesOf(level).forEach((file) => unlessMissing(() => fs.unlinkSync(file)));

            folders.forEach((folder) => {
                try {
                    fs.rmdirSync(pathOf(folder));
                } catch (e) {
                    // The copy is gone, so an empty folder that stays does no harm
                    if (e.code !== 'ENOTEMPTY') {
                        console.warn(`Could not delete the folder of ${folder}:`, e.message);
                    }
                }
            });
        }

        return { list, read, save, remove, hash };
    }

    // What is known about all levels, and the actions on copies. Only `read` throws:
    // - `loadIndex()`: requests the index, and cancels a request for it that is running.
    // - `levels()`, `hasFailed()`: the usable entries of the index, or null if it isn't loaded, and whether
    //   loading it failed.
    // - `readCopies()`: reads the folder again.
    // - `copies()`: by name and then by maker, ignoring capitals, or null if the folder can't be read.
    // - `copyOf(level)`: its copy, or null.
    // - `markOf(level)`: 'outdated', 'gone', or null if the copy is up to date or unknown, or there is none.
    // - `read(level)`: the bytes of its copy.
    // - `save(level, bytes)`: saves a copy, and returns whether that worked.
    // - `download(level)`, `isDownloading(level)`: does nothing if one is running for this level.
    // - `refresh(level)`, `refreshStep(level)`: the same. The step is 'checking', 'updating' or null.
    // - `remove(level)`: cancels what is running for the level, deletes the copy, and returns whether that worked.
    // - `subscribe(listener)`: calls `listener(result)` after every change. `result` is undefined, or how a
    //   download or refresh ended: `{ action: 'download' | 'refresh', level, text, isError }`, with the message
    //   in `text`. A download that succeeds has no result.
    function createCatalog(store) {
        const listeners = [];
        let levels = null; // the usable levels of the index, once it is loaded
        let failed = false; // whether loading the index failed
        let cancelIndex = () => {};

        function notify(result) {
            listeners.forEach((listener) => listener(result));
        }

        function loadIndex() {
            const finish = (result) => {
                levels = result;
                failed = result === null;
                notify();
            };

            cancelIndex();
            levels = null;
            failed = false;
            cancelIndex = request(
                INDEX_URL,
                (bytes) => {
                    let result = null;
                    try {
                        result = parseIndex(decode(bytes));
                    } catch (e) {
                        console.warn('Could not use the index of levels:', e.message);
                    }
                    finish(result);
                },
                () => finish(null),
            );
            notify();
        }

        return {
            loadIndex,
            levels: () => levels,
            hasFailed: () => failed,
            readCopies() {},
            copies: () => [],
            copyOf: () => null,
            markOf: () => null,
            read: (level) => store.read(level),
            save: () => true,
            download() {},
            isDownloading: () => false,
            refresh() {},
            refreshStep: () => null,
            remove: () => true,
            subscribe(listener) {
                listeners.push(listener);
            },
        };
    }

    // The screen of one copy. `open(menu, level, onBack)` shows it, and `onBack` is called when the player goes
    // back to the browser or removed the copy, but not when the level starts.
    function createLevelScreen(catalog) {
        void catalog; // not used yet

        return { open() {} };
    }

    // The list of levels. `open(menu)` starts over, and `reopen(menu)` shows it as it was before the level.
    // Picking a level with a copy hides it and calls `openLevel(menu, level, onBack)`.
    function createBrowser(catalog, openLevel) {
        void openLevel; // not used yet

        const screen = createScreen(
            'custom-level-browser',
            `
      <style>
        #custom-level-browser .panel { display: flex; flex-direction: column; height: 80%; }
        #custom-level-browser .panel > * { flex: none; }
        #custom-level-browser input { font: inherit; }
        #custom-level-browser .panel > .levels, #custom-level-browser .panel > .notice { flex: 1 1 0; min-height: 0;
          margin-top: 12px; }
        #custom-level-browser .levels { overflow-y: auto; }
        #custom-level-browser .levels button { display: block; width: 100%; margin: 0 0 6px; padding: 8px 12px;
          background: #1d1811; color: inherit; text-align: left; }
        #custom-level-browser .levels button:hover { background: #5a4a2c; }
        #custom-level-browser .levels span { display: block; overflow-wrap: break-word; }
        #custom-level-browser .maker { margin-top: 2px; font-size: 13px; opacity: .75; }
        #custom-level-browser .notice { display: flex; flex-direction: column; align-items: center;
          justify-content: center; text-align: center; }
        #custom-level-browser .notice p { margin: 0 0 12px; }
        #custom-level-browser .message { max-height: 60px; overflow-y: auto; }
      </style>
      <div class="panel">
        <h2>Custom levels</h2>
        <input type="text" placeholder="Search by name or maker" spellcheck="false">
        <div class="levels"></div>
        <div class="notice"><p></p><button type="button">Try again</button></div>
        <p class="message"></p>
        <div class="buttons">
          <button type="button">Load your own...</button>
          <button type="button">Close</button>
        </div>
      </div>`,
            hide,
        );
        const find = (selector) => screen.overlay.querySelector(selector);
        const input = find('input');
        const list = find('.levels');
        const notice = find('.notice');
        const message = find('.message');
        const retry = find('.notice button');
        const [loadOwn, closeButton] = screen.overlay.querySelectorAll('.buttons button');

        let menu = null;
        let scrollTop = 0; // of the list when the browser was hidden, as hidden elements lose it
        let cancelLevel = () => {};

        function setMessage(text, isError) {
            message.textContent = text;
            message.classList.toggle('error', isError);
        }

        function show() {
            screen.show();
            list.scrollTop = scrollTop;
            input.focus();
        }

        // Every way out of the browser stops the level that is loading
        function hide() {
            cancelLevel();
            setMessage('', false);
            scrollTop = list.scrollTop;
            screen.hide();
        }

        function createLevelButton(level) {
            const button = document.createElement('button');
            button.type = 'button';
            button.onclick = () => pick(level);
            for (const field of ['name', 'maker']) {
                const span = document.createElement('span');
                span.className = field;
                span.textContent = level[field];
                button.appendChild(span);
            }

            return button;
        }

        function noticeText(matches) {
            const levels = catalog.levels();
            if (catalog.hasFailed()) return "Couldn't load the levels. Check your internet connection.";
            if (!levels) return 'Loading levels...';
            if (levels.length === 0) return 'There are no levels yet.';
            if (matches.length === 0) return 'No levels found.';

            return '';
        }

        function render() {
            const matches = searchLevels(catalog.levels() || [], input.value);
            const text = noticeText(matches);

            list.textContent = '';
            matches.forEach((level) => list.appendChild(createLevelButton(level)));
            list.hidden = text !== '';
            list.scrollTop = 0; // has no effect on a hidden element
            notice.hidden = text === '';
            notice.querySelector('p').textContent = text;
            retry.hidden = !catalog.hasFailed();
        }

        function pick(level) {
            const fail = () => setMessage(`Couldn't load ${level.name}.`, true);
            const start = (bytes) => {
                try {
                    play(menu, decode(bytes), true);
                    hide();
                } catch (e) {
                    setMessage(e.message, true);
                }
            };

            cancelLevel();
            setMessage(`Loading ${level.name}...`, false);
            try {
                cancelLevel = request(new URL(level.url, INDEX_URL).href, start, fail);
            } catch (e) {
                console.warn('Could not request a level:', e.message);
                fail();
            }
        }

        catalog.subscribe(render);
        input.oninput = render;
        retry.onclick = () => {
            catalog.loadIndex();
            input.focus();
        };
        loadOwn.onclick = () => {
            hide();
            openDialog(menu, show);
        };
        closeButton.onclick = hide;

        return {
            open(currentMenu) {
                menu = currentMenu;
                input.value = '';
                scrollTop = 0;
                catalog.loadIndex();
                show();
            },
            // Shows the browser as it was before the level
            reopen(currentMenu) {
                menu = currentMenu;
                show();
            },
        };
    }

    let dialog = null;

    function openDialog(menu, onBack) {
        if (!dialog) {
            dialog = createDialog();
        }
        dialog.open(menu, onBack);
    }

    function createDialog() {
        const screen = createScreen(
            'custom-level-dialog',
            `
      <style>
        #custom-level-dialog textarea { height: 220px; resize: none; font: 13px monospace; }
      </style>
      <form class="panel">
        <h2>Play a custom level</h2>
        <textarea placeholder="Paste level JSON here" spellcheck="false"></textarea>
        <p class="message error"></p>
        <input type="file" accept=".json" hidden>
        <div class="buttons">
          <button type="button">Open file...</button>
          <button type="button">Back</button>
          <button type="submit">Play</button>
        </div>
      </form>`,
            goBack,
        );
        const { overlay } = screen;
        const form = overlay.querySelector('form');
        const area = overlay.querySelector('textarea');
        const error = overlay.querySelector('.message');
        const file = overlay.querySelector('input');
        const [browse, back] = overlay.querySelectorAll('button');
        let menu = null;
        let onBack = null;

        function goBack() {
            screen.hide();
            onBack();
        }

        const submit = () => {
            try {
                play(menu, area.value, false);
                screen.hide();
            } catch (e) {
                error.textContent = e.message;
            }
        };

        form.onsubmit = (e) => {
            e.preventDefault();
            submit();
        };
        back.onclick = goBack;
        browse.onclick = () => file.click();
        file.onchange = () => {
            if (!file.files[0]) return;

            const reader = new FileReader();
            reader.onload = () => {
                if (overlay.hidden) return;

                area.value = reader.result;
                submit();
            };
            reader.onerror = () => {
                error.textContent = 'Could not read the file';
            };
            reader.readAsText(file.files[0]);
            file.value = ''; // so picking the same file again still triggers a change
        };

        return {
            open(currentMenu, currentOnBack) {
                menu = currentMenu;
                onBack = currentOnBack;
                error.textContent = '';
                screen.show();
                area.focus();
                area.select();
            },
        };
    }

    captureKeys();

    // `init` is the game's bundle, its modules can only be required once it has loaded
    requirejs(['init'], () =>
        requirejs(['States/Menu/Menu', 'States/Common/StoneButton'], (Menu, StoneButton) => {
            const { afterAddContent, layoutContent } = Menu.prototype;
            let patched = false;

            Menu.prototype.afterAddContent = function () {
                if (!patched) {
                    patchFade(this.game.state);
                    patchTranslations(this.game.lang);
                    patched = true;
                }
                this.customButton = new StoneButton(this.game, 0, 0, 'Custom', () => openBrowser(this));
                this.root.addChild(this.customButton);
                if (returning) {
                    returning = false;
                    browser.reopen(this);
                }

                return afterAddContent.apply(this, arguments);
            };

            // Bottom right, above the fullscreen button of Fairy Tales
            Menu.prototype.layoutContent = function () {
                if (this.customButton) {
                    // Only Fairy Tales has measuredWidth, its button is made of several sprites
                    const width = this.customButton.measuredWidth || this.customButton.sprite.width;
                    this.customButton.x = this.game.realWidth / 2 - width / 2 - 20;
                    this.customButton.y = this.game.realHeight / 2 - 110;
                }
                return layoutContent.apply(this, arguments);
            };
        }),
    );
})();
