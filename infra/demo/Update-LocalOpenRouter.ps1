param([switch]$FromRds)

$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$local = 'apps/backend/.env'
$rds = 'apps/backend/.env.rds'
$targets = @($local, $rds)
$binding = [regex]'(?m)^(?<prefix>[ \t]*OPENROUTER_API_KEY[ \t]*=[ \t]*)(?<value>[^\r\n]*)'
$keyPattern = '^sk-or-v1-[a-f0-9]{32,128}$'
$fileKey = [regex]'^\s*(?<quote>[''"]?)(?<key>sk-or-v1-[a-f0-9]{32,128})\k<quote>[ \t]*(?:#.*)?$'

Push-Location -LiteralPath $repo
try {
    $sources = @{}
    $resolved = @{}
    foreach ($file in $targets) {
        git check-ignore --quiet -- $file
        if ($LASTEXITCODE -ne 0 -or @(git ls-files -- $file).Count -gt 0) {
            throw "El archivo debe estar ignorado y fuera del indice de Git: $file"
        }
        $resolved[$file] = Join-Path $repo $file
        $sources[$file] = [IO.File]::ReadAllText($resolved[$file])
        if ($binding.Matches($sources[$file]).Count -ne 1) {
            throw "Se requiere una asignacion unica de OPENROUTER_API_KEY en $file."
        }
    }

    $old = $fileKey.Match($binding.Match($sources[$local]).Groups['value'].Value).Groups['key'].Value
    if ($FromRds) {
        $key = $fileKey.Match($binding.Match($sources[$rds]).Groups['value'].Value).Groups['key'].Value
        $targets = @($local)
    } else {
        $protected = Read-Host 'Nueva llave local de OpenRouter' -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($protected)
        try {
            $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
            $protected.Dispose()
        }
    }
    if ($key -cnotmatch $keyPattern) { throw 'Formato de llave de OpenRouter no valido.' }

    $attempted = @()
    try {
        foreach ($file in $targets) {
            $next = $binding.Replace($sources[$file], {
                param($match)
                $match.Groups['prefix'].Value + $key
            }, 1)
            if ($next -ceq $sources[$file]) { continue }
            $attempted += $file
            [IO.File]::WriteAllText($resolved[$file], $next)
        }
    } catch {
        foreach ($file in $attempted) { [IO.File]::WriteAllText($resolved[$file], $sources[$file]) }
        throw
    }

    if ($old -and $old -cne $key) {
        "Llave anterior en .env: sk-or-v1-...$($old.Substring($old.Length - 4))"
    }
    "Llave local sincronizada en .env y .env.rds."
} finally {
    $key = $null
    $old = $null
    $sources = $null
    Pop-Location
}
