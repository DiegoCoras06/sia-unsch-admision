$ErrorActionPreference = 'Stop'

$credentialPath = Join-Path $PSScriptRoot '../../apps/backend/.env.aws-demo-access.dpapi'
if (-not (Test-Path -LiteralPath $credentialPath -PathType Leaf)) {
    throw 'No se encontró el archivo local cifrado para la cuenta sintética.'
}

Add-Type -AssemblyName System.Windows.Forms
$protected = ConvertTo-SecureString ([IO.File]::ReadAllText($credentialPath).Trim())
$memory = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($protected)
try {
    $access = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($memory) | ConvertFrom-Json
    [void][System.Windows.Forms.MessageBox]::Show(
        "Usuario: $($access.usuario)`r`nContraseña: $($access.contrasena)",
        'SIA-UNSCH | Cuenta sintética de postulante',
        [System.Windows.Forms.MessageBoxButtons]::OK
    )
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($memory)
}
