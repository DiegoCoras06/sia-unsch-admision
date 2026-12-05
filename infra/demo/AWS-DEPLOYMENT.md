# Registro de despliegue en AWS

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

Mantener el acceso PostgreSQL temporal hasta validar Lambda. Retirar solo `179.1.157.61/32` de TCP 5432 al finalizar
la administración de base de datos y comprobar la conexión desde Lambda. Tras las comprobaciones retirar la política
de validación y el permiso del rol residual. Antes de retirar permisos de creación de API o etiquetado de etapas,
dejar documentados los permisos acotados que necesitaría CloudFormation para mantener o reemplazar esos recursos.
