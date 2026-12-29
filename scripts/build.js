// Packs the files a player needs into dist/fbwg-mod.zip.
// Git packs them, so this includes the last commit and not uncommitted changes. In return it
// needs no zip tool, and it applies the line endings in .gitattributes on every platform.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const OUTPUT = 'dist/fbwg-mod.zip';
const FILES = ['custom-level-loader.js', 'install.bat', 'install.ps1', 'install.sh', 'README.md', 'LICENSE'];

mkdirSync('dist', { recursive: true });
execFileSync('git', ['archive', '--format=zip', '--prefix=fbwg-mod/', `--output=${OUTPUT}`, 'HEAD', ...FILES], {
    stdio: 'inherit',
});
console.log(`Packed ${OUTPUT}`);
