# Autocompletado controlado de DNI en AWS

La inscripción pública en `/inscripcion` conserva el catálogo de 50 DNI de ejemplo y la escritura manual. El acceso académico se habilita en una ventana privada con un cupo común. El titular activa su sesión antes de entrar al formulario. En la inscripción, los ocho dígitos disparan la consulta automática y el DNI debe coincidir con el autorizado. La sesión admite hasta dos consultas, sigue activa al recargar y vence cuando se cierra la ventana. La vista previa muestra los resultados sin guardar una inscripción. La API de la demo acepta nuevas inscripciones y cuentas con DNI sintéticos.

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
  Admin[Operador autorizado por IAM] -->|Abre ventana y emite código| Identity[Lambda de vista previa]
  Applicant[Formulario Angular] -->|HTTPS y cookie de sesión| Gateway[CloudFront y API Gateway existentes]
  Gateway -->|Ruta POST de vista previa| Identity
  Gateway -->|Resto de rutas| Api[Monolito modular existente]
  Identity -->|Cupo compartido y marcadores vacíos| S3[S3 privado existente]
  Identity -->|Lee un secreto| SM[Secrets Manager]
  Identity -->|Consulta HTTPS del DNI autorizado| External[ApiPeruDev]
```

El operador verifica la titularidad y confirma el consentimiento. Abrir la ventana y emitir un código requiere `lambda:InvokeFunction` sobre la Lambda de identidad. El titular canjea el código una vez antes de entrar al formulario. El servidor emite una cookie `HttpOnly`, `Secure` y `SameSite=Strict` que permite recargar la página. El DNI se verifica contra un HMAC dentro de la credencial cifrada. El cupo se descuenta mediante `If-Match` antes de llamar a ApiPeruDev. Los marcadores de uso son objetos vacíos. El objeto `academic-window.json` contiene el identificador de ventana, el vencimiento y el saldo. El flujo evita escribir nombres en PostgreSQL, borradores, URLs y logs. [Escrituras condicionales de S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html) · [Cookies de API Gateway HTTP](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html)

Usar [SIAUNSCHDemoIdentityPreviewOperator](../iam/SIAUNSCHDemoIdentityPreviewOperator.json) en `SIAUNSCHDeploymentRole`. El [límite de ejecución](../iam/SIAUNSCHRuntimeBoundary.json) permite a `SiaUnsch-demo-Api-IdentityPreview` leer su secreto. La política de la función conserva la escritura condicional de marcadores y permite leer y actualizar condicionalmente el único objeto de cupo. API Gateway reutiliza su etapa y ruta actuales. `APP_ENV=demo` permanece en la API principal.

Actualizar la política insertada [SIAUNSCHDemoIdentityPreviewMaintenance](../iam/SIAUNSCHDemoIdentityPreviewMaintenance.json) del rol de ejecución de CloudFormation `cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2`. La configuración y el código solo pueden actualizarse en `SiaUnsch-demo-Api-IdentityPreview`. Si falta `lambda:UpdateFunctionCode` y Api queda en `UPDATE_ROLLBACK_FAILED`, aplicar el permiso, continuar la reversión sin omitir recursos y esperar `UPDATE_ROLLBACK_COMPLETE` antes de volver a crear el conjunto de cambios de Api. Publicar Angular después de validar la API.

## Despliegue y prueba

1. Compilar contratos, backend y Angular. Mantener el contexto de la demo y pasar `enableIdentityPreview=true`, `identityPreviewSecretArn=<ARN>` e `identityPreviewBucket=admision-unsch-documentos-2027`.
2. Ejecutar `cdk synth` y `cdk diff --method=template`. Verificar que la API existente permanece en su pila, que el nuevo recurso de identidad carece de configuración de VPC y que el resto del cambio se limita a la actualización de código y publicación de Angular previstas.
3. Al actualizar Api, pasar `--parameters SiaUnsch-demo-Api:IdentityPreviewOrigin=https://d1rbkzu153dwg3.cloudfront.net`. Comprobar el valor en CloudFormation. El parámetro `IdentityPreviewOrigin` solo configura la Lambda de identidad. `FrontendOrigin` pertenece a la Lambda principal y se conserva durante este despliegue.
4. Validar primero `/api/v1/health/ready` y una identidad sintética en `/inscripcion`. Abrir el acceso académico y comprobar en Angular que rechaza consultas sin sesión, un segundo canje del mismo código y un DNI diferente al vinculado. Con el titular presente, verificar el autocompletado antes y después de recargar. Conservar solo estados y resultados de las comprobaciones, sin capturas de datos personales.

## Demostración con el titular

El operador abre una sola ventana desde PowerShell con el perfil `sia-unsch-deploy`. El cupo debe ser menor o igual al saldo que muestra el panel de ApiPeruDev. Puede usar un límite inferior para reservar capacidad de otras pruebas.

```powershell
.\infra\demo\Open-ApiPeruDemo.ps1 -Cupo 10 -Minutos 60
```

1. Tras verificar el DNI y el consentimiento, el operador ejecuta `.\infra\demo\Open-ApiPeruDemo.ps1` una vez por titular. Confirma `SI` y usa la entrada enmascarada. El comando copia al portapapeles un código personal de un solo uso.
2. El titular abre el [enlace común de acceso académico](https://d1rbkzu153dwg3.cloudfront.net/inscripcion?acceso=academico&ngsw-bypass=1), canjea el código en la pantalla de acceso y entra al formulario. Puede recargar la página durante la ventana.
3. El titular escribe sus ocho dígitos. Angular completa nombres y apellidos si ApiPeruDev encuentra el DNI. Ante un fallo temporal puede usar **Reintentar consulta**. El cupo contabiliza intentos de salida al proveedor, incluso cuando el proveedor falla. La captura manual sigue disponible.
4. Al terminar, el operador ejecuta `.\infra\demo\Open-ApiPeruDemo.ps1 -Cerrar` para revocar la ventana y sus sesiones. El catálogo de ejemplo sigue disponible en la ruta pública para demostrar el registro y los pagos con datos ficticios.

## Diferencias con la versión local original

- Antes de `7db1c09`, Angular enviaba el DNI a Express al escribir ocho dígitos. Con `IDENTITY_PROVIDER=apiperu`, el backend local consultaba ApiPeruDev directamente.
- La configuración inicial de Lambda fijó `IDENTITY_PROVIDER=mock`. `7db1c09` limitó el autocompletado público al catálogo sintético y protegió la base de demostración contra el registro de DNI reales. `ce50561` añadió una Lambda independiente para consultar ApiPeruDev con invitación de un solo uso.
- La sesión académica habilita el autocompletado automático tras comprobar titularidad y consentimiento antes de abrir el formulario. El código permite un solo canje y la sesión cifrada se conserva en una cookie `HttpOnly` hasta que venza la ventana. Los marcadores en el bucket existente contienen únicamente identificadores aleatorios y su escritura condicional limita las solicitudes simultáneas.

## Validación local

- Jest con cobertura ejecutó 356 pruebas en 50 suites, incluidas las pruebas de autorización, consumo único, concurrencia y ausencia del proveedor. La cobertura total fue 92,09 % de líneas y 78,93 % de ramas.
- CDK aprobó 16 pruebas de infraestructura. La síntesis y la comparación por plantilla se realizaron con el perfil de despliegue sobre Api y Web.
- Angular se comprobó en Edge con respuestas locales de prueba en tres escenarios. Se verificaron el autocompletado sintético, la consulta con consentimiento y la captura manual tras un fallo.

## Sesión académica en AWS del 7 de diciembre de 2026

CloudFormation finalizó `UPDATE_COMPLETE` en Api y Web. La comparación posterior al despliegue confirmó que el código y la configuración de la Lambda principal seguían iguales. El endpoint de disponibilidad informó `ready` y `database: ok`. OpenAPI devolvió la especificación `3.1.0`.

| Comprobación | Resultado observado |
| --- | --- |
| Titular autorizado en Edge | Tras canjear el código y recargar, introdujo su DNI en el formulario original. La consulta automática respondió `HTTP 200` con `found: true` y `simulated: false`. Angular completó los tres campos de nombres y apellidos. |
| Privacidad en el formulario | Sin casilla adicional ni campo de código dentro del formulario. La comprobación del navegador confirmó que el DNI quedó fuera de `localStorage` y `sessionStorage`. El flujo de vista previa impide enviar la inscripción y la Lambda de identidad carece de acceso a PostgreSQL. |
| Sesión y límites de acceso | La recarga conservó la cookie `HttpOnly`, `Secure` y `SameSite=Strict`. Sin sesión, al reutilizar el código y al consultar otro DNI, el servidor devolvió `403`. |
| Consulta sintética y captura manual | Ambas se comprobaron en Edge. Las pruebas de acceso y catálogo no consumieron consultas en ApiPeruDev. |

La prueba real se hizo con el titular presente y con una ventana de 60 minutos y un cupo inicial de 100 confirmado por el operador. La evidencia conserva estados y comprobaciones, sin capturas ni valores de identidad.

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
