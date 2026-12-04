# Infraestructura de SIA-UNSCH con AWS CDK

CDK sintetiza las pilas `Api`, `Worker` y `Web` en `us-east-2`. Las dos funciones Lambda usan Node.js 22 ARM64 y se
configuran con subredes, grupos de seguridad y un bucket de documentos existentes. RDS y las colas SQS permanecen bajo
su gestión actual.

## Recursos sintetizados

- bucket S3 privado, cifrado, sin ACL y con bloqueo público completo;
- Origin Access Control (OAC) con acceso de solo lectura desde CloudFront;
- distribución CloudFront con HTTPS obligatorio, HTTP/2 y HTTP/3;
- portal Angular como origen predeterminado;
- `/api/*` hacia API Gateway, sin caché por defecto y con todos los métodos REST;
- caché únicamente para las rutas públicas aprobadas en ADR-020, respetando `Cache-Control` y `s-maxage` del backend;
- cabeceras de seguridad e invalidación después de publicar Angular;
- reescritura de rutas de la SPA mediante CloudFront Function, excluyendo `/api/*`.

La pila `Web` recibe el host del resultado `ApiUrl` de la pila `Api`. El stage predeterminado de HTTP API permite dejar
`apiOriginPath` vacío.

```text
ApiOriginDomainName=abc123.execute-api.us-east-2.amazonaws.com
```

## Validación local sin AWS

```powershell
npm run infra:typecheck
npm run infra:test
npm run build
npm run synth -w @sia/infra
```

La síntesis genera las plantillas y los manifiestos de los paquetes en `infra/cdk.out/`.
Si Windows impide renombrar un directorio temporal de artefactos, se pueden validar las plantillas con
`npm run synth -w @sia/infra -- --no-lookups --no-staging`.

## Primer despliegue en AWS

El [procedimiento de conectividad, IAM y bootstrap](iam/README.md) contiene el inventario de Ohio, las políticas
para esta cuenta y el procedimiento para cargar los parámetros cifrados.

El [plan de la demostración académica](DEMO.md) documenta la opción `configSource=lambda`, el presupuesto y la
validación de Api y Web con secretos configurados directamente en Lambda.

### Alternativa con parámetros enmascarados de CloudFormation

Para presentar el portal en CloudFront y ejecutar la API con pagos e identidad simulados, sintetiza el modo
`environment` y selecciona las pilas `SiaUnsch-demo-Api` y `SiaUnsch-demo-Web` para el despliegue.

```powershell
npm.cmd run build
npm.cmd run synth -w @sia/infra -- --no-lookups --no-staging -c configSource=environment -c runtimeBoundaryName=SIAUNSCHRuntimeBoundary
```

En ese modo, la pila de API pide `DatabaseUrl`, `JwtSecret`, `IdentityTokenSecret` y `HmacSecret` como parámetros
`NoEcho` de CloudFormation. `StaffSecretKey` es opcional si se usa una clave de segundo factor separada. Introduce
los valores en los campos enmascarados al aplicar la plantilla. Lambda los recibe en sus variables de entorno.
Mantén los valores fuera del contexto CDK, la línea de comandos y Git. El parámetro de versión de CDKToolkit sigue
siendo parte del bootstrap estándar.

Valida la API con datos sintéticos y la conexión de Lambda a RDS dentro de la VPC. Para mostrar cargas de archivos,
Lambda también necesita una ruta a S3, por ejemplo un endpoint Gateway aprobado. Configura `FrontendOrigin` con el
dominio del portal. Habilita `enablePublicApi=true` para atender al navegador desde CloudFront una vez validados los
datos y los controles de acceso. La autenticación de la aplicación sigue protegiendo las rutas privadas.

### Procedimiento con Parameter Store

1. Usar un perfil de despliegue autorizado para CloudFormation y el bootstrap CDK de la cuenta en `us-east-2`.
   Validar el ARN de la identidad con STS antes de usarlo.
2. Identificar subredes privadas existentes con acceso a RDS, SSM, S3 y SQS. Preparar un grupo de seguridad dedicado
   para Lambda y autorizarlo en el grupo de RDS por TCP 5432. Pasar estos valores como `LambdaSubnetIds` y
   `LambdaSecurityGroupIds` a las pilas `Api` y `Worker`.
3. Confirmar la configuración y las migraciones de RDS. Crear en SSM los parámetros SecureString `DATABASE_URL`,
   `JWT_SECRET`, `IDENTITY_TOKEN_SECRET` y `HMAC_SECRET` bajo `/sia-unsch/demo`. Si se usa KMS propio, configurar
   `configKmsKeyArn` y permitir descifrado a los roles Lambda. Introducir los valores directamente en AWS.
4. Proporcionar `DocumentsBucketName` con el bucket privado existente. Revisar su política y su CORS para las subidas
   prefirmadas cuando se conozca el dominio del portal.
5. Revisar `cdk diff` y desplegar primero `Api`. La ruta `/api/*` empieza con autorización IAM. Validar una petición
   firmada a `/api/v1/health/ready` y una consulta al catálogo antes de conectar CloudFront.
6. Desplegar `Worker` con el consumo SQS y las reglas de EventBridge desactivadas. Validar el arranque con un lote
   vacío (`{"Records":[]}`). Activar con `-c enableWorkerProcessing=true` cuando la cola y la base estén listas para
   recibir eventos. Mantener las tareas diarias de retención fuera de esta primera activación.
7. Desplegar `Web` con el host de API Gateway. Configurar `FrontendOrigin`, CORS de documentos e integraciones de
   aplicación antes de habilitar `-c enablePublicApi=true`. Verificar el portal, autenticación, inscripción y eventos
   con datos sintéticos antes de habilitar el acceso a postulantes.

La configuración de esta primera versión conserva la pasarela simulada y el correo por consola. Para habilitar pagos
o notificaciones reales, preparar los proveedores y sus permisos antes de la publicación.

## HTTPS y dominio

Sin configuración adicional, CloudFront usa HTTPS con su dominio y certificado administrado `*.cloudfront.net`. AWS
fija la política TLS de ese certificado y no permite modificarla desde la distribución. Para exigir TLS 1.2 (política
`TLSv1.2_2021`) con un dominio propio, el Sprint 3 debe crear o validar un certificado ACM en `us-east-1` y sintetizar
con ambos contextos:

```powershell
npm run synth -w @sia/infra -- -c domainName=admision.example.edu.pe -c certificateArn=arn:aws:acm:us-east-1:CUENTA:certificate/ID
```

La creación del registro DNS, API Gateway, Lambda, RDS y demás pilas permanece pendiente para Sprint 3.
