# Autocompletado de DNI en la inscripción pública

En `/inscripcion`, las identidades académicas `99900001` a `99900050` conservan su proveedor de prueba. El botón **Verificar mi identidad y completar mis datos** se habilita para los demás DNI cuando existe una configuración de verificación. Lo puede usar el titular desde el portal, sin una cuenta de SIA-UNSCH. La captura manual permanece disponible.

El formulario pide consentimiento para enviar el DNI confirmado a ApiPeruDev. Tras completar el CAPTCHA, el postulante se autentica con el proveedor institucional de identidad. El servidor valida una prueba firmada por ese proveedor y compara el DNI verificado con el DNI escrito. Solo si coinciden se consulta ApiPeruDev. Turnstile verifica que la solicitud procede del widget esperado. Su resultado y el dígito verificador por sí solos no autentican al titular. [Contrato de ApiPeruDev](https://docs.apiperu.dev/referencia/consultar-dni/) · [Verificación de Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) · [OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html)

El proveedor de datos devuelve nombres, apellidos, nombre completo y, cuando existe, el dígito verificador. La fecha de nacimiento, el sexo y el domicilio se recogen manualmente. La demo permite revisar temporalmente el autocompletado autorizado durante una prueba, pero su API rechaza inscripciones y cuentas con DNI fuera del catálogo sintético. Para inscripciones reales se necesita un entorno y una base separados de `sia_unsch_demo`.

## Comprobar el token nuevo

Desde la raíz del repositorio, ejecutar en PowerShell:

```powershell
.\infra\demo\Test-ApiPeruToken.ps1
```

El script pide el valor de **SIA-UNSCH-AWS** y un DNI propio o autorizado en dos entradas enmascaradas. Envía una petición HTTPS directa al proveedor y muestra el código HTTP y qué campos llegaron, sin mostrar sus valores. La prueba consume una consulta y no modifica AWS. Consultar el saldo en el panel de ApiPeruDev. Un `401` sin credenciales confirma que el endpoint responde. La validación del token nuevo requiere ingresar su valor de forma local. [Errores de ApiPeruDev](https://docs.apiperu.dev/errores/)

## Recursos, permisos y costos antes de activar

CDK permite activar una Lambda ARM64 de 256 MB fuera de la VPC. Reutiliza las rutas `/api/*` de CloudFront y el API Gateway HTTP existente. Una ruta interna `AWS_IAM` recibe solo la fase y aplica con PostgreSQL los límites globales: 30 inicios por hora y tres consultas externas por día UTC para toda la demo. El control complementario de seis inicios por hora y hasta tres consultas por día por IP observada vive en memoria de Lambda y se reinicia al reciclarse el entorno. La Lambda de identidad admite una ejecución simultánea. API Gateway limita las ráfagas de inicio y callback.

El rol de la nueva función lee un solo secreto y puede llamar a la ruta de cuotas. El flujo usa cookies cifradas, HTTPS y respuestas `no-store`. La cookie del resultado expira a los 90 segundos y el portal la retira al leerla. El código no registra datos del titular ni respuestas crudas de los proveedores. Mantener los logs de API Gateway sin cuerpo de solicitudes, cadenas de consulta ni cabeceras de autenticación. [Conectividad de Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html) · [IAM de HTTP API](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-access-control-iam.html)

| Componente | Costo estimado |
| --- | --- |
| Lambda, API Gateway y logs en `us-east-2` | Bajo demanda. Menos de US$0,01 en una semana de pruebas académicas de pocas consultas, respuestas pequeñas y ejecuciones breves. |
| Un secreto en Secrets Manager | US$0,40 al mes, prorrateado, más US$0,05 por 10.000 lecturas. |
| CAPTCHA Cloudflare Turnstile | El plan gratuito incluye el widget y las verificaciones. |
| ApiPeruDev | El plan gratuito publica 100 consultas al mes. El saldo depende de la cuenta. |
| Verificación institucional del titular | Depende de la entidad y de su acuerdo. Falta confirmar acceso y tarifa antes de aprobar un total. |

El estimado adicional de **AWS es aproximadamente US$0,10 por siete días** con el secreto y un volumen bajo, antes de impuestos y sin contar el proveedor institucional. No se requiere NAT Gateway. [AWS Lambda](https://aws.amazon.com/lambda/pricing/) · [API Gateway](https://aws.amazon.com/api-gateway/pricing/) · [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [Turnstile](https://developers.cloudflare.com/turnstile/plans/) · [Planes de ApiPeruDev](https://apiperu.dev/)

## Configuración para una prueba real

1. Confirmar el token mediante el script local. Obtener credenciales de un proveedor institucional autorizado que emita el DNI verificado en un ID token OIDC firmado y cuyo nivel `acr` represente prueba de identidad. Una cuenta creada con un correo autodeclarado no satisface ese requisito. RENIEC ofrece mecanismos institucionales, sujetos a su proceso de alta y documentación técnica. La integración genérica requiere confirmar que sus endpoints y credenciales soporten el flujo antes de activarla. [ID Perú](https://identidad.reniec.gob.pe/es/id-peru)
2. Configurar el callback exacto `https://d1rbkzu153dwg3.cloudfront.net/api/v1/identity/verification/callback` en el emisor. Configurar Turnstile para el hostname exacto `d1rbkzu153dwg3.cloudfront.net` y acción `inscripcion_dni`. El cliente OIDC debe aceptar Authorization Code con PKCE S256 y `client_secret_post`. El ID token debe incluir `nonce`, `auth_time`, `acr` y el claim configurado de DNI en formato de texto.
3. Tras aprobar los recursos, crear un secreto `sia-unsch/identity/apiperu` con la clave administrada `aws/secretsmanager`. El valor debe ser un JSON con propiedades `apiPeruToken`, `turnstileSecret`, `oidcClientSecret` y `cookieKey`. Las primeras tres se introducen con `Read-Host -AsSecureString` o directamente en la consola de Secrets Manager. `cookieKey` se genera aleatoriamente con 32 bytes y se representa en 64 caracteres hexadecimales. Si se carga desde PowerShell usar el cmdlet `Write-SECSecretValue` con una variable, nunca el valor en el comando. CDK recibe exclusivamente el ARN del secreto. [Cmdlet de Secrets Manager](https://docs.aws.amazon.com/powershell/v5/reference/items/Write-SECSecretValue.html)
4. Sintetizar y revisar `cdk diff --method=template` conservando el contexto actual de la demo. Agregar `enablePublicIdentityLookup=true` y los valores no secretos `identitySecretArn`, `identityIssuer`, `identityAuthorizeUrl`, `identityTokenUrl`, `identityJwksUrl`, `identityClientId`, `identityDniClaim`, `identityRequiredAcr`, `identityCaptchaSiteKey` y, si corresponde, `identityScope`. Mantener el origen exacto de CloudFront en `FrontendOrigin`. Revisar el [límite IAM de ejecución](../iam/SIAUNSCHRuntimeBoundary.json) y los permisos acotados de CloudFormation para las rutas, el rol, la Lambda y el grupo de logs. Mantener `enablePublicIdentityLookup` ausente o en `false` para la demo normal.
5. Con autorización, publicar Api y Web. Abrir `/inscripcion` en una ventana privada, comprobar que un DNI sintético todavía autocompleta, y completar una única verificación real autorizada. Confirmar el autocompletado, la captura manual ante un proveedor indisponible y el rechazo de guarda en `sia_unsch_demo`. Registrar estados y presencia de campos sin capturar datos reales. Verificar que solicitudes sin CAPTCHA o con una prueba de otro DNI no llegan a ApiPeruDev.
6. Para pausar la consulta real, establecer `IDENTITY_PUBLIC_ENABLED=false` en la Lambda de identidad conservando sus demás variables. Para retirar sus recursos, sintetizar con la opción de CDK desactivada y revisar las eliminaciones. La retirada del secreto es una operación separada que detiene su costo de almacenamiento.
