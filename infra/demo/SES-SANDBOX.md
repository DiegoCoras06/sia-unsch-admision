# Amazon SES sandbox en AWS

## Flujo de la demostración

El Worker de la demo reutiliza Transactional Outbox, SQS, el puerto `EmailSender` y `SesEmailSender`. Para la identidad sintética elegida, el Worker transmite únicamente la categoría `activation` o `notification` a una Lambda de transporte fuera de la VPC. El transporte entrega un mensaje académico fijo a `success@simulator.amazonses.com`. Los códigos de verificación se conservan en el buzón privado cifrado de la demo. Los demás destinatarios siguen usando el modo de correo configurado para la demo.

```mermaid
flowchart LR
  Angular[Angular en CloudFront] --> API[API de admisión]
  API --> DB[(Outbox en sia_unsch_demo)]
  DB --> Queue[SQS de la demo]
  Queue --> Worker[Worker existente]
  Worker --> Mailbox[Buzón privado cifrado en S3]
  Worker --> Endpoint[Endpoint privado Lambda de Culqi]
  Endpoint --> Transport[Lambda de transporte SES]
  Transport --> SES[Simulador oficial de Amazon SES]
```

El nuevo permiso del endpoint vincula el rol del Worker con la función SES. Se conserva el permiso original de Culqi. La función no tiene ruta pública ni conexión a PostgreSQL. Su rol solo puede usar `ses:SendEmail` desde el remitente configurado y hacia el simulador. El remitente es un parámetro enmascarado. No se necesitan claves de acceso adicionales ni nuevos secretos. [Simulador oficial](https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html)

## Remitente y permisos

1. En Amazon SES, seleccionar Ohio (`us-east-2`). Confirmar en **Identidades verificadas** que la dirección que actuará como remitente figura como **Verified**. La verificación del remitente también se exige para enviar al simulador en sandbox. [Consola de SES en Ohio](https://us-east-2.console.aws.amazon.com/ses/home?region=us-east-2#/verified-identities) · [Restricciones de sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
2. Un operador de IAM con el perfil administrativo `$iamProfile` puede aplicar el alcance necesario desde la raíz del repositorio.

```powershell
aws iam put-role-policy --role-name cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2 --policy-name SIAUNSCHDemoSesMaintenance --policy-document file://infra/iam/SIAUNSCHDemoSesMaintenance.json --profile $iamProfile
aws iam create-policy-version --policy-arn arn:aws:iam::601068118284:policy/SIAUNSCHRuntimeBoundary --policy-document file://infra/iam/SIAUNSCHRuntimeBoundary.json --set-as-default --profile $iamProfile
```

El [límite de ejecución](../iam/SIAUNSCHRuntimeBoundary.json) acota el envío a la Lambda SES y limita la invocación al Worker por el endpoint existente. IAM admite cinco versiones por política administrada. Si se alcanzó el límite, revisar y retirar una versión histórica que no sea la predeterminada antes de crear la nueva. La [política de mantenimiento](../iam/SIAUNSCHDemoSesMaintenance.json) permite recuperar o actualizar la función nueva y su rol. El controlador de CloudFormation también reconcilia etiquetas al actualizar la política del endpoint. Los permisos `ec2:CreateTags` y `ec2:DeleteTags` se limitan al endpoint de Culqi existente.

## Despliegue y prueba controlada

1. Compilar el backend y sintetizar las pilas Api y Worker con los contextos vigentes de ApiPeruDev y Culqi. Añadir `enableSesSandbox=true`, `sesWorkerRoleArn` y `sesSandboxEndpointId` con el rol y el endpoint obtenidos del inventario. Usar `cdk diff --method=template` antes de cada despliegue. La modificación del endpoint debe limitarse a su política. La configuración de entorno de las Lambdas principal y Worker debe quedar fuera del diff.
2. En Api, configurar `SesSandboxSender` con la dirección verificada y `SesSandboxUntil` con una fecha UTC que quede dentro de la ventana aprobada del endpoint. Mantener el valor anterior de `IdentityPreviewOrigin`. Desplegar Api antes de Worker. Comparar en memoria las configuraciones efectivas antes y después de CloudFormation. Si hubo deriva durante un error o reversión, restaurar la configuración cifrada y comprobar salud antes de activar SES.
3. Ejecutar `node .\infra\demo\set-ses-sandbox.mjs enable`. El comando cambia únicamente tres variables del Worker y comprueba que siga conectado con TLS a `sia_unsch_demo`. `node .\infra\demo\set-ses-sandbox.mjs disable` devuelve los correos de demostración al modo anterior.
4. Para una prueba inicial desde **Crear cuenta**, usar el DNI `99900050` y la dirección sintética `activacion-99900050@example.invalid`. Leer el código con el buzón privado y completar la activación en Angular. Revisar las aceptaciones del simulador para activación y notificación sin registrar cuerpos ni códigos. La cuenta usada en la evidencia ya quedó activada. La entrega a un buzón real requiere un destinatario verificado y expresamente autorizado.

Si Api queda en `UPDATE_ROLLBACK_FAILED` por el permiso de etiquetas, corregir primero la política de mantenimiento. Continuar la reversión sin omitir recursos. Verificar el estado `UPDATE_ROLLBACK_COMPLETE`, la salud de Api y el permiso original de Culqi en el endpoint antes de volver a ejecutar el diff y publicar. [Recuperación de CloudFormation](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-continueupdaterollback.html)

Si CloudFormation retuvo `SiaUnsch-demo-Api-SesSandboxLogs` al revertir, conservar ese grupo. Preparar un conjunto de cambios de Api con `cdk deploy --method=prepare-change-set --import-existing-resources`, con los parámetros de SES, y comprobar que solo se importa ese grupo y que la Lambda principal conserva su ARN. Ejecutar el conjunto de cambios revisado antes de actualizar Worker. [Importación automática de recursos](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-automatically.html)

## Costo y estado

Amazon SES cobra US$0,10 por mil correos salientes. El Worker permite diez intentos por día UTC y solo durante la ventana configurada, que puede abarcar hasta ocho fechas UTC. Hasta 80 intentos representan US$0,008 de correo. Con el procesamiento marginal de Lambda y logs, el estimado permanece **por debajo de US$0,02** con el endpoint ya aprovisionado. [Tarifas de Amazon SES](https://aws.amazon.com/ses/pricing/)

La consulta de AWS confirmó sandbox en Ohio, envío habilitado y cuota de 200 mensajes por 24 horas. El endpoint de Culqi está disponible en una zona. `GetEmailIdentity` confirmó que el remitente registrado es una dirección verificada. Su dirección se omitió de las salidas de diagnóstico y de esta guía.

Las 18 pruebas de infraestructura aprobaron. La plantilla comprueba que SES conserva el único endpoint de interfaz y que el permiso de Culqi permanece en su política. Los casos unitarios cubren la categoría sin datos privados, la reserva del límite, la caducidad y el rechazo del transporte.

## Evidencia en AWS del 7 de diciembre de 2026

| Comprobación | Resultado observado |
| --- | --- |
| Despliegue | Las pilas `SiaUnsch-demo-Api` y `SiaUnsch-demo-Worker` terminaron en `UPDATE_COMPLETE`. Se conservó la configuración efectiva de ambas funciones existentes. |
| Endpoint de Lambda | El mismo endpoint quedó disponible en una zona, con los permisos separados para Culqi y SES. CloudFormation reincorporó el grupo de logs de SES con siete días de retención. |
| Worker | La comprobación de salud confirmó una conexión TLS a `sia_unsch_demo` al habilitar SES. |
| Angular en CloudFront | Registro sintético HTTP 201, verificación de código HTTP 200 e ingreso correcto a **Mi cuenta** en una sesión nueva del navegador. |
| Amazon SES | CloudWatch registró una aceptación de `activation` y una de `notification` durante el recorrido, ambas para el simulador oficial. El código se leyó desde el buzón privado cifrado. |
| Regresión pública | API lista HTTP 200, DNI sintético encontrado, consulta de identidad real sin invitación HTTP 403 y consulta del pago anterior de Culqi HTTP 200 con inscripción `APTA`. |

La ventana de SES se configuró hasta el 14 de diciembre de 2026 a las 00:07 de Lima (`05:07 UTC`). Después, el Worker vuelve al modo de correo anterior para la identidad sintética. GitHub Actions aprobó Backend, Frontend y E2E en [la revisión desplegada](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/47817310207). La ejecución local completa con cobertura registró 358 de 360 pruebas. Las dos suites de PostgreSQL con fallos aprobaron sus 10 pruebas al repetirlas por separado. Los umbrales de cobertura permanecieron en vigor.
