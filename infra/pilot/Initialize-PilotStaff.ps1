$ErrorActionPreference = 'Stop'
$backend = Join-Path $PSScriptRoot '../../apps/backend'
$vault = Join-Path $backend '.env.aws-pilot-staff.dpapi'
$ca = Join-Path $backend 'certs/global-bundle.pem'
$roles = @('ADMIN', 'ADMISION', 'TESORERIA', 'EVALUADOR', 'COORDINADOR_EXAMEN', 'RESPONSABLE_AULA', 'OPERADOR_RESULTADOS', 'SOPORTE', 'AUDITOR')

if (-not (Test-Path -LiteralPath $vault -PathType Leaf)) {
    $accounts = [ordered]@{}
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        foreach ($role in $roles) {
            $bytes = New-Object byte[] 24
            $rng.GetBytes($bytes)
            $accounts[$role] = @{
                email = "$($role.ToLowerInvariant().Replace('_', '-'))@personal.piloto.sia-unsch.example.invalid"
                password = 'P1!' + [Convert]::ToBase64String($bytes)
            }
        }
        $protected = ConvertTo-SecureString ($accounts | ConvertTo-Json -Compress) -AsPlainText -Force
        $encrypted = ConvertFrom-SecureString $protected
        $stream = [IO.File]::Open($vault, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try {
            $writer = [IO.StreamWriter]::new($stream)
            try { $writer.Write($encrypted) } finally { $writer.Dispose() }
        } finally { $stream.Dispose() }
    } finally { $rng.Dispose() }
}

$secret = ConvertTo-SecureString ([IO.File]::ReadAllText($vault).Trim())
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
$oldCa = $env:DB_SSL_CA
try {
    $env:DB_SSL_CA = (Resolve-Path -LiteralPath $ca).Path
    $accounts = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) | ConvertFrom-Json
    $passwords = [ordered]@{}
    foreach ($role in $roles) { $passwords[$role] = $accounts.PSObject.Properties[$role].Value.password }
    Push-Location -LiteralPath $backend
    try {
        $passwords | ConvertTo-Json -Compress | node --import tsx scripts/seed-demo-staff.ts --pilot
        if ($LASTEXITCODE -ne 0) { throw 'El aprovisionamiento de cuentas del piloto no se completó.' }
    } finally { Pop-Location }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secret.Dispose()
    $env:DB_SSL_CA = $oldCa
    Remove-Variable accounts,passwords -ErrorAction SilentlyContinue
}
