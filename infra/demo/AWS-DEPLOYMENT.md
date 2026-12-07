# Registro de despliegue en AWS

La [vista previa controlada de ApiPeruDev](IDENTIDAD-APIPERU.md) documenta la prueba autorizada en el formulario público, sus permisos y costos.

La [auditoría del despliegue integral](../../calidad/AUDITORIA-DESPLIEGUE-AWS.md#publicación-y-verificación-en-aws) documenta la ampliación del 5 de diciembre. El visor quedó publicado y la pila Worker quedó activa con sus dos colas exclusivas y un endpoint Interface de SQS. El registro siguiente conserva el historial de Api y Web.

La [guía de presentación](../../calidad/DEMO-ACADEMICA-AWS.md) contiene la ventana temporal, el acceso de cada rol y la restauración del calendario.

## PostgreSQL completado

- Instancia existente `admision-unsch-db`, misma dirección y base lógica nueva `sia_unsch_demo`.
- `01-create-database.sql` creó la base vacía y el rol `sia_demo_lambda` inicialmente sin `LOGIN`.
- Se aplicaron las 21 migraciones de Prisma y se verificaron los 12 esquemas. La conexión de migración se validó
  antes de escribir. El motor de migración falló en la conexión directa, por lo que se usó un túnel temporal en
  `127.0.0.1` con verificación de la CA y el nombre de RDS. El túnel se cerró tras migrar.
- Se cargó la semilla de demostración y se crearon dos usuarios sintéticos, uno de ellos postulante. Las
  credenciales se cifraron para el usuario de Windows en el archivo local ignorado `.env.aws-demo.dpapi`.
- `02-grant-runtime.sql` se ejecutó solo en la demo. `03-audit-original.sql` se ejecutó en modo de solo lectura en
  `postgres` y `admision_unsch`. Después de aprobar ambas auditorías, se habilitó el rol con una clave SCRAM.
- Se comprobó la autenticación TLS del rol, los doce esquemas, el límite de cinco conexiones, el acceso al
  postulante sintético y el rechazo de la lectura en `admision_unsch` con SQLSTATE `42501`. El rol carece de
  permisos de creación en la base de demo y de modificación o borrado de su auditoría.

## Primer intento de Api y recuperación

El intento de crear `SiaUnsch-demo-Api` desde el ensamblado revisado publicó sus artefactos privados. CloudFormation
rechazó la creación de la API HTTP por `apigateway:POST` en la ruta regional de etiquetado de API Gateway v2. El
rollback también recibió `AccessDenied` al desasociar las políticas del rol de ejecución Lambda recién creado.

| Recurso | Estado observado |
| ------- | ---------------- |
| `SiaUnsch-demo-Api` | `ROLLBACK_FAILED` inicial. La pila original de este intento llegó a `DELETE_COMPLETE` después de adjuntar la política de recuperación. |
| Rol `SiaUnsch-demo-Api-ApiFunctionServiceRole52B9747B-omscU9OdKHbO` | Falló en el rollback inicial y se retiró al eliminar la pila. |
| Grupo `SiaUnsch-demo-Api-ApiLogs3D05D88B-XNA3qIrAqKYe` | Retenido por CloudFormation, con retención de siete días. El perfil directo recibió `AccessDenied` al eliminarlo. |
| API HTTP y Lambda de aplicación | Sin creación exitosa. |
| `SiaUnsch-demo-Web` y red exclusiva | Sin aprovisionar. |

La política [SIAUNSCHDemoApiRecoveryTemporary](../iam/SIAUNSCHDemoApiRecoveryTemporary.json) figura adjunta al rol
`cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2`. El borrado real de CloudFormation confirmó los permisos sobre
el rol residual. La creación de la API en el segundo intento confirmó el `apigateway:POST` regional de etiquetado.

## Segundo intento de Api

La pila actual quedó en `CREATE_FAILED`. CloudFormation preservó la Lambda, el rol y los logs nuevos, la API HTTP
`6cuitvvsg4`, la integración y la ruta `umx0h90` configurada con AWS IAM. El único recurso con `CREATE_FAILED` fue
`AWS::ApiGatewayV2::Stage`, al pedir `apigateway:TagResource` para `.../apis/6cuitvvsg4/stages`. La Lambda todavía
no se conectó a PostgreSQL porque el perfil de despliegue no pudo configurarla ni invocarla.

1. Adjuntar [SIAUNSCHDemoApiStageTagging](../iam/SIAUNSCHDemoApiStageTagging.json) al rol de ejecución de
   CloudFormation. El permiso cubre solo la colección de etapas de esa API en Ohio. Reintentar la pila actual
   con **Retry** en CloudFormation, preservando los recursos que completaron su creación.
2. Adjuntar [SIAUNSCHDemoApiValidationTemporary](../iam/SIAUNSCHDemoApiValidationTemporary.json) al
   `SIAUNSCHDeploymentRole`. El perfil recibió `AccessDenied` al consultar, configurar e invocar la función
   exacta de la demo. La misma política permite eliminar el grupo de logs retenido del intento anterior.
3. Configurar la función mediante Lambda y comprobar que `/api/v1/health/ready` pasa con RDS, que funciona la
   autenticación sintética y que Swagger y OpenAPI responden. Después desplegar CloudFront y, cuando se conozca
   su dominio HTTPS, añadir el origen exacto al CORS de S3.

## Validación de Lambda y recuperación de la etapa

Las políticas de validación y etiquetado quedaron adjuntas. La prueba `InvocationType=DryRun` devolvió `204` y
la consulta de Lambda confirmó `arm64`, `1024` MB y `28` segundos. El grupo de logs del primer intento ya no
existe, según `ResourceNotFoundException` al intentar eliminarlo con el permiso correcto.

CloudFormation reintentó la pila con la misma plantilla, identificador y parámetros, conservando los recursos
previos. La pila pasó a `UPDATE_FAILED`. Antes de volver a crear `$default`, el proveedor intentó borrar solo la
etapa fallida y rechazó `apigateway:DELETE` para `.../apis/6cuitvvsg4/stages/$default`. La revisión de
[SIAUNSCHDemoApiStageTagging](../iam/SIAUNSCHDemoApiStageTagging.json) concede ese permiso sobre la etapa exacta y
las actualizaciones de la ruta y la función actuales. Aplicar esa revisión antes de reintentar la misma pila.

La Lambda se configuró con los valores cifrados de la demo y se invocó directamente con eventos del formato
de HTTP API. Lambda usó `sia_unsch_demo`, la CA de RDS y una conexión de PostgreSQL por entorno. Resultados:

| Prueba directa en AWS | Resultado |
| --------------------- | --------- |
| `GET /api/v1/health/live` | `200` |
| `GET /api/v1/health/ready` | `200`, PostgreSQL `ok` |
| `POST /api/v1/auth/login` y `GET /api/v1/me` con cuenta sintética | `200` y `200` |
| `GET /api/v1/me` sin sesión | `401` |
| `GET /api/docs/` | `200`, interfaz Swagger |
| `GET /api/openapi.json` | `200`, OpenAPI 3.1.0 con 194 rutas |

### Revisión de IAM para completar Api y Web

- **Api.** Se contrastaron los esquemas regionales de `AWS::ApiGatewayV2::Stage`, `AWS::ApiGatewayV2::Route` y
  `AWS::Lambda::Function` con las políticas del repositorio. Recuperar requiere `DELETE` en `$default`. Actualizar
  la ruta y mover la Lambda a las subredes dedicadas requiere permiso sobre la ruta y la función existentes.
  Tras actualizar la configuración de Lambda por CloudFormation, volver a comprobar las variables y la conexión
  antes de abrir el acceso. Para reemplazar la API en el futuro habría que volver a autorizar el etiquetado de su
  creación. Para actualizar código o retirar recursos se deben acotar los permisos de mantenimiento a sus ARN.
- **Web.** `cdk diff --method=template` muestra solo recursos nuevos de la pila de demo. Se contrastaron sus
  recursos con los permisos de creación de S3, CloudFront, IAM, logs y la Lambda publicadora de Angular. Los
  permisos de actualización general y borrado posterior no están en la política de creación. Registrar los ARN
  propios de la Web al desplegarla para conceder permisos de mantenimiento o retiro únicamente sobre esos recursos.
  Los roles disponibles pueden leer los esquemas de recursos, pero `iam:GetPolicy` y `iam:SimulatePrincipalPolicy`
  devolvieron `AccessDenied`. La revisión de la política Web se basa en los JSON del repositorio, así que el
  despliegue sigue siendo la prueba definitiva de sus permisos efectivos.
- **Operación.** El CORS existente permite `http://127.0.0.1:4200`. El permiso de escritura de CORS solo se concede
  para el bucket de documentos. Leer sus reglas justo antes de guardar y comparar antes y después. Los DryRun
  confirmaron que falta `ec2:RevokeSecurityGroupIngress` en `sg-0335f8d4bd0cc7d5e`. AWS delimita esa acción por
  grupo de seguridad. Obtener el ID de la regla TCP 5432 de `179.1.157.61/32`, retirar esa única regla y después
  comparar las restantes. [SIAUNSCHDemoOperationsTemporary](../iam/SIAUNSCHDemoOperationsTemporary.json) reúne esos
  permisos y permite retirar las políticas temporales delimitadas del operador.

Mantener el acceso PostgreSQL temporal hasta validar Lambda. Retirar solo `179.1.157.61/32` de TCP 5432 al finalizar
la administración de base de datos y comprobar la conexión desde Lambda. Tras las comprobaciones retirar la política
de validación y el permiso del rol residual. Antes de retirar permisos de creación de API o etiquetado de etapas,
dejar documentados los permisos acotados que necesitaría CloudFormation para mantener o reemplazar esos recursos.

## Publicación de la API y prueba de documentos

CloudFormation recuperó la pila `SiaUnsch-demo-Api` sin recrearla. Al confirmar que la etapa omitida no existía
físicamente, el CDK creó `$default` como `DemoDefaultStage`. La Lambda, la API HTTP `6cuitvvsg4`, la integración
`my0no9b` y la ruta `umx0h90` conservaron sus identificadores. La etapa aplica 10 solicitudes/s y ráfagas de 20.

- API HTTPS en `https://6cuitvvsg4.execute-api.us-east-2.amazonaws.com`. Salud, autenticación sintética, perfil,
  Swagger y OpenAPI respondieron `200`. El perfil sin sesión respondió `401` y el perfil de personal con un token
  de postulante respondió `403`. OpenAPI expone 194 rutas.
- La Lambda pasó a `subnet-0773ce633f39ebb36` y `subnet-05803ed9f834f2801`, asociadas a `rtb-022859bdde5effbb1`.
  El endpoint gratuito de S3 `vpce-091ed8a6eec2f1aeb` quedó `available`. Tras el cambio de subredes, se restauró
  por Lambda la configuración cifrada de `sia_unsch_demo` y se verificó otra vez la conexión TLS por HTTPS.
- Se agregó el origen exacto `https://d1rbkzu153dwg3.cloudfront.net` al CORS del bucket de documentos con ID
  `sia-unsch-demo-cloudfront`. Se comprobó que la regla original de `http://127.0.0.1:4200` es idéntica.
- La prueba de documentos creó una inscripción sintética (`201`), obtuvo el formulario prefirmado, comprobó
  `OPTIONS 200` para CloudFront y `403` para un origen ajeno. El PDF ficticio se subió a `sia-unsch-demo/` (`204`).
  La confirmación y la consulta de la inscripción respondieron `200`. El PDF apareció en la lista y S3 rechazó
  su acceso sin firma (`403`).
- Se retiró la regla `sgr-0d9cbe98cdc29d9d2` de PostgreSQL para `179.1.157.61/32` y se verificó que las otras
  tres reglas no cambiaron. La prueba de salud posterior confirmó acceso a RDS desde Lambda.

## Primer intento de Web y diagnóstico de IAM

`SiaUnsch-demo-Web` preservó los recursos creados y quedó en `CREATE_FAILED`. La distribución `E10XWN59MTRIH0`
está `Deployed` con el certificado predeterminado de CloudFront. Su bucket Angular
`siaunsch-demo-web-webbucket12880f5b-qafzwzkyr9gs` bloquea las cuatro variantes de acceso público. Ya están
aprovisionados OAC, políticas de CloudFront, la función de rutas del portal y el rol del publicador.

En un contexto de incógnito de Edge, CloudFront sirvió la API y Swagger con `200`. La raíz del portal devolvió
`403` porque el publicador quedó pendiente. IAM rechazó `lambda:PublishLayerVersion` para la capa
`DeployAngularAwsCliLayer3A4B9A18` y `logs:CreateLogGroup` para el grupo del publicador. La política Web activa
`v1` usa un prefijo que no coincide con el nombre de la capa. Core `v1` admite logs de Api y el límite de
ejecución activo `v2` solo admite grupos con el prefijo `/aws/lambda/SiaUnsch-demo-`.

Actualizar las versiones predeterminadas de [SIAUNSCHCloudFormationWeb](../iam/SIAUNSCHCloudFormationWeb.json)
y [SIAUNSCHRuntimeBoundary](../iam/SIAUNSCHRuntimeBoundary.json). La primera acota la gestión a la capa del
publicador y su grupo de logs. La segunda permite escribir en los grupos explícitos de la demo. Tras actualizar
las políticas, reintentar la misma pila Web preservando el bucket y la distribución. Después de publicar Angular,
probar la página raíz, una ruta profunda y la sesión sintética en incógnito.

IAM Access Analyzer marcó `apigateway:TagResource` como `INVALID_ACTION`. El esquema regional
`AWS::ApiGatewayV2::Stage` lo exige y la etapa se creó con ese permiso, por lo que se conserva. También marcó
`cloudfront:CreateDistributionWithTags` como `INVALID_ACTION`. El JSON actualizado lo retira y conserva
`cloudfront:CreateDistribution` y `cloudfront:TagResource` con sus alcances existentes. En el límite de
ejecución, los dos filtros del contexto de cifrado de KMS usan `StringLike`, que coincide con el tipo de esas
claves de condición y conserva sus patrones anteriores.

Se desasociaron `SIAUNSCHBootstrapTemporary` y `SIAUNSCHDemoNetworkTemporary` de `SIAUNSCHDeploymentRole` una
vez completadas esas operaciones. Se mantienen las políticas de validación y operación mientras queda la revisión
de Web. El responsable de IAM puede retirar `SIAUNSCHDemoApiRecoveryTemporary` de CloudFormation tras la entrega
si no se necesita reemplazar la API HTTP. La política de etapa y las políticas Core, Web y de límite de ejecución
siguen siendo parte del mantenimiento de la demo.

La cuenta sintética de postulante se puede consultar al ejecutar `infra/demo/Show-DemoAccess.ps1` en la sesión de
Windows utilizada para el despliegue. El archivo de acceso está cifrado con DPAPI, excluido de Git y separado del
almacén de secretos de Lambda. La ventana no muestra credenciales AWS, de PostgreSQL ni de personal.

## Recuperación de Web y validación final

El 5 de diciembre de 2026 se verificaron `SIAUNSCHCloudFormationWeb` `v2` y `SIAUNSCHRuntimeBoundary` `v3`.
CloudFormation recuperó la misma pila `SiaUnsch-demo-Web` hasta `UPDATE_COMPLETE`, conservando el bucket y la
distribución. Confirmó la creación del publicador, la versión 1 de su capa y el recurso personalizado que sincroniza
Angular con S3. El grupo del publicador conserva los logs durante siete días.

| Comprobación en AWS | Resultado |
| ------------------- | --------- |
| S3 de Angular | `index.html` disponible. 132 objetos publicados, incluidos 68 archivos JavaScript y 1 CSS. Acceso público bloqueado y lectura sin firma `403`. |
| [Portal](https://d1rbkzu153dwg3.cloudfront.net/) en Edge privado | Raíz y rutas `/programas`, `/cronograma` e `/inscripcion` con `200`. El navegador cargó 15 archivos compilados al recorrer esas vistas. HTTP redirige a HTTPS. |
| [Inicio de sesión](https://d1rbkzu153dwg3.cloudfront.net/ingresar) | `200` y redirección a `/mi-cuenta` con la cuenta sintética de postulante. |
| Inscripción desde Angular | `201` al completar y enviar el formulario con una identidad y una foto sintéticas. |
| Documentos desde Angular | Consulta `200`, formulario prefirmado `200`, carga a S3 `204` y confirmación `200`. El PDF ficticio quedó visible en la lista de documentos. |
| [Swagger](https://d1rbkzu153dwg3.cloudfront.net/api/docs/) y [OpenAPI](https://d1rbkzu153dwg3.cloudfront.net/api/openapi.json) | `200`. Contrato OpenAPI 3.1.0 con 194 rutas. |

RDS `admision-unsch-db` continúa disponible. Se verificaron el bucket de documentos y su regla local de CORS,
las colas `sia-unsch-events` y `sia-unsch-events-dlq`, y la pila Api en `UPDATE_COMPLETE`. Todas las escrituras
de las pruebas se hicieron en la base y el prefijo de la demo con datos sintéticos.

Se desasociaron las políticas de validación y operación temporales del rol de despliegue al cerrar las pruebas.
Para una futura actualización que cambie la configuración de Lambda, habilitar temporalmente la restauración
de sus variables según el alcance de `SIAUNSCHDemoApiValidationTemporary` y comprobar la API antes de retirarlo.

AWS Budgets devolvió `NotFoundException` para `SIA-UNSCH-Demo-5USD` y la cuenta no tenía presupuestos al momento
de consultar. Falta definir el correo destinatario para las alertas de US$4 y US$5. La [estimación de la sesión](../DEMO.md#costo-incremental-estimado)
sigue por debajo de US$0,50 para una hora y hasta 1.000 solicitudes, excluyendo RDS.

### Retiro de la demo

Antes de retirar Worker, si la API debe seguir disponible, restaurar `OUTBOX_DISPATCH_MODE=inline` conservando sus demás variables. Confirmar que no queden operaciones de la demostración pendientes, deshabilitar los desencadenadores y revisar la DLQ. Tras autorizar el retiro, comenzar por `SiaUnsch-demo-Worker`. Esta pila contiene `vpce-0a93dc3113997912a`, el grupo de seguridad de ese endpoint, las colas `sia-unsch-demo-events` y `sia-unsch-demo-events-dlq`, Lambda, las reglas, el desencadenador y su rol. Comprobar que el endpoint deje de facturar y que se retiren las interfaces y logs retenidos del Worker. Si se conserva el endpoint S3 de la demo, quitar únicamente la regla `OnlyDemoDocumentsFromDemoWorker` de su política. Las colas históricas se conservan.

1. Antes de retirar recursos, revisar el inventario físico actual y autorizar los permisos de borrado únicamente
   sobre esos recursos. Eliminar `SiaUnsch-demo-Web` antes de Api. Esperar que CloudFront se deshabilite y completar
   el vaciado del bucket Angular dedicado si el recurso de despliegue no pudo ejecutarse.
2. Eliminar `SiaUnsch-demo-Api` y esperar que se retiren sus interfaces de red. Verificar que el grupo de logs
   propio de Api y el del publicador de Web, si existe, estén expirados o retirarlos por sus nombres exactos.
3. Retirar `vpce-091ed8a6eec2f1aeb`, desasociar las subredes de la tabla `rtb-022859bdde5effbb1` y eliminar esas
   subredes y esa tabla. Conservar la VPC, las rutas originales y `CDKToolkit`.
4. Quitar del bucket de documentos solo la regla CORS `sia-unsch-demo-cloudfront` y los objetos sintéticos de
   `sia-unsch-demo/`. Conservar el bucket y su regla local. Mantener RDS y la base de demo para futuras sesiones.
   El retiro de `sia_unsch_demo` y `sia_demo_lambda` es una operación de base de datos separada.
