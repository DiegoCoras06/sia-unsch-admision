# Demostración de SIA-UNSCH en AWS

El [portal de demostración](https://d1rbkzu153dwg3.cloudfront.net/) está publicado. El
[registro de despliegue](demo/AWS-DEPLOYMENT.md) documenta las pruebas en AWS, el inventario y el retiro. La
[revisión previa](demo/PREFLIGHT.md) conserva el SQL de la base lógica y la política del prefijo de archivos.

Cuenta del proyecto, región `us-east-2`. Escenario de una hora, de uno a cinco usuarios y hasta 1.000 solicitudes
a la API. El portal usa el dominio HTTPS asignado por CloudFront.

## Estado de la demostración

`CDKToolkit` está en `CREATE_COMPLETE`, versión 34. Las pilas `SiaUnsch-demo-Api` y `SiaUnsch-demo-Web` están
en `UPDATE_COMPLETE`. El [registro de despliegue](demo/AWS-DEPLOYMENT.md) indica cómo abrir las credenciales
sintéticas en Windows. AWS Budgets confirmó que el presupuesto de la demo sigue pendiente.

| Componente        | Recursos de la demo                                                                                                                                                                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Api               | Una Lambda ARM64 bajo demanda, HTTP API con stage `$default`, integración y ruta, rol de ejecución y grupo de logs.                                                                                                                                                  |
| Web               | Un bucket S3 privado para Angular, distribución CloudFront, OAC, función de rutas SPA, políticas de caché y cabeceras, publicador de artefactos con su rol y grupo de logs.                                                                                          |
| Red de documentos | S3 Gateway Endpoint gratuito, dos subredes privadas y una tabla de rutas exclusiva. La tabla principal conserva sus rutas.                                                                                                                                     |
| Facturación       | Pendiente el presupuesto mensual de US$5 con alertas por correo.                                                                                                                                                                                                     |

Lambda usa el RDS y el grupo de seguridad existentes. El grupo ya permite tráfico desde el propio grupo y así se
puede validar TCP 5432 con TLS sin cambiar el acceso de PostgreSQL. Para el recorrido sin documentos basta la red
existente. El endpoint Gateway permite al SDK de Lambda acceder al bucket privado de documentos sin salida general
a Internet. Autorizar en su política el rol de API y el bucket de documentos. Las pruebas solo deben crear objetos
sintéticos nuevos. Verificar el CORS existente antes de probar subidas prefirmadas.

## Costo incremental estimado

Tarifas públicas verificadas para Ohio el 4 de diciembre de 2026, salvo CloudFront, que aplica según la ubicación
de borde. El cálculo excluye el RDS, su IPv4, el almacenamiento previo y cualquier consumo de otros proyectos.

| Servicio           | Consumo durante la demo                                                                                                                                                                                                                             | Costo en reposo                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Lambda ARM64       | 1 millón de invocaciones y 400.000 GB-s gratuitos al mes si queda cuota. Fuera de cuota, US$0,20/millón y US$0,0000133334/GB-s. A 1 GB de memoria, 1.000 invocaciones de 1 s cuestan US$0,0135. Incluso a 28 s por invocación serían unos US$0,374. | Sin cargo fijo con Lambda bajo demanda y sin invocaciones.                                                   |
| API Gateway HTTP   | US$1 por millón de unidades en el primer tramo y posibles cargos de salida. Para 1.000 unidades normales son US$0,001. Los cuerpos grandes pueden facturar varias unidades. Los créditos o la cuota inicial dependen de la cuenta.                  | Sin cargo fijo.                                                                                              |
| CloudFront por uso | Hasta 1 TB de transferencia, 10 millones de solicitudes HTTP/S y 2 millones de invocaciones de Functions al mes en el nivel gratuito por uso. El portal usa HTTPS con el certificado predeterminado.                                                | Sin cargo fijo en la modalidad por uso.                                                                      |
| S3 Standard        | US$0,005 por 1.000 escrituras/listados y US$0,0004 por 1.000 lecturas. El endpoint Gateway tiene tarifa fija y procesamiento de US$0.                                                                                                               | US$0,023 por GB-mes. Si se retienen 0,25 GB nuevos entre el portal y el bootstrap, son unos US$0,006 al mes. |
| CloudWatch Logs    | AWS publica una cuota gratuita mensual de 5 GB. Fuera de cuota, la ingestión estándar cuesta US$0,50/GB. Con 20 MB de logs, unos US$0,01.                                                                                                           | US$0,03 por GB-mes archivado fuera de cuota. Los grupos de Api y del publicador Web retienen siete días.     |
| AWS Budgets        | Los avisos sin acciones automáticas son gratuitos.                                                                                                                                                                                                  | Sin cargo fijo por esta alerta.                                                                              |

Con cuota disponible, el incremento esperado ronda US$0. Con las cuotas agotadas, una envolvente de 1.000
invocaciones, 10.000 solicitudes CDN, 0,25 GB de transferencia, 20 MB de logs y 1.000 escrituras S3 sigue por debajo
de US$0,50, incluso usando el timeout como duración de cada invocación. Es una estimación de la sesión, sin
impuestos. El tráfico que supere esos supuestos puede aumentar el importe.

[Lambda](https://aws.amazon.com/lambda/pricing/) · [API Gateway](https://aws.amazon.com/api-gateway/pricing/) ·
[CloudFront](https://aws.amazon.com/cloudfront/faqs/) · [S3 en Ohio](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-2/index.json) ·
[CloudWatch en Ohio](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/us-east-2/index.json) ·
[VPC Endpoints Gateway](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html) ·
[AWS Budgets](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/).

## Configuración y validación tras la autorización

La siguiente síntesis es local. Los JSON de políticas Core y RuntimeBoundary incluyen el alcance de lectura y
escritura para los grupos de logs de la demo. Su actualización en IAM forma parte del despliegue autorizado.

```powershell
npm.cmd run synth -w @sia/infra -- SiaUnsch-demo-Api SiaUnsch-demo-Web --region us-east-2 --no-lookups --no-staging -c configSource=lambda -c runtimeBoundaryName=SIAUNSCHRuntimeBoundary
```

1. Confirmar un usuario PostgreSQL de aplicación con acceso limitado a una base con datos sintéticos. La cuenta
   maestra queda reservada para administración y migraciones. Preparar una convocatoria, cuentas y resultados de
   prueba con fechas compatibles con la sesión de exposición.
2. Sintetizar y desplegar primero `SiaUnsch-demo-Api` con `configSource=lambda`, el límite
   `SIAUNSCHRuntimeBoundary` y autorización IAM inicial. La Lambda usa 1.024 MB, timeout de 28 s, concurrencia
   reservada de 5 como límite y un máximo de una conexión de PostgreSQL por entorno activo. HTTP API admite 10
   solicitudes/s sostenidas y ráfagas de 20 como objetivos de throttling.
3. Crear `SiaUnsch-demo-Web` con el host de la API. Con el HTTPS de CloudFront disponible, usar la consola de
   Lambda para añadir `DATABASE_URL`, `JWT_SECRET`, `IDENTITY_TOKEN_SECRET`, `HMAC_SECRET` y, si aplica,
   `STAFF_SECRET_KEY`. Ajustar allí `FRONTEND_ORIGIN` al dominio del portal. Conservar las demás variables existentes.
   Restringir temporalmente `lambda:GetFunctionConfiguration`, `lambda:UpdateFunctionConfiguration` y
   `lambda:InvokeFunction` al ARN exacto de la función de la demo. CloudTrail omite el campo `Environment` de la
   actualización. Si una actualización de CloudFormation cambia la configuración de la función, verificar estos
   valores e inyectarlos de nuevo antes de abrir el acceso.
4. Invocar el handler para verificar `/api/v1/health/ready` y confirmar una respuesta `200` de PostgreSQL. Antes de
   abrir el acceso al navegador, comprobar datos sintéticos y un inicio de sesión. La actualización posterior de la
   ruta requiere `apigateway:PATCH` sobre `/apis/<api-id>/routes/<route-id>` para el rol de CloudFormation si aún no
   lo permite. Usar `enablePublicApi=true` en esa actualización y conservar los controles de autenticación de la app.
5. Desde una ventana de incógnito, abrir el HTTPS de CloudFront, Swagger en `/api/docs`, el catálogo y las rutas
   profundas. Probar un pago simulado y una consulta de resultados de prueba. Incluir documentos solo si se configuró
   el acceso S3. Confirmar la retención real de logs y que las respuestas privadas no se cacheen.

La demo conserva los módulos, la arquitectura y la persistencia de la outbox. El despliegue de estas dos pilas no
activa Lambda Worker, EventBridge, consumo SQS ni correos reales. Para demostrar el flujo asíncrono sin infraestructura
adicional, usar las pruebas de integración existentes o una demostración local con datos de prueba. Activar el envío
desde un Worker dentro de la VPC requiere acceso a SQS, por ejemplo un endpoint Interface a US$0,01 por hora y zona,
más procesamiento. Esa variante requiere una aprobación separada.

[Throttling de HTTP API](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) ·
[Lambda y RDS](https://docs.aws.amazon.com/lambda/latest/dg/services-rds.html) ·
[Variables de Lambda en CloudTrail](https://docs.aws.amazon.com/lambda/latest/dg/logging-using-cloudtrail.html) ·
[PrivateLink](https://aws.amazon.com/privatelink/pricing/).

## Alerta de presupuesto preparada

En Billing and Cost Management → Budgets, crear `SIA-UNSCH-Demo-5USD` como presupuesto de costo mensual fijo de
US$5. Usar los servicios Lambda, API Gateway, CloudFront, S3 y CloudWatch. Si `Project=sia-unsch-admision` ya está
activo como etiqueta de asignación de costos y cubre los servicios, añadir ese filtro. Sin esa etiqueta, el filtro
por servicios también recoge el consumo de otros proyectos. Configurar alertas por gasto **real** al 80 % (US$4) y
al 100 % (US$5), con el correo que indique el responsable y sin SNS ni acciones automáticas.

La facturación se actualiza de forma diferida. Los avisos no detienen el consumo y pueden llegar después de la
exposición. Verificar después el costo registrado en Billing. [Frecuencia y alertas de AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-best-practices.html).

## Disponibilidad y retiro

- Para conservar el enlace entre sesiones, mantener Api y Web desplegadas y ejecutar solo las pruebas necesarias.
  El cobro de Lambda y API Gateway depende de las llamadas. Un visitante al enlace puede generar consumo.
- Al terminar, listar los recursos físicos de `SiaUnsch-demo-Web` y `SiaUnsch-demo-Api`. Autorizar los permisos de
  borrado solo para esas pilas y sus recursos, ya que las políticas de ejecución actuales se prepararon para la
  creación inicial. Retirar primero Web y después Api, esperando `DELETE_COMPLETE`. El publicador está configurado
  para retirar los archivos Angular de su bucket dedicado al eliminar Web. Si los grupos de logs quedan retenidos,
  sus entradas caducan a los siete días.
- Si se creó la red aislada, retirar únicamente el endpoint, las subredes y la tabla de la demo después de que Lambda
  libere sus interfaces. Conservar RDS, el bucket de documentos, SQS, DLQ y `CDKToolkit`. Retirar los permisos
  temporales del operador. La política `SIAUNSCHBootstrapTemporary` ya se puede retirar al haber concluido el bootstrap.
