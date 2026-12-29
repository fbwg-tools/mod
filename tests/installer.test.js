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

test('refuses a folder that is not a supported game', (t) => {
    const { game, index, mod } = createGame(t, '<html></html>');

    assert.throws(() => runInstaller(game));
    assert.equal(readFileSync(index, 'utf8'), '<html></html>');
    assert.equal(existsSync(mod), false);
});
