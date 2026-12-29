# Installs the custom level loader into every Fireboy & Watergirl game found in Steam.
# Usage: install.bat [-Uninstall] [-Games "game folder", ...]
param([switch]$Uninstall, [string[]]$Games = @())
$ErrorActionPreference = 'Stop'

$mod = 'custom-level-loader.js'
$anchor = 'src="bower_components/requirejs/require.js"></script>'
$tag = "<script src=`"js/$mod`"></script>"

if (-not $Games) {
    $steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue).SteamPath
    if ($steam) {
        $libraries = Get-Content -Encoding UTF8 "$steam/steamapps/libraryfolders.vdf" |
            Select-String '^\s*"path"\s*"(.*)"\s*$' |
            ForEach-Object { $_.Matches[0].Groups[1].Value.Replace('\\', '\') }
        $Games = @(foreach ($library in $libraries) {
            foreach ($name in 'Fireboy & Watergirl Elements', 'Fireboy & Watergirl Fairy Tales') {
                $game = "$library/steamapps/common/$name"
                if (Test-Path -LiteralPath $game) { $game }
            }
        })
    }
}

if (-not $Games) {
    Write-Host 'No games found. Pass the game folder: install.bat -Games "C:\path\to\Fireboy & Watergirl Elements"'
    exit 1
}

foreach ($game in $Games) {
    $www = "$((Resolve-Path -LiteralPath $game).ProviderPath)/resources/app/www"
    $index = "$www/index.html"
    # .NET instead of Get-Content/Set-Content, which change the encoding and line endings
    $html = if (Test-Path -LiteralPath $index) { [IO.File]::ReadAllText($index) } else { '' }
    if (-not $html.Contains($anchor)) {
        Write-Host "Not a supported game: $game"
        exit 1
    }

    $html = $html.Replace($tag, '')
    if ($Uninstall) {
        [IO.File]::WriteAllText($index, $html)
        Remove-Item -LiteralPath "$www/js/$mod" -ErrorAction SilentlyContinue
        Write-Host "Uninstalled from $game"
    } else {
        Copy-Item -LiteralPath "$PSScriptRoot/$mod" -Destination "$www/js/$mod"
        [IO.File]::WriteAllText($index, $html.Replace($anchor, $anchor + $tag))
        Write-Host "Installed into $game"
    }
}
