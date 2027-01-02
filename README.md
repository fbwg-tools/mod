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

To uninstall, run `install.bat -Uninstall` or `./install.sh --uninstall`. This keeps your [downloaded levels](#downloaded-levels).

## Use

Click **Custom** on the main menu to open the list of levels from the [levels site](https://fbwg-tools.github.io/levels/). Search by name or maker, and click a level to play it. When you finish or quit the level, you return to the list.

The list under **All levels** needs an internet connection. A new level can take about 10 minutes to show up. Levels that you downloaded also work offline.

To play a level that is not in the list, click **Load your own...**. Paste level JSON and click **Play**, or click **Open file...** to play a `.json` file. This also works offline, and leads back to the main menu afterwards.

### Downloaded levels

A level from the list is saved on your computer when you play it. To save one without playing it, click **Download** next to it. The **Downloaded** tab lists the levels you have, and works without internet.

Click a downloaded level, in either tab, to open its own screen:

- **Play** starts the level as you have it, also offline.
- **Refresh level** checks whether the maker changed the level, and downloads the new version if so. This needs an internet connection. Levels never update by themselves.
- **Remove** deletes the level from your computer, after asking.

In the lists, **Update available** means that the level on the site differs from yours. **No longer online** means that it is gone from the site. You can still play it, but once you remove it you can't download it again.

The levels are `.json` files, in a folder per maker:

- **Windows:** `%APPDATA%\fbwg-mod\levels`, shared by both games.
- **Linux, with Proton:** a separate folder for each game, in the Steam library that the game is in:
    - Elements: `steamapps/compatdata/1003480/pfx/drive_c/users/steamuser/AppData/Roaming/fbwg-mod/levels`
    - Fairy Tales: `steamapps/compatdata/1781350/pfx/drive_c/users/steamuser/AppData/Roaming/fbwg-mod/levels`

Uninstalling the mod keeps this folder. Delete it yourself if you don't want the levels any more.

### About custom levels

- Levels use the format of [FBWG-Editor](https://github.com/twboom/FBWG-Editor), which is also that of the games' own levels.
- A level needs `Ground`, `Chars` and `Objects` layers, and a spawn and a door for both characters.
- Levels take the look of the temple you last visited.
- Finishing a custom level does not change your save. The time objective is always 5 minutes.

## How it works

The installer copies `custom-level-loader.js` into the game's `www/js` folder and adds one `<script>` tag to `www/index.html`. No other game files are changed. While you play, the mod only writes your [downloaded levels](#downloaded-levels), outside the game's folder.

## Development

You need Node 24, Python 3 and [notch](https://github.com/mosskernel/notch-cli#installing-a-release) 0.3.0 or later, which runs the tasks.

```
notch run dev-setup   # install the dependencies, linters and git hooks
notch run dev         # install your working copy into the Steam games on this machine, with DevTools on Ctrl+Shift+I (Linux)
```

Run `notch project` to see the other targets, and see [ARCHITECTURE.md](ARCHITECTURE.md) for how the mod fits together.

## License

This project is licensed under the terms of the [LICENSE](LICENSE) file (GNU AGPL v3).
