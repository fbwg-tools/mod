#!/usr/bin/env bash
# Installs the custom level loader into every Fireboy & Watergirl game found in Steam.
# Usage: ./install.sh [--uninstall | --devtools] [game folder...]
# --devtools is for working on the mod: it also lets Ctrl+Shift+I open the DevTools in the games.
set -euo pipefail

mod=custom-level-loader.js
source_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
anchor='src="bower_components/requirejs/require.js"></script>'
tag="<script src=\"js/$mod\"></script>"
devtools_mark='// fbwg-mod devtools'
devtools_line="require('electron').app.on('browser-window-created', (_, win) => win.webContents.on('before-input-event', \
(_, key) => { if (key.type === 'keyDown' \&\& key.control \&\& key.shift \&\& key.key.toLowerCase() === 'i') \
win.webContents.toggleDevTools() })) $devtools_mark"

uninstall=false
devtools=false
case ${1:-} in
    --uninstall)
        uninstall=true
        shift
        ;;
    --devtools)
        devtools=true
        shift
        ;;
esac

games=("$@")
if [[ ${#games[@]} -eq 0 ]]; then
    for steam in "$HOME/.local/share/Steam" "$HOME/.var/app/com.valvesoftware.Steam/.local/share/Steam" \
        "$HOME/snap/steam/common/.local/share/Steam"; do
        libraries=$steam/steamapps/libraryfolders.vdf
        [[ -f $libraries ]] || continue
        while IFS= read -r library; do
            for name in 'Fireboy & Watergirl Elements' 'Fireboy & Watergirl Fairy Tales'; do
                game=$library/steamapps/common/$name
                if [[ -d $game ]]; then games+=("$game"); fi
            done
        done < <(sed -n 's/^[[:space:]]*"path"[[:space:]]*"\(.*\)"[[:space:]]*$/\1/p' "$libraries")
    done
fi

if [[ ${#games[@]} -eq 0 ]]; then
    echo "No games found. Pass the game folder: $0 \"/path/to/Fireboy & Watergirl Elements\"" >&2
    exit 1
fi

for game in "${games[@]}"; do
    www=$game/resources/app/www
    index=$www/index.html
    main=$game/resources/app/main.js
    if ! grep -qF "$anchor" "$index"; then
        echo "Not a supported game: $game" >&2
        exit 1
    fi

    if $uninstall; then
        sed -i.tmp "s|$tag||" "$index"
        rm -f "$index.tmp" "$www/js/$mod"
        if [[ -f $main ]] && grep -qF "$devtools_mark" "$main"; then
            sed -i.tmp "\|$devtools_mark|d; s|devTools: true /\* fbwg-mod \*/|devTools: false|" "$main"
            rm -f "$main.tmp"
        fi
        echo "Uninstalled from $game"
    else
        cp "$source_dir/$mod" "$www/js/$mod"
        if ! grep -qF "$tag" "$index"; then
            sed -i.tmp "s|$anchor|&$tag|" "$index"
            rm -f "$index.tmp"
        fi
        if $devtools && ! grep -qF "$devtools_mark" "$main"; then
            sed -i.tmp "s|devTools: false|devTools: true /* fbwg-mod */|; 1s|^|$devtools_line\\
|" "$main"
            rm -f "$main.tmp"
        fi
        echo "Installed into $game"
    fi
done
