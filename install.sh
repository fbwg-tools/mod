#!/usr/bin/env bash
# Installs the custom level loader into every Fireboy & Watergirl game found in Steam.
# Usage: ./install.sh [--uninstall] [game folder...]
set -euo pipefail

mod=custom-level-loader.js
source_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
anchor='src="bower_components/requirejs/require.js"></script>'
tag="<script src=\"js/$mod\"></script>"

uninstall=false
if [[ ${1:-} == --uninstall ]]; then
    uninstall=true
    shift
fi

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
    if ! grep -qF "$anchor" "$index"; then
        echo "Not a supported game: $game" >&2
        exit 1
    fi

    if $uninstall; then
        sed -i.tmp "s|$tag||" "$index"
        rm -f "$index.tmp" "$www/js/$mod"
        echo "Uninstalled from $game"
    else
        cp "$source_dir/$mod" "$www/js/$mod"
        if ! grep -qF "$tag" "$index"; then
            sed -i.tmp "s|$anchor|&$tag|" "$index"
            rm -f "$index.tmp"
        fi
        echo "Installed into $game"
    fi
done
