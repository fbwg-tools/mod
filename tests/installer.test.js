// Runs this platform's installer against a fake game folder, as CI doesn't have the games.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const MOD = 'custom-level-loader.js';
const REPO = join(import.meta.dirname, '..');
const REQUIREJS = '<script data-main="js/init.js" src="bower_components/requirejs/require.js"></script>';
const ORIGINAL = `<html>\r\n    <body>é\r\n        ${REQUIREJS}\r\n    </body>\r\n</html>\r\n`;
const INSTALLED = ORIGINAL.replace(REQUIREJS, `${REQUIREJS}<script src="js/${MOD}"></script>`);

function runInstaller(game, { uninstall = false } = {}) {
    if (process.platform === 'win32') {
        const script = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(REPO, 'install.ps1')];
        execFileSync('powershell', [...script, ...(uninstall ? ['-Uninstall'] : []), '-Games', game]);
    } else {
        execFileSync(join(REPO, 'install.sh'), [...(uninstall ? ['--uninstall'] : []), game]);
    }
}

function createGame(t, html) {
    const root = mkdtempSync(join(tmpdir(), 'fbwg-mod-'));
    t.after(() => rmSync(root, { recursive: true }));

    const game = join(root, 'Fireboy & Watergirl Elements');
    const www = join(game, 'resources', 'app', 'www');
    mkdirSync(join(www, 'js'), { recursive: true });
    writeFileSync(join(www, 'index.html'), html);

    return { game, index: join(www, 'index.html'), mod: join(www, 'js', MOD) };
}

test('installs once, also when run again, and uninstalls without a trace', (t) => {
    const { game, index, mod } = createGame(t, ORIGINAL);

    runInstaller(game);
    runInstaller(game);
    assert.equal(readFileSync(index, 'utf8'), INSTALLED);
    assert.deepEqual(readFileSync(mod), readFileSync(join(REPO, MOD)));

    runInstaller(game, { uninstall: true });
    assert.equal(readFileSync(index, 'utf8'), ORIGINAL);
    assert.equal(existsSync(mod), false);
});

test('adds the DevTools once, and uninstalls them without a trace', { skip: process.platform === 'win32' }, (t) => {
    const { game } = createGame(t, ORIGINAL);
    const main = join(game, 'resources', 'app', 'main.js');
    const original = 'const win = { webPreferences: {\r\n      devTools: false\r\n    } }\r\n// the end';
    writeFileSync(main, original);

    execFileSync(join(REPO, 'install.sh'), [game]);
    assert.equal(readFileSync(main, 'utf8'), original);

    execFileSync(join(REPO, 'install.sh'), ['--devtools', game]);
    const installed = readFileSync(main, 'utf8');
    execFileSync(join(REPO, 'install.sh'), ['--devtools', game]);
    assert.equal(readFileSync(main, 'utf8'), installed);
    execFileSync(process.execPath, ['--check', main]);
    assert.match(installed, /devTools: true/);

    // Press the shortcut in a fake Electron
    let toggled = 0;
    const handlers = {};
    const webContents = { on: (name, handler) => (handlers[name] = handler), toggleDevTools: () => toggled++ };
    const app = { on: (name, handler) => (handlers[name] = handler) };
    new Function('require', installed)(() => ({ app }));
    handlers['browser-window-created']({}, { webContents });
    handlers['before-input-event']({}, { type: 'keyDown', control: true, shift: false, key: 'i' });
    assert.equal(toggled, 0);
    handlers['before-input-event']({}, { type: 'keyDown', control: true, shift: true, key: 'I' });
    assert.equal(toggled, 1);

    runInstaller(game, { uninstall: true });
    assert.equal(readFileSync(main, 'utf8'), original);
});

test('refuses a folder that is not a supported game', (t) => {
    const { game, index, mod } = createGame(t, '<html></html>');

    assert.throws(() => runInstaller(game));
    assert.equal(readFileSync(index, 'utf8'), '<html></html>');
    assert.equal(existsSync(mod), false);
});
