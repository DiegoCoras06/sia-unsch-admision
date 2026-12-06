param(
    [Parameter(Mandatory)]
    [ValidatePattern('^activacion-\d{8}@example\.invalid$')]
    [string]$Correo
)

$ErrorActionPreference = 'Stop'
$vault = Join-Path $PSScriptRoot '../../apps/backend/.env.aws-demo-mailbox.dpapi'
if (-not (Test-Path -LiteralPath $vault -PathType Leaf)) { throw 'Falta la clave local cifrada del buzón.' }

Add-Type -AssemblyName System.Windows.Forms
$sealed = ConvertTo-SecureString ([IO.File]::ReadAllText($vault).Trim())
$handle = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sealed)
try {
    $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($handle) | ConvertFrom-Json
    $code = $value.key | node (Join-Path $PSScriptRoot 'read-demo-activation.mjs') $Correo
    if ($LASTEXITCODE -ne 0 -or $code -notmatch '^\d{6}$') { throw 'El buzón aún no tiene un código vigente.' }
    [void][System.Windows.Forms.MessageBox]::Show($code, 'SIA-UNSCH | Código de activación de la demo')
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($handle)
}
