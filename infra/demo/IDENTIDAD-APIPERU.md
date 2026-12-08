# Autocompletado controlado de DNI en AWS

La inscripción pública en `/inscripcion` conserva el catálogo de 50 DNI de prueba y la escritura manual. Una invitación académica permite al titular abrir una sesión en el mismo formulario. La invitación dura cinco minutos y se canjea una sola vez. La sesión dura diez minutos y admite la consulta inicial y una consulta adicional del mismo DNI. La vista previa muestra los resultados sin guardar una inscripción. La API de la demo acepta nuevas inscripciones y cuentas únicamente con DNI sintéticos.

La consulta devuelve nombres y apellidos y, cuando ApiPeruDev los informa, el nombre completo y el dígito verificador. La consulta de este proveedor usa el padrón reducido de SUNAT y otras fuentes públicas. El formulario permite escribir los campos manualmente si no hay coincidencia o el proveedor falla. [Contrato de consulta DNI](https://docs.apiperu.dev/referencia/consultar-dni/)

## Preparar o reemplazar el token en PowerShell

Ejecutar este comando desde `D:\proyectofinal`.

```powershell
.\infra\demo\Test-ApiPeruToken.ps1 -PrepararAws
```

Confirmar el consentimiento con `SI`. Introducir el valor de `SIA-UNSCH-AWS` y el DNI autorizado en las entradas enmascaradas. El script imprime el estado HTTP y la presencia de los campos, sin mostrar sus valores. Con una coincidencia válida guarda un registro temporal cifrado por DPAPI, ligado a la cuenta actual de Windows y excluido de Git. Si solo se quiere comprobar el token, ejecutar el mismo script sin `-PrepararAws`.

El operador copia el token verificado a Secrets Manager con el siguiente comando. El DNI queda fuera del secreto. El comando imprime únicamente el ARN y si el secreto se creó o actualizó.

```powershell
node .\infra\demo\apiperu-preview-operator.mjs prepare-secret
```

## Componentes y permisos

```mermaid
flowchart LR
  Admin[Operador autorizado por IAM] -->|Emite invitación cifrada| Identity[Lambda de vista previa]
  Applicant[Formulario Angular] -->|HTTPS y consentimiento| Gateway[CloudFront y API Gateway existentes]
  Gateway -->|Ruta POST de vista previa| Identity
  Gateway -->|Resto de rutas| Api[Monolito modular existente]
  Identity -->|Escritura condicional de marcador vacío| S3[S3 privado existente]
  Identity -->|Lee un secreto| SM[Secrets Manager]
  Identity -->|Consulta HTTPS del DNI autorizado| External[ApiPeruDev]
```

El operador confirma que posee el consentimiento del titular. La emisión requiere `lambda:InvokeFunction` sobre la nueva función y el controlador distingue esa invocación de un evento HTTP. La invitación cifrada circula en el fragmento de la URL y Angular la retira de la barra de direcciones. El canje usa una escritura condicional en `sia-unsch-demo/identity-tickets/`, sin DNI, token ni nombres en el marcador. La consulta evita registros de proveedor y de PII, conserva `Cache-Control: no-store` y se ejecuta fuera de la VPC. [Escrituras condicionales de S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html) · [Conectividad de Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html)

Usar [SIAUNSCHDemoIdentityPreviewOperator](../iam/SIAUNSCHDemoIdentityPreviewOperator.json) en `SIAUNSCHDeploymentRole`. El [límite de ejecución](../iam/SIAUNSCHRuntimeBoundary.json) permite la lectura del secreto solo a `SiaUnsch-demo-Api-IdentityPreview`. El rol de ejecución declara únicamente el secreto, los logs de la función y el prefijo de marcadores. API Gateway reutiliza su etapa actual. La infraestructura de identidad queda desactivada en CDK salvo que se configure explícitamente.

Actualizar la política insertada [SIAUNSCHDemoIdentityPreviewMaintenance](../iam/SIAUNSCHDemoIdentityPreviewMaintenance.json) del rol de ejecución de CloudFormation `cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2`. La configuración y el código solo pueden actualizarse en `SiaUnsch-demo-Api-IdentityPreview`. Si falta `lambda:UpdateFunctionCode` y Api queda en `UPDATE_ROLLBACK_FAILED`, aplicar el permiso, continuar la reversión sin omitir recursos y esperar `UPDATE_ROLLBACK_COMPLETE` antes de volver a crear el conjunto de cambios de Api. Publicar Angular después de validar la API.

## Despliegue y prueba

1. Compilar contratos, backend y Angular. Mantener el contexto de la demo y pasar `enableIdentityPreview=true`, `identityPreviewSecretArn=<ARN>` e `identityPreviewBucket=admision-unsch-documentos-2027`.
2. Ejecutar `cdk synth` y `cdk diff --method=template`. Verificar que la API existente permanece en su pila, que el nuevo recurso de identidad carece de configuración de VPC y que el resto del cambio se limita a la actualización de código y publicación de Angular previstas.
3. Al actualizar Api, pasar `--parameters SiaUnsch-demo-Api:IdentityPreviewOrigin=https://d1rbkzu153dwg3.cloudfront.net`. Comprobar el valor en CloudFormation. El parámetro `IdentityPreviewOrigin` solo configura la Lambda de identidad. `FrontendOrigin` pertenece a la Lambda principal y se conserva durante este despliegue.
4. Validar primero `/api/v1/health/ready` y una identidad sintética en `/inscripcion`. Confirmar que la ruta de vista previa rechaza solicitudes sin invitación. Emitir una invitación para el DNI autorizado por vía IAM y comprobar en Angular la presencia de los campos y el rechazo del segundo canje. Conservar solo estados de respuesta, sin capturas de los datos personales. Retirar el archivo temporal DPAPI local una vez completada la prueba.

## Demostración con el titular

En PowerShell, desde el repositorio y con el perfil `sia-unsch-deploy` configurado, ejecuta:

```powershell
.\infra\demo\Open-ApiPeruDemo.ps1
```

1. El titular escribe `SI` y su propio DNI en la terminal enmascarada. El operador confirma que está entregando el enlace al titular. El comando usa la Lambda y el secreto ya configurados en AWS.
2. En el formulario, el titular marca el consentimiento y escribe su DNI. Al llegar a ocho dígitos se inicia la consulta y se completan los nombres y apellidos. Si escribe primero el DNI, la consulta se inicia al marcar el consentimiento.
3. Si ApiPeruDev falla temporalmente, usa **Reintentar consulta** en la misma sesión. También se puede volver a escribir el mismo DNI durante esos diez minutos. Si escribe otro DNI al abrir la sesión, la invitación se consume y el servidor rechaza la consulta.
4. Cierra la vista al terminar. Abre una nueva ventana con un DNI sintético, por ejemplo `99900047`, para mostrar la inscripción, los pagos y los demás módulos.

Si el titular usa otro equipo, agrega `-CopiarEnlace` y entrégale el enlace en privado mientras esté vigente. El script mantiene el DNI fuera del historial de comandos y el enlace fuera de la salida de la terminal. Limpiar el portapapeles al terminar.

## Diferencias con la versión local original

- Antes de `7db1c09`, Angular enviaba el DNI a Express al escribir ocho dígitos. Con `IDENTITY_PROVIDER=apiperu`, el backend local consultaba ApiPeruDev directamente.
- La configuración inicial de Lambda fijó `IDENTITY_PROVIDER=mock`. `7db1c09` limitó el autocompletado público al catálogo sintético y protegió la base de demostración contra el registro de DNI reales. `ce50561` añadió una Lambda independiente para consultar ApiPeruDev con invitación de un solo uso.
- La sesión académica recupera el disparo automático tras el consentimiento. La invitación y la sesión cifrada tienen propósitos distintos. La sesión queda en memoria del formulario. Los marcadores en el bucket existente contienen únicamente identificadores aleatorios y su escritura condicional limita las solicitudes simultáneas.

## Validación local

- Jest con cobertura ejecutó 356 pruebas en 50 suites, incluidas las pruebas de autorización, consumo único, concurrencia y ausencia del proveedor. La cobertura total fue 92,09 % de líneas y 78,93 % de ramas.
- CDK aprobó 16 pruebas de infraestructura. La síntesis y la comparación por plantilla se realizaron con el perfil de despliegue sobre Api y Web.
- Angular se comprobó en Edge con respuestas locales de prueba en tres escenarios. Se verificaron el autocompletado sintético, la consulta con consentimiento y la captura manual tras un fallo.

## Evidencia en AWS del 6 de diciembre de 2026

- La consulta autorizada de prevalidación desde PowerShell confirmó el token ante ApiPeruDev. El secreto dedicado se creó en Ohio.
- CloudFormation publicó Api y Web con la distribución existente. Salud y consulta sintética respondieron `200` y la consulta sin invitación respondió `403`.
- El primer recorrido con invitación encontró el origen provisional y devolvió `403`. CloudFormation rechazó el intento de actualización por `lambda:UpdateFunctionConfiguration` y entró en `UPDATE_ROLLBACK_FAILED`.
- Tras aplicar la política acotada, CloudFormation completó la reversión sin omitir recursos. Durante la reversión la Lambda principal recibió la configuración base de la plantilla y la API respondió `500`. Se restauró la configuración de `sia_unsch_demo` desde el respaldo cifrado, contrastado con el Worker, y el endpoint de salud volvió a responder `200`. El origen de identidad se separó para evitar que su modificación vuelva a actualizar la Lambda principal.
- La pila Api terminó en `UPDATE_COMPLETE` con `IdentityPreviewOrigin=https://d1rbkzu153dwg3.cloudfront.net`. El ajuste solo cambió la configuración de la Lambda de identidad. La configuración de la Lambda principal coincidió con la verificada antes de la actualización.

| Recorrido en AWS | Resultado observado |
| --- | --- |
| Formulario con un DNI sintético | Angular completó los nombres y mantuvo oculta la acción de consulta autorizada. |
| Formulario sin coincidencia | Angular permitió completar manualmente los nombres con datos ficticios. |
| Consulta real con consentimiento | `200` en Angular. Los nombres y ambos apellidos quedaron visibles. El navegador retiró el fragmento de invitación y no guardó el DNI en el borrador local. |
| Consulta sin invitación y segundo uso de la misma invitación | `403` en ambos casos. |
| Portal, salud, Swagger y OpenAPI | `200`. OpenAPI publicó 194 rutas. |

Los recorridos se ejecutaron en contextos nuevos de Edge. La evidencia conserva estados de respuesta y presencia de campos, sin valores personales.

## Permisos después de la demostración

La revisión de IAM confirmó que las políticas temporales `SIAUNSCHBootstrapTemporary`, `SIAUNSCHDemoNetworkTemporary`, `SIAUNSCHDemoApiValidationTemporary` y `SIAUNSCHDemoOperationsTemporary` ya estaban desasociadas del operador.

| Política | Tratamiento recomendado |
| --- | --- |
| `SIAUNSCHDemoApiRecoveryTemporary` | Candidata a retiro al cerrar la recuperación. Permite el etiquetado durante la creación de una API HTTP y la limpieza del rol de un intento anterior. Si se planifica recrear la API, revisar antes los permisos específicos para esa operación. |
| `SIAUNSCHDemoIdentityPreviewOperator` | Conservar la invocación acotada mientras el operador necesite emitir invitaciones. Retirar `CreateSecret`, `TagResource` y `PutSecretValue` cuando termine la carga o rotación de credenciales. Al cerrar las consultas reales de demostración, se puede desasociar toda la política del operador. |
| `SIAUNSCHDemoIdentityPreviewMaintenance` y `SIAUNSCHRuntimeBoundary` | Conservar para actualizaciones y reversiones de la Lambda, y para la lectura del secreto durante la ejecución, respectivamente. |

## Costos y fases posteriores

Para pocas consultas en una semana académica, el incremento estimado es de **US$0,10 antes de créditos**. El secreto cuesta US$0,40 por mes, prorrateado. Lambda, API Gateway, S3 y logs aportan un monto pequeño por consumo. Se reutilizan RDS, S3 de documentos, CloudFront y la API HTTP existentes. No se necesita NAT Gateway. [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [AWS Lambda](https://aws.amazon.com/lambda/pricing/) · [API Gateway](https://aws.amazon.com/api-gateway/pricing/) · [Amazon S3](https://aws.amazon.com/s3/pricing/)

La [preparación de Culqi sandbox](CULQI-SANDBOX.md) documenta el alcance y los costos antes del aprovisionamiento. SES debe usar identidades autorizadas por su sandbox regional. OpenRouter requiere un límite explícito de gasto y una prueba de retorno al proveedor básico.
