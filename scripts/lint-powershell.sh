#!/usr/bin/env bash
# Lints the PowerShell installer with PSScriptAnalyzer, when PowerShell is available.
#
# CI is set by GitHub Actions. There, a missing PowerShell is an error.
set -euo pipefail

if ! command -v pwsh >/dev/null; then
    [[ -z ${CI:-} ]] || exit 1

    echo "Skipped install.ps1: pwsh is not installed. CI does lint it."
    exit 0
fi

# Write-Host is fine for an installer that only talks to the user
pwsh -NoProfile -Command 'Invoke-ScriptAnalyzer -Path install.ps1 -ExcludeRule PSAvoidUsingWriteHost -EnableExit'
