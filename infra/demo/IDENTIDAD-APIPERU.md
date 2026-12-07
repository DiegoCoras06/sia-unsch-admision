# Autocompletado controlado de DNI en AWS

La inscripción pública en `/inscripcion` conserva el catálogo de 50 DNI de prueba y la escritura manual. Una invitación académica permite al titular consultar su propio DNI con ApiPeruDev desde el mismo formulario. Tiene cinco minutos de vigencia, exige consentimiento en el formulario y se consume con el primer intento válido. Los resultados se muestran temporalmente y la vista previa no guarda una inscripción. La API de la demo admite nuevas inscripciones y cuentas únicamente con DNI sintéticos.

La consulta devuelve nombres y apellidos y, cuando ApiPeruDev los informa, el nombre completo y el dígito verificador. La consulta de este proveedor usa el padrón reducido de SUNAT y otras fuentes públicas. El formulario permite escribir los campos manualmente si no hay coincidencia o el proveedor falla. [Contrato de consulta DNI](https://docs.apiperu.dev/referencia/consultar-dni/)

## Preparar el token en PowerShell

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

Adjuntar [SIAUNSCHDemoIdentityPreviewMaintenance](../iam/SIAUNSCHDemoIdentityPreviewMaintenance.json) al rol de ejecución de CloudFormation `cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2`. La política permite actualizar la configuración de la Lambda de identidad. Si la pila quedó en `UPDATE_ROLLBACK_FAILED` por ese permiso, continuar la reversión en CloudFormation sin omitir recursos y esperar `UPDATE_ROLLBACK_COMPLETE` antes de actualizar `FrontendOrigin`.

## Despliegue y prueba

1. Compilar contratos, backend y Angular. Mantener el contexto de la demo y pasar `enableIdentityPreview=true`, `identityPreviewSecretArn=<ARN>` e `identityPreviewBucket=admision-unsch-documentos-2027`.
2. Ejecutar `cdk synth` y `cdk diff --method=template`. Verificar que la API existente permanece en su pila, que el nuevo recurso de identidad carece de configuración de VPC y que el resto del cambio se limita a la actualización de código y publicación de Angular previstas.
3. Al actualizar Api, pasar `--parameters SiaUnsch-demo-Api:FrontendOrigin=https://d1rbkzu153dwg3.cloudfront.net`. Comprobar el valor en CloudFormation. El valor provisional `https://placeholder.invalid` provoca `403` aun cuando la invitación sea válida.
4. Validar primero `/api/v1/health/ready` y una identidad sintética en `/inscripcion`. Confirmar que la ruta de vista previa rechaza solicitudes sin invitación. Emitir una invitación para el DNI autorizado por vía IAM y comprobar en Angular la presencia de los campos y el rechazo del segundo canje. Conservar solo estados de respuesta, sin capturas de los datos personales. Retirar el archivo temporal DPAPI local una vez completada la prueba.

## Demostración con el titular

Desde el equipo del operador, preparar nuevamente el registro DPAPI si ya se retiró. Abrir la vista de demostración con el perfil autorizado usando el siguiente comando. La invitación se entrega al navegador mediante un fragmento HTTPS y el comando no la escribe en la consola.

```powershell
node .\infra\demo\apiperu-preview-operator.mjs open-preview
```

Pedir al titular que escriba su DNI, marque el consentimiento y seleccione **Consultar DNI autorizado**. Cerrar la vista al terminar. Para mostrar el flujo completo de inscripción y el pago usar una nueva ventana del portal con una identidad del catálogo sintético.

## Validación local

- Jest con cobertura ejecutó 356 pruebas en 50 suites, incluidas las pruebas de autorización, consumo único, concurrencia y ausencia del proveedor. La cobertura total fue 92,09 % de líneas y 78,93 % de ramas.
- CDK aprobó 16 pruebas de infraestructura. La síntesis y la comparación por plantilla se realizaron con el perfil de despliegue sobre Api y Web.
- Angular se comprobó en Edge con respuestas locales de prueba en tres escenarios. Se verificaron el autocompletado sintético, la consulta con consentimiento y la captura manual tras un fallo.

## Evidencia en AWS del 6 de diciembre de 2026

- La consulta autorizada de prevalidación desde PowerShell confirmó el token ante ApiPeruDev. El secreto dedicado se creó en Ohio.
- CloudFormation publicó Api y Web con la distribución existente. Salud y consulta sintética respondieron `200` y la consulta sin invitación respondió `403`.
- El primer recorrido con invitación encontró que `FrontendOrigin` conservaba el valor provisional. CloudFormation rechazó la actualización de la Lambda de identidad por `lambda:UpdateFunctionConfiguration`. Se requiere completar la reversión y repetir el recorrido con el dominio exacto antes de dar por aprobada la consulta real desde Angular.

## Costos y fases posteriores

Para pocas consultas en una semana académica, el incremento estimado es de **US$0,10 antes de créditos**. El secreto cuesta US$0,40 por mes, prorrateado. Lambda, API Gateway, S3 y logs aportan un monto pequeño por consumo. Se reutilizan RDS, S3 de documentos, CloudFront y la API HTTP existentes. No se necesita NAT Gateway. [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [AWS Lambda](https://aws.amazon.com/lambda/pricing/) · [API Gateway](https://aws.amazon.com/api-gateway/pricing/) · [Amazon S3](https://aws.amazon.com/s3/pricing/)

Las fases de Culqi, SES y OpenRouter quedan sujetas a la validación de esta fase y a su propio cálculo previo. Culqi usa llaves de integración y tarjetas de prueba. SES debe usar identidades autorizadas por su sandbox regional. OpenRouter requiere un límite explícito de gasto y una prueba de retorno al proveedor básico.
