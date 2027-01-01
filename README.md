# FBWG mod

Play custom levels in the Steam versions of *Fireboy & Watergirl: Elements* and *Fireboy & Watergirl: Fairy Tales*.

## Install

Close the game, download and unpack the [latest release](https://github.com/fbwg-tools/mod/releases/latest) or this repository, and run the installer. It finds both games through Steam.

- **Windows:** double-click `install.bat`
- **Linux (including Proton):** `./install.sh`

If your game is not found, pass its folder:

```
install.bat -Games "D:\Steam\steamapps\common\Fireboy & Watergirl Elements"
./install.sh "/path/to/Fireboy & Watergirl Elements"
```

Run the installer again after a game update or after Steam verifies the game files, as both can remove the mod.

To uninstall, run `install.bat -Uninstall` or `./install.sh --uninstall`.

## Use

Click **Custom** on the main menu to open the list of levels from the [levels site](https://fbwg-tools.github.io/levels/). Search by name or maker, and click a level to play it. When you finish or quit the level, you return to the list.

The list needs an internet connection. A new level can take about 10 minutes to show up.

To play a level that is not in the list, click **Load your own...**. Paste level JSON and click **Play**, or click **Open file...** to play a `.json` file. This also works offline, and leads back to the main menu afterwards.

About custom levels:

- Levels use the format of [FBWG-Editor](https://github.com/twboom/FBWG-Editor), which is also that of the games' own levels.
- A level needs `Ground`, `Chars` and `Objects` layers, and a spawn and a door for both characters.
- Levels take the look of the temple you last visited.
- Finishing a custom level does not change your save. The time objective is always 5 minutes.

## How it works

The installer copies `custom-level-loader.js` into the game's `www/js` folder and adds one `<script>` tag to `www/index.html`. No other game files are changed.

## Development

You need Node 24, Python 3 and [notch](https://github.com/mosskernel/notch-cli#installing-a-release) 0.3.0 or later, which runs the tasks.

```
notch run dev-setup   # install the dependencies, linters and git hooks
notch run dev         # install your working copy into the Steam games on this machine, with DevTools on Ctrl+Shift+I (Linux)
```

Run `notch project` to see the other targets, and see [ARCHITECTURE.md](ARCHITECTURE.md) for how the mod fits together.

## License

This project is licensed under the terms of the [LICENSE](LICENSE) file (GNU AGPL v3).
