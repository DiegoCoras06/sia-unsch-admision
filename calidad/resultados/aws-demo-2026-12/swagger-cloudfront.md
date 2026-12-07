# Recuperación de Swagger UI en CloudFront

Validación realizada el 7 de diciembre de 2026 en la demo de SIA-UNSCH, `us-east-2`, con el perfil `sia-unsch-deploy`. [Swagger UI](https://d1rbkzu153dwg3.cloudfront.net/api/docs/)

## Diagnóstico

| Solicitud                         | CloudFront antes          | API Gateway directo              | CloudFront después               |
| --------------------------------- | ------------------------- | -------------------------------- | -------------------------------- |
| `/api/docs/`                      | `200` · `text/html`       | `200` · `text/html`              | `200` · `text/html`              |
| `swagger-ui-bundle.js`            | `403` · `application/xml` | `200` · `text/javascript`        | `200` · `text/javascript`        |
| `swagger-ui-standalone-preset.js` | `403` · `application/xml` | `200` · `text/javascript`        | `200` · `text/javascript`        |
| `swagger-ui-init.js`              | `403` · `application/xml` | `200` · `application/javascript` | `200` · `application/javascript` |
| `swagger-ui.css`                  | `403` · `application/xml` | `200` · `text/css`               | `200` · `text/css`               |

Las solicitudes directas de la tabla se hicieron de forma secuencial. En la distribución `E10XWN59MTRIH0`, las reglas `*.js` y `*.css` enviaban los archivos a S3 antes de que se evaluara `/api/*`. Las respuestas `403` traían `Server: AmazonS3`, `X-Cache: Error from cloudfront` y `<Code>AccessDenied</Code>` en el XML. Los registros de acceso de CloudFront y de la etapa `$default` de API Gateway estaban deshabilitados. Los encabezados y la configuración activa permitieron identificar el origen. [Orden de los comportamientos en CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesCacheBehavior.html#DownloadDistValuesPathPattern)

Express monta `swagger-ui-express` en `/api/docs`. El paquete Lambda incluye `swagger-ui-dist` y `openapi.json`. En una prueba directa con Edge, API Gateway devolvió un `503` durante la carga paralela. CloudWatch registró limitación de concurrencia en Lambda en el mismo minuto. Tras corregir la ruta, tres sesiones limpias de Edge a través de CloudFront completaron la carga y la consulta, conservando el límite de la función.

## Despliegue y validación

- CDK añade `/api/docs/*` como primer comportamiento, con el origen API Gateway existente, redirección a HTTPS, caché deshabilitada y la política de cabeceras de la API.
- `cdk diff --method=template` mostró el comportamiento nuevo. El conjunto de cambios generado con la plantilla sintetizada confirmó un solo cambio aplicable en `DistributionConfig`, en la distribución existente, sin altas, reemplazos ni eliminaciones. `SiaUnsch-demo-Web` terminó en `UPDATE_COMPLETE` y CloudFront en `Deployed`.
- Los cuatro archivos devolvieron `200` en la URL pública sin invalidar la caché. Edge comprobó que el JavaScript era válido, que se aplicaba el CSS y que el HTML conservaba CSP y `nosniff`.
- En Edge se expandió **Sistema → GET `/health/ready`** y se usó **Try it out → Execute**. Swagger mostró `HTTP 200`, `status: ready` y `database: ok`. La consulta fue pública y de solo lectura.
- Desde un contexto nuevo de Edge, Angular renderizó la portada, `/programas` e `/inscripcion`. El JavaScript y CSS principales del frontend también respondieron `200`.
- La regresión de CDK valida el orden y el origen de los comportamientos. La regresión de navegador se ejecuta con `npm run test:e2e` y conserva la captura entre los artefactos de CI.

[Captura de Swagger con la respuesta real de AWS](swagger-operacion.png)
