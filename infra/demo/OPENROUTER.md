# OpenRouter en la demo de SIA-UNSCH

## Diagnóstico del 7 de diciembre de 2026

El módulo de asistente ya incluía el puerto `LlmProvider`, el adaptador `OpenRouterProvider` y un proveedor por reglas. La Lambda principal estaba en la VPC de la demo y disponía del endpoint de Lambda compartido por Culqi y SES. Antes de activar OpenRouter, `GET /api/v1/assistant/suggestions` respondió en CloudFront con `aiEnabled: false` y cinco sugerencias. Angular utiliza las mismas rutas del asistente en ambos modos. [Acceso a Internet en Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html)

El presupuesto diario actual consulta el consumo contabilizado al terminar cada respuesta. Varias solicitudes simultáneas pueden superar ese umbral. El adaptador local admite 25 segundos por llamada y una respuesta puede requerir varias llamadas para consultar herramientas. El despliegue requiere un límite previo a la invocación y un tiempo máximo para toda la respuesta, con margen para contestar por reglas.

## Implementación y validación

1. Conservar el asistente y el acceso a `sia_unsch_demo` en el monolito. Añadir un adaptador de `LlmProvider` para invocar, por el endpoint de Lambda existente, una función pequeña fuera de la VPC. Esta función reutilizará `OpenRouterProvider` y tendrá permisos para leer únicamente su secreto de Secrets Manager. La integración seguirá utilizando el mismo componente de Angular y el mismo dominio de CloudFront.
2. Habilitar una prueba temporal para preguntas públicas de la demo, con entradas previstas y sin historial de postulantes. El monolito resolverá las herramientas autorizadas. Los recorridos con identidad, pagos, documentos y expedientes continuarán en modo básico en AWS. El transporte usará un esquema acotado y registrará solo métricas y códigos de error.
3. Aplicar un límite acumulado de **US$0,50** en una llave dedicada de OpenRouter, un límite global de llamadas con el contador PostgreSQL existente y un máximo de tokens por solicitud. El modo básico seguirá disponible si vence la ventana, se alcanza un límite o el proveedor falla. La llave se introducirá de forma privada y permanecerá en Secrets Manager. [Límites y vencimiento de una llave](https://learn.openrouter.ai/courses/first-request/create-an-api-key)
4. Ejecutar Jest y comprobar el límite bajo concurrencia, la exclusión de datos privados y la respuesta por reglas. Revisar `cdk synth` y `cdk diff --method=template` antes de publicar. Confirmar desde Angular una respuesta de IA y otra en modo básico, registrar el consumo observado y comprobar la salud de Api, Culqi y SES.

Las preguntas habilitadas son las sugerencias existentes sobre la tasa para colegio estatal, el calendario y las vacantes de Medicina Humana. La función de transporte recibe solo la pregunta identificada por un código fijo y un subconjunto validado de los datos públicos de admisión. El límite global son 20 llamadas por día UTC y 300 tokens de salida por solicitud. Tras la consulta local, el transporte emplea una sola llamada al proveedor.

## Preparar credenciales y permisos

Crear una llave dedicada en [OpenRouter](https://openrouter.ai/settings/keys) con un límite acumulado de hasta US$0,50, sin reinicio y con vencimiento en un máximo de siete días. El comando verifica estos metadatos y guarda la llave en `sia-unsch/demo/openrouter`. La llave se lee por entrada estándar y se mantiene fuera del historial de PowerShell, Git y CloudFormation.

```powershell
$openRouterToken = Read-Host 'Llave dedicada de OpenRouter' -AsSecureString
$openRouterPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($openRouterToken)
try {
  [Runtime.InteropServices.Marshal]::PtrToStringBSTR($openRouterPointer) | node .\infra\demo\openrouter-operator.mjs prepare-secret
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($openRouterPointer)
  $openRouterToken.Dispose()
}
```

El administrador de IAM aplica las políticas acotadas desde la raíz del repositorio con su perfil administrativo en `$iamProfile`.

```powershell
aws iam put-role-policy --role-name SIAUNSCHDeploymentRole --policy-name SIAUNSCHDemoOpenRouterOperator --policy-document file://infra/iam/SIAUNSCHDemoOpenRouterOperator.json --profile $iamProfile
aws iam put-role-policy --role-name cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2 --policy-name SIAUNSCHDemoOpenRouterMaintenance --policy-document file://infra/iam/SIAUNSCHDemoOpenRouterMaintenance.json --profile $iamProfile
aws iam create-policy-version --policy-arn arn:aws:iam::601068118284:policy/SIAUNSCHRuntimeBoundary --policy-document file://infra/iam/SIAUNSCHRuntimeBoundary.json --set-as-default --profile $iamProfile
```

Conservar los contextos CDK de ApiPeruDev, Culqi y SES. Añadir `enableOpenRouterDemo=true` y `openRouterDemoSecretArn` con el ARN del secreto. Publicar Api con el parámetro `OpenRouterDemoUntil` dentro de la ventana del endpoint. Ejecutar `node .\infra\demo\set-openrouter-demo.mjs enable` después de comprobar la salud de la pila. La variante `disable` retira la activación de la Lambda principal y comprueba que el asistente vuelva a las respuestas por reglas. La llave de OpenRouter puede revocarse desde su panel una vez terminada la prueba. Secrets Manager mantiene el costo del secreto mientras se conserva.

## Rotación local en PowerShell

Desde la raíz del repositorio, usar el script local con una llave nueva de OpenRouter. PowerShell oculta la entrada y el script muestra únicamente el identificador enmascarado de la llave anterior al cambiarla.

```powershell
.\infra\demo\Update-LocalOpenRouter.ps1
```

Cuando `.env.rds` ya tenga la llave nueva, copiarla a `.env` sin pedirla otra vez.

```powershell
.\infra\demo\Update-LocalOpenRouter.ps1 -FromRds
```

El script comprueba que ambos archivos estén ignorados por Git y fuera del índice. Solo cambia la asignación local de `OPENROUTER_API_KEY`. La llave anterior expuesta se revoca por su identificador en el panel del proveedor. Este procedimiento local conserva intacto el secreto de AWS. [Administrar llaves en OpenRouter](https://openrouter.ai/settings/keys)

## Estimación previa al despliegue

| Componente | Incremento estimado |
| --- | --- |
| OpenRouter | Hasta **US$0,50** de saldo existente mediante la llave dedicada. El modelo configurado, `anthropic/claude-haiku-5.5`, admite llamadas a herramientas. |
| AWS | Aproximadamente **US$0,10** antes de créditos por hasta siete días. Un secreto cuesta US$0,40 por treinta días. Las invocaciones, los logs y el tráfico del endpoint existente tienen un costo marginal para la prueba acotada. |
| Total incremental | **US$0,60 estimados** con saldo existente en OpenRouter y el endpoint compartido dentro de su ventana actual. |

El cálculo de AWS presupone conservar el endpoint en la ventana ya autorizada, hasta el 14 de diciembre de 2026 a las 00:07 de Lima. Los créditos de AWS se aplican en AWS. Si se requiere recargar saldo en OpenRouter, extender la ventana del endpoint o mantener el secreto después de ella, revisar el costo antes de hacerlo. [Modelo OpenRouter](https://openrouter.ai/anthropic/claude-haiku-5.5/providers) · [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [Lambda](https://aws.amazon.com/lambda/pricing/) · [PrivateLink](https://aws.amazon.com/privatelink/pricing/)

## Evidencia de preparación

El 7 de diciembre de 2026 el adaptador hizo una consulta desde el equipo local con un monto ficticio y obtuvo el valor esperado. OpenRouter informó el modelo `anthropic/claude-haiku-5.5` y un consumo de **US$0,0000211** para esa respuesta.

## Evidencia en AWS del 7 de diciembre de 2026

| Comprobación | Resultado observado |
| --- | --- |
| CloudFormation | `SiaUnsch-demo-Api` en `UPDATE_COMPLETE`. La configuración efectiva de la Lambda principal se conservó durante el despliegue. |
| Disponibilidad | El portal, la salud de Api, Swagger y OpenAPI respondieron HTTP 200. Las sugerencias del asistente confirmaron `aiEnabled: true`. |
| Preguntas públicas desde Angular | Tasa de colegio estatal, fechas de inscripción y vacantes de Medicina Humana respondieron con `mode: ia` y una fuente oficial por pregunta. |
| Consulta personal desde Angular | «¿Cómo va mi inscripción?» respondió con `mode: basico` y orientó al formulario privado de consulta. |
| Consumo registrado | El contador diario pasó de cero a tres respuestas con IA. El consumo registrado por el asistente fue **US$0,000505** en la ventana de prueba. |
| Endpoint privado | Disponible en la misma zona, con un permiso separado para cada integración de Culqi, SES y OpenRouter. |
| Regresión | Identidad sintética HTTP 200, vista previa de identidad real sin invitación HTTP 403, consulta de pago previo HTTP 200 con inscripción `APTA` y Worker conectado por TLS a `sia_unsch_demo`. |

La primera comprobación tras activar OpenRouter revirtió el cambio de configuración. El operador ahora comprueba que la Lambda esté activa y reintenta la verificación de salud y del modo del asistente durante la transición. El segundo intento dejó la función habilitada y permitió completar la prueba de Angular.

La activación de OpenRouter termina el 14 de diciembre de 2026 a las 00:07 de Lima (`05:07 UTC`). El asistente recupera automáticamente el modo básico. Para probarlo antes del cierre, abrir el asistente en el portal y elegir una de las tres preguntas públicas indicadas en la tabla. [Portal SIA-UNSCH](https://d1rbkzu153dwg3.cloudfront.net/)
