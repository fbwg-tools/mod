// Custom level loader for Fireboy & Watergirl: Elements and Fairy Tales.
// Adds a "Custom" button to the main menu that plays a level from pasted JSON or a file.
// The games ship with Electron 3 (Chromium 66), so avoid newer syntax such as `?.` and `??`.
(function () {
    const FILENAME = 'custom-level.json'; // not a real file, requests for it are answered with `levelUrl`
    const TIME_GOAL = 300; // seconds to beat for the time objective, levels don't store their own

    let levelUrl = null; // blob URL of the last loaded level
    let playing = false; // whether the running level is a custom one

    // Send the game's request for the custom level to our JSON instead
    const realOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        if (levelUrl && String(url).includes(FILENAME)) url = levelUrl;
        return realOpen.call(this, method, url, ...(rest.length ? rest : [true]));
    };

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
            if (/^Tutorial/.test(l.name) && l.objects) l.objects = completeHints(l.objects);
            for (const o of l.objects || []) {
                if (o.properties) o.properties = convertProperties(o.properties, asList);
            }
        }
        return map;
    }

    function play(menu, text) {
        const game = menu.game;
        // The game's own tilesets are in the same format as its levels
        const asList = Array.isArray(game.cache.getJSON('Objects').tiles);
        const map = parseLevel(text, asList);

        if (levelUrl) URL.revokeObjectURL(levelUrl);
        levelUrl = URL.createObjectURL(new Blob([JSON.stringify(map)]));

        // The level takes its looks from the current temple, which is unset until one is visited
        if (!game.currentTemple) game.currentTemple = game.progress.get('temples')[0];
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
            if (name === 'levelMenu' && playing) return this.fade('menu', true, false);
            playing = name === 'level' && data.filename === FILENAME;
            return realFade.call(this, name, clearWorld, clearCache, data);
        };
    }

    let dialog = null;
    function openDialog(menu) {
        if (!dialog) dialog = createDialog();
        dialog.open(menu);
    }

    function createDialog() {
        const overlay = document.createElement('div');
        overlay.id = 'custom-level-dialog';
        overlay.innerHTML = `
      <style>
        #custom-level-dialog { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 9999;
          display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, .7);
          font: 16px sans-serif; color: #f3e3b3; }
        #custom-level-dialog[hidden] { display: none; }
        #custom-level-dialog form { box-sizing: border-box; width: 600px; max-width: 90%; padding: 24px;
          background: #3a3124; border: 3px solid #8a7040; border-radius: 8px; }
        #custom-level-dialog h2 { margin: 0 0 16px; font-size: 22px; }
        #custom-level-dialog textarea { display: block; box-sizing: border-box; width: 100%; height: 220px;
          padding: 8px; resize: none; background: #1d1811; color: inherit; border: 1px solid #8a7040;
          font: 13px monospace; }
        #custom-level-dialog p { min-height: 20px; margin: 12px 0; color: #ff9d80; }
        #custom-level-dialog div { display: flex; }
        #custom-level-dialog button { margin-left: 8px; padding: 10px 18px; background: #8a7040; color: #fff;
          border: 0; border-radius: 4px; font: inherit; cursor: pointer; }
        #custom-level-dialog button:hover { background: #a5884f; }
        #custom-level-dialog button:first-child { margin: 0 auto 0 0; }
      </style>
      <form>
        <h2>Play a custom level</h2>
        <textarea placeholder="Paste level JSON here" spellcheck="false"></textarea>
        <p></p>
        <input type="file" accept=".json" hidden>
        <div>
          <button type="button">Open file...</button>
          <button type="button">Cancel</button>
          <button type="submit">Play</button>
        </div>
      </form>`;
        document.body.appendChild(overlay);

        const form = overlay.querySelector('form');
        const area = overlay.querySelector('textarea');
        const error = overlay.querySelector('p');
        const file = overlay.querySelector('input');
        const [browse, cancel] = overlay.querySelectorAll('button');
        let menu = null;

        const close = () => {
            overlay.hidden = true;
        };
        const submit = () => {
            try {
                play(menu, area.value);
                close();
            } catch (e) {
                error.textContent = e.message;
            }
        };

        // Stop the game reacting to typing and clicks in the dialog
        ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click'].forEach((type) =>
            overlay.addEventListener(type, (e) => e.stopPropagation()),
        );
        overlay.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') close();
        });

        form.onsubmit = (e) => {
            e.preventDefault();
            submit();
        };
        cancel.onclick = close;
        browse.onclick = () => file.click();
        file.onchange = () => {
            if (!file.files[0]) return;
            const reader = new FileReader();
            reader.onload = () => {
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
            open(currentMenu) {
                menu = currentMenu;
                error.textContent = '';
                overlay.hidden = false;
                area.focus();
                area.select();
            },
        };
    }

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
                this.customButton = new StoneButton(this.game, 0, 0, 'Custom', () => openDialog(this));
                this.root.addChild(this.customButton);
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
