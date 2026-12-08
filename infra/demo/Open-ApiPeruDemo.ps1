[CmdletBinding(DefaultParameterSetName = 'Emitir')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Abrir')][ValidateRange(1, 100)][int]$Cupo,
    [Parameter(ParameterSetName = 'Abrir')][ValidateRange(1, 180)][int]$Minutos = 60,
    [Parameter(Mandatory, ParameterSetName = 'Cerrar')][switch]$Cerrar,
    [ValidatePattern('^https://[a-z0-9-]+\.cloudfront\.net$')][string]$OrigenPiloto
)

$ErrorActionPreference = 'Stop'
$operator = Join-Path $PSScriptRoot 'apiperu-preview-operator.mjs'
$scope = if ($OrigenPiloto) { @('--pilot') } else { @() }
if ($PSCmdlet.ParameterSetName -eq 'Abrir') {
    node $operator open-room $Cupo $Minutos @scope
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo abrir la ventana. Comprueba si ya hay una activa.' }
    return
}
if ($Cerrar) {
    node $operator close-room @scope
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo cerrar la ventana academica.' }
    return
}

$confirmed = Read-Host 'Escribe SI si comprobaste la titularidad y el titular autorizo la consulta academica'
if (([string]$confirmed).Trim() -ine 'SI') { throw 'La consulta requiere autorizacion del titular.' }
$secureDni = Read-Host 'DNI autorizado (entrada enmascarada)' -AsSecureString
$pointer = [IntPtr]::Zero
try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureDni)
    $dni = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
    if ($dni -cnotmatch '^[0-9]{8}$') { throw 'El DNI debe tener ocho digitos.' }
    $code = $dni | node $operator issue-code @scope
    if ($LASTEXITCODE -ne 0 -or $code -cnotmatch '^[A-Za-z0-9._-]{32,1000}$') {
        throw 'No se pudo emitir el codigo. Verifica el acceso AWS y que la ventana academica tenga cupo.'
    }
    Set-Clipboard -Value $code
    Write-Output 'Codigo copiado. Entregalo en privado al titular y limpia el portapapeles al terminar.'
    if ($OrigenPiloto) {
        Write-Output "Enlace comun $OrigenPiloto/inscripcion?acceso=academico"
    } else {
        Write-Output 'Enlace comun https://d1rbkzu153dwg3.cloudfront.net/inscripcion?acceso=academico&ngsw-bypass=1'
    }
} finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $secureDni.Dispose()
    Remove-Variable dni,code -ErrorAction SilentlyContinue
}
