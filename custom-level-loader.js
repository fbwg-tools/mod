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
        let entries = new Map(); // the same levels by key
        let failed = false; // whether loading the index failed
        let loading = false; // whether the index is being requested
        let cancelIndex = () => {};
        let copies = new Map(); // by key, or null if the folder can't be read
        const published = new Map(); // from key to the hash in an info file, or null if the site has none for it
        const downloads = new Map(); // from key to `{ cancel }`, for what is running
        const refreshes = new Map(); // from key to `{ level, step, isWaiting, cancel }`, for what is running

        // A name that isn't allowed can't have a copy, so it never gets the key of one. That takes a check, as
        // some letters outside ASCII become one of `a` to `z` in lower case.
        function keyOf(level) {
            return isAllowedName(level) ? levelKey(level) : JSON.stringify([level.maker, level.name]);
        }

        function notify(result) {
            listeners.forEach((listener) => listener(result));
        }

        // Like `request`, for an address from the index. One that can't be resolved fails at once.
        function requestFile(address, onDone, onFail) {
            let url;
            try {
                url = new URL(address, INDEX_URL).href;
            } catch (e) {
                console.warn('Could not request a file of a level:', e.message);
                onFail(0);
                return () => {};
            }

            return request(url, onDone, onFail);
        }

        function loadIndex() {
            const finish = (result) => {
                levels = result;
                failed = result === null;
                loading = false;
                if (result) {
                    published.clear();
                    result.forEach((level) => {
                        if (!entries.has(keyOf(level))) {
                            entries.set(keyOf(level), level);
                        }
                    });
                }
                notify();

                refreshes.forEach((refreshing) => {
                    // A listener may have requested the index again
                    if (refreshing.isWaiting && !loading) {
                        check(refreshing);
                    }
                });
            };

            cancelIndex();
            levels = null;
            entries = new Map();
            failed = false;
            loading = true;
            published.clear();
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

        function readFolder() {
            try {
                copies = new Map(store.list().map((copy) => [keyOf(copy), copy]));
            } catch (e) {
                console.warn('Could not read the downloaded levels:', e.message);
                copies = null;
            }
        }

        function copyOf(level) {
            return (copies && copies.get(keyOf(level))) || null;
        }

        // Returns the hash of the bytes that `getBytes` returns, or null if that fails
        function hashOf(getBytes) {
            try {
                return store.hash(getBytes());
            } catch (e) {
                console.warn('Could not get the hash of a level:', e.message);
                return null;
            }
        }

        // Returns the hash of the file as it is now, or null if it can't be read
        function readHash(level) {
            const hash = hashOf(() => store.read(level));
            const copy = copyOf(level);
            if (copy) {
                copy.hash = hash;
            }

            return hash;
        }

        // Saves a copy without calling the listeners, and returns whether that worked
        function write(level, bytes) {
            try {
                store.save(level, bytes);
            } catch (e) {
                console.warn('Could not save a level:', e.message);
                return false;
            }

            if (copies) {
                // Other files are left alone, as reading the whole folder could make a running level stutter
                const { name, maker } = copyOf(level) || level;
                copies.set(keyOf(level), { name, maker, hash: hashOf(() => bytes) });
            } else {
                readFolder();
            }
            return true;
        }

        function markOf(level) {
            const key = keyOf(level);
            const copy = copyOf(level);
            if (!copy || (!levels && !published.has(key))) return null;

            const entry = entries.get(key);
            if (published.has(key) ? published.get(key) === null : !entry) return 'gone';

            const hash = published.get(key) || entry.sha256;
            return hash && copy.hash && hash !== copy.hash ? 'outdated' : null;
        }

        // Returns why a level can't be played, or an empty text if it can
        function problemOf(bytes) {
            try {
                parseLevel(decode(bytes), false); // the result isn't used, so its format doesn't matter
                return '';
            } catch (e) {
                return e.message;
            }
        }

        function download(level) {
            const key = keyOf(level);
            if (downloads.has(key)) return;

            const end = (text) => {
                downloads.delete(key);
                notify(text ? { action: 'download', level, text, isError: true } : undefined);
            };
            const fail = () => end(`Couldn't download ${level.name}.`);
            const { url } = level.url === undefined ? entries.get(key) || level : level; // a copy has no address
            if (url === undefined) {
                fail();
                return;
            }

            const downloading = { cancel() {} };
            downloads.set(key, downloading);
            downloading.cancel = requestFile(
                url,
                (bytes) => end(problemOf(bytes) || (write(level, bytes) ? '' : `Couldn't save ${level.name}.`)),
                fail,
            );
            notify();
        }

        function refresh(level) {
            const key = keyOf(level);
            if (refreshes.has(key)) return;

            const refreshing = { level, step: 'checking', isWaiting: !levels, cancel() {} };
            refreshes.set(key, refreshing);
            if (levels) {
                check(refreshing);
            } else if (loading) {
                notify();
            } else {
                loadIndex();
            }
        }

        function endRefresh({ level }, text, isError) {
            refreshes.delete(keyOf(level));
            notify({ action: 'refresh', level, text, isError });
        }

        function failRefresh(refreshing) {
            endRefresh(refreshing, "Couldn't refresh this level. Check your internet connection.", true);
        }

        // Compares the copy with the published hash, once the index is loaded or failed
        function check(refreshing) {
            const { level } = refreshing;
            const key = keyOf(level);
            const entry = entries.get(key);
            refreshing.isWaiting = false;
            if (!levels) {
                failRefresh(refreshing);
                return;
            }
            if (!entry) {
                endRefresh(refreshing, 'No longer online', false);
                return;
            }
            if (entry.infoUrl === undefined) {
                update(refreshing, entry);
                return;
            }

            refreshing.cancel = requestFile(
                entry.infoUrl,
                (bytes) => {
                    let hash;
                    try {
                        hash = JSON.parse(decode(bytes)).sha256;
                    } catch (e) {
                        console.warn('Could not use an info file:', e.message);
                    }
                    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) {
                        failRefresh(refreshing);
                        return;
                    }

                    published.set(key, hash);
                    if (hash === readHash(level)) {
                        endRefresh(refreshing, 'This level is up to date.', false);
                    } else {
                        update(refreshing, entry);
                    }
                },
                (status) => {
                    if (status === 404) {
                        published.set(key, null);
                        endRefresh(refreshing, 'No longer online', false);
                    } else {
                        failRefresh(refreshing);
                    }
                },
            );
            notify();
        }

        // Requests the level, and replaces the copy if it is different
        function update(refreshing, entry) {
            const { level } = refreshing;
            const finish = (bytes) => {
                const hash = readHash(level);
                if (hash !== null && hash === hashOf(() => bytes)) {
                    const text =
                        entry.infoUrl === undefined
                            ? 'This level is up to date.'
                            : "The new version isn't available yet. Try again in a few minutes.";
                    endRefresh(refreshing, text, false);
                    return;
                }

                const problem = problemOf(bytes) || (write(level, bytes) ? '' : "Couldn't save the new version.");
                endRefresh(refreshing, problem || 'Updated to the newest version.', problem !== '');
            };

            refreshing.step = 'updating';
            refreshing.cancel = requestFile(entry.url, finish, () => failRefresh(refreshing));
            notify();
        }

        function remove(level) {
            const key = keyOf(level);
            [downloads, refreshes].forEach((running) => {
                if (running.has(key)) {
                    running.get(key).cancel();
                    running.delete(key);
                }
            });

            let removed = true;
            try {
                store.remove(level);
                if (copies) {
                    copies.delete(key);
                }
            } catch (e) {
                console.warn('Could not remove a level:', e.message);
                removed = false;
            }
            notify();

            return removed;
        }

        return {
            loadIndex,
            levels: () => levels,
            hasFailed: () => failed,
            readCopies() {
                readFolder();
                notify();
            },
            copies() {
                if (!copies) return null;

                const compare = (a, b) => (a < b ? -1 : Number(a > b));
                return Array.from(copies.values()).sort(
                    (a, b) =>
                        compare(a.name.toLowerCase(), b.name.toLowerCase()) ||
                        compare(a.maker.toLowerCase(), b.maker.toLowerCase()),
                );
            },
            copyOf,
            markOf,
            read: (level) => store.read(level),
            save(level, bytes) {
                const saved = write(level, bytes);
                notify();

                return saved;
            },
            download,
            isDownloading: (level) => downloads.has(keyOf(level)),
            refresh,
            refreshStep(level) {
                const refreshing = refreshes.get(keyOf(level));

                return refreshing ? refreshing.step : null;
            },
            remove,
            subscribe(listener) {
                listeners.push(listener);
            },
        };
    }

    // The screen of one copy. `open(menu, level, onBack)` shows it, and `onBack` is called when the player goes
    // back to the browser or removed the copy, but not when the level starts.
    function createLevelScreen(catalog) {
        const screen = createScreen(
            'custom-level-copy',
            `
      <style>
        #custom-level-copy h2 { margin-bottom: 4px; overflow-wrap: break-word; }
        #custom-level-copy .maker { margin: 0; overflow-wrap: break-word; opacity: .75; }
      </style>
      <div class="panel">
        <h2></h2>
        <p class="maker"></p>
        <p class="message"></p>
        <div class="buttons">
          <button type="button">Back</button>
          <button type="button">Remove</button>
          <button type="button">Refresh level</button>
          <button type="button">Play</button>
        </div>
        <div class="buttons" hidden>
          <button type="button">Keep</button>
          <button type="button">Remove</button>
        </div>
      </div>`,
            () => (isAsking ? keep() : goBack()),
        );
        const { overlay } = screen;
        const title = overlay.querySelector('h2');
        const maker = overlay.querySelector('.maker');
        const message = overlay.querySelector('.message');
        const [mainButtons, questionButtons] = overlay.querySelectorAll('.buttons');
        const [backButton, removeButton, refreshButton, playButton] = mainButtons.children;
        const [keepButton, confirmButton] = questionButtons.children;

        const steps = { checking: 'Checking for an update...', updating: 'Updating...' };
        const marks = { outdated: 'Update available', gone: 'No longer online' };

        let menu = null;
        let level = null;
        let onBack = null;
        let isAsking = false; // whether the player has to confirm removing the copy
        let result = null; // how the last action ended, as `{ text, isError }`, and for Play the `step` of a refresh that was running

        // What the message line shows, the most important first
        function currentMessage() {
            if (isAsking) return { text: `Remove ${title.textContent}?`, isError: false };

            // The error of Play shows over the step that was running, until the next one
            const step = catalog.refreshStep(level);
            if (step && !(result && result.step === step)) return { text: steps[step], isError: false };

            return result || { text: marks[catalog.markOf(level)] || '', isError: false };
        }

        function render() {
            const { text, isError } = currentMessage();

            message.textContent = text;
            message.classList.toggle('error', isError);
            mainButtons.hidden = isAsking;
            questionButtons.hidden = !isAsking;
            refreshButton.setAttribute('aria-disabled', String(catalog.refreshStep(level) !== null));
        }

        function failPlay(text) {
            result = { text, isError: true, step: catalog.refreshStep(level) };
            render();
        }

        function goBack() {
            screen.hide();
            onBack();
        }

        function keep() {
            isAsking = false;
            render();
            removeButton.focus();
        }

        function start() {
            let text;
            try {
                text = decode(catalog.read(level));
            } catch (e) {
                console.warn('Could not read a copy:', e.message);
                failPlay("Couldn't load this level.");
                return;
            }

            try {
                play(menu, text, true);
                screen.hide();
            } catch (e) {
                failPlay(e.message);
            }
        }

        catalog.subscribe((ended) => {
            if (overlay.hidden) return;

            if (ended && ended.action === 'refresh' && levelKey(ended.level) === levelKey(level)) {
                result = ended;
            }
            render();
        });
        backButton.onclick = goBack;
        playButton.onclick = start;
        refreshButton.onclick = () => {
            if (catalog.refreshStep(level)) return;

            result = null;
            catalog.refresh(level); // can end at once, with a result
            render();
        };
        removeButton.onclick = () => {
            isAsking = true;
            render();
            keepButton.focus();
        };
        keepButton.onclick = keep;
        confirmButton.onclick = () => {
            if (catalog.remove(level)) {
                goBack();
                return;
            }

            result = { text: "Couldn't remove this level.", isError: true };
            keep();
        };

        return {
            open(currentMenu, currentLevel, currentOnBack) {
                menu = currentMenu;
                level = currentLevel;
                onBack = currentOnBack;
                isAsking = false;
                result = null;

                const copy = catalog.copyOf(level) || level;
                title.textContent = copy.name;
                maker.textContent = copy.maker;
                render();
                screen.show();
                playButton.focus();
            },
        };
    }

    // The list of levels. `open(menu)` starts over, and `reopen(menu)` shows it as it was before the level.
    // Picking a level with a copy hides it and calls `openLevel(menu, level, onBack)`.
    function createBrowser(catalog, openLevel) {
        const screen = createScreen(
            'custom-level-browser',
            `
      <style>
        #custom-level-browser .panel { display: flex; flex-direction: column; height: 80%; }
        #custom-level-browser .panel > * { flex: none; }
        #custom-level-browser input { font: inherit; }
        #custom-level-browser .tabs { display: flex; margin-bottom: 12px; }
        #custom-level-browser .tabs button { flex: 1; background: #1d1811; color: inherit; }
        #custom-level-browser .tabs button:first-child { margin-right: 8px; }
        #custom-level-browser .tabs button:hover { background: #5a4a2c; }
        #custom-level-browser .tabs button[aria-pressed="true"] { background: #8a7040; color: #fff; }
        #custom-level-browser .panel > .levels, #custom-level-browser .panel > .notice { flex: 1 1 0; min-height: 0;
          margin-top: 12px; }
        #custom-level-browser .levels { overflow-y: auto; }
        #custom-level-browser .level { display: flex; margin-bottom: 6px; }
        #custom-level-browser .pick { flex: 1; min-width: 0; padding: 8px 12px; background: #1d1811; color: inherit;
          text-align: left; }
        #custom-level-browser .pick:hover { background: #5a4a2c; }
        #custom-level-browser .content { display: flex; align-items: center; }
        #custom-level-browser .title { flex: 1; min-width: 0; }
        #custom-level-browser .name, #custom-level-browser .maker { display: block; overflow-wrap: break-word; }
        #custom-level-browser .maker { margin-top: 2px; font-size: 13px; opacity: .75; }
        #custom-level-browser .mark { flex: none; margin-left: 12px; font-size: 13px; color: #ffe08a; }
        #custom-level-browser .download { flex: none; width: 150px; margin-left: 6px; }
        #custom-level-browser .notice { display: flex; flex-direction: column; align-items: center;
          justify-content: center; text-align: center; }
        #custom-level-browser .notice p { margin: 0 0 12px; }
        #custom-level-browser .message { max-height: 60px; overflow-y: auto; }
      </style>
      <div class="panel">
        <h2>Custom levels</h2>
        <div class="tabs">
          <button type="button">All levels</button>
          <button type="button">Downloaded</button>
        </div>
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
        const [allTab, downloadedTab] = screen.overlay.querySelectorAll('.tabs button');
        const [loadOwn, closeButton] = screen.overlay.querySelectorAll('.buttons button');

        let menu = null;
        let currentTab = allTab;
        let rows = []; // of the levels in the list, in order
        let scrollTop = 0; // of the list when the browser was hidden, as hidden elements lose it
        let cancelLevel = () => {};

        function setMessage(text, isError) {
            message.textContent = text;
            message.classList.toggle('error', isError);
        }

        // Shows the browser as it was when it was hidden, with the changes since then
        function show() {
            catalog.readCopies();
            render();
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

        function createRow(level) {
            const create = (tag, className, parent) => {
                const element = document.createElement(tag);
                element.className = className;
                parent.appendChild(element);

                return element;
            };
            const element = create('div', 'level', list);
            const button = create('button', 'pick', element);
            const content = create('span', 'content', button); // as not every browser can lay out a button itself
            const title = create('span', 'title', content);
            create('span', 'name', title).textContent = level.name;
            create('span', 'maker', title).textContent = level.maker;
            const mark = create('span', 'mark', content);
            const downloadButton = document.createElement('button'); // only in the row if there is no copy
            downloadButton.className = 'download';

            const row = { level, element, button, mark, downloadButton };
            button.type = 'button';
            button.onclick = () => pick(row.level);
            downloadButton.type = 'button';
            downloadButton.onclick = () => download(row.level);

            return row;
        }

        function markText(level) {
            const mark = catalog.markOf(level);
            if (mark === 'outdated') return 'Update available';
            if (currentTab === allTab) return catalog.copyOf(level) ? 'Downloaded' : '';

            return mark === 'gone' ? 'No longer online' : '';
        }

        function updateRow(row, level) {
            const { element, mark, downloadButton } = row;
            const isDownloading = catalog.isDownloading(level);

            row.level = level; // its address can be another one in a new index
            mark.textContent = markText(level);
            downloadButton.textContent = isDownloading ? 'Downloading...' : 'Download';
            downloadButton.setAttribute('aria-disabled', isDownloading);
            if (catalog.copyOf(level)) {
                downloadButton.remove();
            } else if (!downloadButton.parentNode) {
                element.appendChild(downloadButton);
            }
        }

        function noticeText(levels, matches) {
            if (currentTab === downloadedTab) {
                if (!levels) return "Couldn't read the downloaded levels.";
                if (levels.length === 0) return "You haven't downloaded any levels yet.";
            } else {
                if (catalog.hasFailed()) return "Couldn't load the levels. Check your internet connection.";
                if (!levels) return 'Loading levels...';
                if (levels.length === 0) return 'There are no levels yet.';
            }
            if (matches.length === 0) return 'No levels found.';

            return '';
        }

        // Shows the current state, and keeps the scroll position and the focus
        function render() {
            const levels = currentTab === allTab ? catalog.levels() : catalog.copies();
            const matches = searchLevels(levels || [], input.value);
            const text = noticeText(levels, matches);
            const position = list.scrollTop;
            const focused = document.activeElement;
            const focusedRow = rows.find(({ element }) => element.contains(focused));

            // Keep the rows if only their state changed, as replacing a button during a click on it loses the click
            const isSame = (a, b) => a.name === b.name && a.maker === b.maker;
            if (matches.length !== rows.length || !matches.every((level, i) => isSame(level, rows[i].level))) {
                list.textContent = '';
                rows = matches.map(createRow);
            }
            rows.forEach((row, i) => updateRow(row, matches[i]));

            [allTab, downloadedTab].forEach((tab) => tab.setAttribute('aria-pressed', tab === currentTab));
            list.hidden = text !== '';
            notice.hidden = text === '';
            notice.querySelector('p').textContent = text;
            retry.hidden = currentTab !== allTab || !catalog.hasFailed();

            if (focusedRow) {
                restoreFocus(focusedRow, focused);
            } else if (focused === retry && retry.hidden) {
                input.focus();
            }
            list.scrollTop = position; // has no effect on a hidden element
        }

        // Puts the focus back on the button that had it, or else on the button of its level or the search box
        function restoreFocus({ level, downloadButton }, focused) {
            const row = rows.find((other) => levelKey(other.level) === levelKey(level));
            let target = input;
            if (row) {
                target = focused === downloadButton && row.downloadButton.parentNode ? row.downloadButton : row.button;
            }

            if (document.activeElement !== target) {
                target.focus({ preventScroll: true });
            }
        }

        function chooseTab(tab) {
            currentTab = tab;
            catalog.readCopies();
            render();
            list.scrollTop = 0;
            input.focus();
        }

        function download(level) {
            if (catalog.isDownloading(level)) return;

            if (message.classList.contains('error')) {
                setMessage('', false);
            }
            catalog.download(level);
        }

        function pick(level) {
            if (catalog.copyOf(level)) {
                hide();
                openLevel(menu, level, show);
                return;
            }

            const fail = () => setMessage(`Couldn't load ${level.name}.`, true);
            const start = (bytes) => {
                try {
                    play(menu, decode(bytes), true);
                } catch (e) {
                    setMessage(e.message, true);
                    return;
                }

                hide();
                if (!catalog.save(level, bytes)) {
                    setMessage(`Couldn't save ${level.name}.`, true); // for when the browser comes back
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

        catalog.subscribe((result) => {
            if (screen.overlay.hidden) return; // `show` catches up

            render();
            if (result && result.action === 'download') {
                setMessage(result.text, result.isError);
            }
        });
        input.oninput = () => {
            render();
            list.scrollTop = 0;
        };
        allTab.onclick = () => chooseTab(allTab);
        downloadedTab.onclick = () => chooseTab(downloadedTab);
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
                currentTab = allTab;
                input.value = '';
                scrollTop = 0;
                setMessage('', false);
                catalog.loadIndex();
                show();
            },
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
