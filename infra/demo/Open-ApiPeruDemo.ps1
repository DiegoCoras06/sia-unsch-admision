[CmdletBinding()]
param([switch]$CopiarEnlace)

$ErrorActionPreference = 'Stop'
$consent = Read-Host 'Titular del DNI, escribe SI para autorizar la consulta de prueba y un posible reintento'
if ($consent.Trim() -ine 'SI') { throw 'Se requiere la autorizacion del titular.' }

$secureDni = Read-Host 'Ingresa tu propio DNI (8 digitos)' -AsSecureString
$pointer = [IntPtr]::Zero
try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureDni)
    $dni = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
    if ($dni -cnotmatch '^[0-9]{8}$') { throw 'El DNI debe tener exactamente ocho digitos.' }

    $operator = Join-Path $PSScriptRoot 'apiperu-preview-operator.mjs'
    $link = $dni | node $operator issue-link
    if ($LASTEXITCODE -ne 0 -or $link -cnotmatch '^https://d1rbkzu153dwg3\.cloudfront\.net/inscripcion#dni-demo=[A-Za-z0-9._%~-]+$') {
        throw 'No se pudo emitir la invitacion. Revisa el perfil AWS y el permiso de invocacion.'
    }

    if ($CopiarEnlace) {
        Set-Clipboard -Value $link
        Write-Output 'Entrega el enlace en privado al titular y limpia el portapapeles cuando termine.'
    } else {
        Start-Process -FilePath $link
        Write-Output 'Vista previa abierta. Marca el consentimiento y escribe tu propio DNI.'
    }
    Write-Output 'La invitacion vence en cinco minutos. La sesion permite una consulta y un reintento.'
} finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $secureDni.Dispose()
    Remove-Variable dni,link -ErrorAction SilentlyContinue
}
