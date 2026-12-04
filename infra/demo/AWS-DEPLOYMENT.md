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

## Estado de Api y recuperación

El intento de crear `SiaUnsch-demo-Api` desde el ensamblado revisado publicó sus artefactos privados. CloudFormation
rechazó la creación de la API HTTP por `apigateway:POST` en la ruta regional de etiquetado de API Gateway v2. El
rollback también recibió `AccessDenied` al desasociar las políticas del rol de ejecución Lambda recién creado.

| Recurso | Estado observado |
| ------- | ---------------- |
| `SiaUnsch-demo-Api` | `ROLLBACK_FAILED` por `ApiFunctionServiceRole52B9747B`. |
| Rol `SiaUnsch-demo-Api-ApiFunctionServiceRole52B9747B-omscU9OdKHbO` | La operación de eliminación falló por permisos. |
| Grupo `SiaUnsch-demo-Api-ApiLogs3D05D88B-XNA3qIrAqKYe` | Retenido por CloudFormation, con retención de siete días. |
| API HTTP y Lambda de aplicación | Sin creación exitosa. |
| `SiaUnsch-demo-Web` y red exclusiva | Sin aprovisionar. |

El administrador de IAM debe revisar y adjuntar temporalmente
[SIAUNSCHDemoApiRecoveryTemporary](../iam/SIAUNSCHDemoApiRecoveryTemporary.json) al rol
`cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2`. La política autoriza la ruta regional de etiquetado observada
y el retiro del rol residual exacto. Tras aplicar el permiso, comprobar el estado de la pila fallida, retirarla con
CloudFormation y esperar `DELETE_COMPLETE` antes de volver a desplegar `Api`. Confirmar que el rol residual pertenece
a ese intento y registrar el grupo de logs retenido para su retiro por separado. Después de validar Lambda y su
conexión a RDS, continuar con CloudFront y, cuando se conozca su dominio HTTPS, añadir el origen exacto al CORS de S3.

Mantener el acceso PostgreSQL temporal hasta validar Lambda. Retirar solo `179.1.157.61/32` de TCP 5432 al finalizar
la administración de base de datos y comprobar la conexión desde Lambda. Retirar la política temporal cuando se
hayan completado la recuperación y el despliegue.
