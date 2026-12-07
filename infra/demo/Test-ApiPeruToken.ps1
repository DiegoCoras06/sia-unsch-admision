[CmdletBinding()]
param([switch]$PrepararAws)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$confirmed = Read-Host 'Escribe SI si el titular autoriza la prueba de ApiPeruDev y, con PrepararAws, una consulta controlada en AWS'
if ($confirmed.Trim() -ine 'SI') { throw 'La prueba requiere autorizacion del titular.' }
$secureToken = Read-Host 'Token de ApiPeruDev' -AsSecureString
$secureDni = Read-Host 'DNI propio o de un titular que autorizó esta única prueba' -AsSecureString
$tokenPointer = [IntPtr]::Zero
$dniPointer = [IntPtr]::Zero
$client = $null
$request = $null
$response = $null
try {
    $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
    $dniPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureDni)
    $tokenValue = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer).Trim()
    $dniValue = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($dniPointer).Trim()
    if ($tokenValue.Length -lt 8 -or $tokenValue -match '\s') { throw 'El token está vacío o tiene espacios.' }
    if ($dniValue -notmatch '^\d{8}$' -or $dniValue -match '^999000(0[1-9]|[1-4]\d|50)$') {
        throw 'Usa un DNI válido y autorizado. El catálogo sintético se prueba en el portal.'
    }

    $network = [Net.Http.HttpClientHandler]::new()
    $network.AllowAutoRedirect = $false
    $client = [Net.Http.HttpClient]::new($network)
    $client.Timeout = [TimeSpan]::FromSeconds(12)
    $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Post, 'https://api.apiperu.dev/dni')
    $request.Headers.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $tokenValue)
    $request.Headers.Accept.ParseAdd('application/json')
    $body = @{ dni = $dniValue } | ConvertTo-Json -Compress
    $request.Content = [Net.Http.StringContent]::new($body, [Text.Encoding]::UTF8, 'application/json')
    try {
        $response = $client.SendAsync($request).GetAwaiter().GetResult()
    } catch {
        throw 'No se recibió una respuesta HTTPS del proveedor.'
    }

    $statusCode = [int]$response.StatusCode
    switch ($statusCode) {
        200 {
            try {
                $result = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
            } catch {
                throw 'ApiPeru devolvió HTTP 200 con un formato de respuesta inesperado.'
            }
            if ($result.success -ne $true -or -not $result.data.nombres -or $result.data.numero -ne $dniValue) {
                throw 'ApiPeru devolvió HTTP 200 sin una coincidencia válida con el documento.'
            }
            [pscustomobject]@{
                HTTP = $statusCode
                Resultado = 'Token aceptado. Consulta disponible.'
                Nombres = [bool]$result.data.nombres
                ApellidoPaterno = [bool]$result.data.apellido_paterno
                ApellidoMaterno = [bool]$result.data.apellido_materno
                NombreCompleto = [bool]$result.data.nombre_completo
                DigitoVerificador = $null -ne $result.data.codigo_verificacion
            }
            if ($PrepararAws) {
                $localVault = Join-Path $PSScriptRoot '../../apps/backend/.env.aws-apiperu-preflight.dpapi'
                $payload = @{ token = $tokenValue; dni = $dniValue; verifiedAt = [DateTimeOffset]::UtcNow.ToString('o') } | ConvertTo-Json -Compress
                $protected = ConvertTo-SecureString -String $payload -AsPlainText -Force
                try {
                    [IO.File]::WriteAllText($localVault, (ConvertFrom-SecureString -SecureString $protected))
                } finally { $protected.Dispose() }
                Write-Output 'Prueba confirmada. Credenciales de entrega cifradas para esta cuenta de Windows.'
            }
        }
        400 { Write-Output 'HTTP 400. El proveedor rechazó el formato del documento.' }
        401 { Write-Output 'HTTP 401. Revisa el token y la verificación de la cuenta.' }
        403 { Write-Output 'HTTP 403. Revisa alcance del token, plan y restricciones de IP o dominio.' }
        404 { Write-Output 'HTTP 404. Sin coincidencia en la fuente de datos.' }
        429 { Write-Output 'HTTP 429. Revisa el saldo y los límites en el panel de ApiPeruDev.' }
        503 { Write-Output 'HTTP 503. El proveedor no está disponible por el momento.' }
        default { Write-Output "HTTP $statusCode. La consulta no se confirmó." }
    }
} finally {
    if ($response) { $response.Dispose() }
    if ($request) { $request.Dispose() }
    if ($client) { $client.Dispose() }
    if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
    if ($dniPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($dniPointer) }
    Remove-Variable tokenValue,dniValue,body,result,payload -ErrorAction SilentlyContinue
    $secureToken.Dispose()
    $secureDni.Dispose()
}
