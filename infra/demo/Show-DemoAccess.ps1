param(
    [ValidateSet('POSTULANTE', 'POSTULANTE_ACTIVADO', 'ADMIN', 'ADMISION', 'TESORERIA', 'EVALUADOR', 'COORDINADOR_EXAMEN', 'RESPONSABLE_AULA', 'OPERADOR_RESULTADOS', 'SOPORTE', 'AUDITOR')]
    [string]$Rol = 'POSTULANTE',
    [switch]$Piloto
)

$ErrorActionPreference = 'Stop'

function Get-DemoTotp([string]$Secret, [long]$Timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) {
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    $bytes = [Collections.Generic.List[byte]]::new()
    $bits = 0
    $buffer = 0
    foreach ($character in $Secret.ToUpperInvariant().TrimEnd('=').ToCharArray()) {
        $symbol = $alphabet.IndexOf($character)
        if ($symbol -lt 0) { throw 'El segundo factor local tiene un formato incorrecto.' }
        $buffer = ($buffer -shl 5) -bor $symbol
        $bits += 5
        if ($bits -ge 8) {
            $bits -= 8
            $bytes.Add([byte](($buffer -shr $bits) -band 255))
            $buffer = $buffer -band ((1 -shl $bits) - 1)
        }
    }

    $counter = [BitConverter]::GetBytes([long][Math]::Floor($Timestamp / 30))
    if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($counter) }
    $hmac = [Security.Cryptography.HMACSHA1]::new($bytes.ToArray())
    try {
        $hash = $hmac.ComputeHash($counter)
    } finally {
        $hmac.Dispose()
        $bytes.Clear()
    }
    $offset = $hash[-1] -band 15
    $number = (([int]$hash[$offset] -band 127) -shl 24) -bor ([int]$hash[$offset + 1] -shl 16) -bor ([int]$hash[$offset + 2] -shl 8) -bor [int]$hash[$offset + 3]
    return [pscustomobject]@{ Codigo = ($number % 1000000).ToString('D6'); Tiempo = 30 - ($Timestamp % 30) }
}

$name = switch ($Rol) {
    'POSTULANTE' { '.env.aws-demo-access.dpapi' }
    'POSTULANTE_ACTIVADO' { '.env.aws-demo-window-access.dpapi' }
    default { '.env.aws-demo-staff.dpapi' }
}
if ($Piloto) {
    if ($Rol -in @('POSTULANTE', 'POSTULANTE_ACTIVADO')) { throw 'Este acceso protegido del piloto corresponde al personal.' }
    $name = '.env.aws-pilot-staff.dpapi'
}
$credentialPath = Join-Path $PSScriptRoot "../../apps/backend/$name"
if (-not (Test-Path -LiteralPath $credentialPath -PathType Leaf)) {
    throw 'No se encontró el archivo local cifrado para la cuenta sintética.'
}

Add-Type -AssemblyName System.Windows.Forms
$protected = ConvertTo-SecureString ([IO.File]::ReadAllText($credentialPath).Trim())
$memory = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($protected)
try {
    $access = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($memory) | ConvertFrom-Json
    if ($Rol -in @('POSTULANTE', 'POSTULANTE_ACTIVADO')) {
        $message = "Usuario: $($access.usuario)`r`nContraseña: $($access.contrasena)"
    } else {
        $staff = $access.PSObject.Properties[$Rol].Value
        if (-not $staff) { throw "El rol sintético $Rol aún no está disponible en este equipo." }
        $message = "Correo: $($staff.email)`r`nContraseña: $($staff.password)"
        if ($staff.totpSecret) {
            $totp = Get-DemoTotp $staff.totpSecret
            $message += "`r`nCódigo de segundo factor: $($totp.Codigo) (vence en $($totp.Tiempo) s)"
        }
    }
    [void][System.Windows.Forms.MessageBox]::Show($message, "SIA-UNSCH | Cuenta sintética $Rol", [System.Windows.Forms.MessageBoxButtons]::OK)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($memory)
}
