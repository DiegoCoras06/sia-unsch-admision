# Revisión previa a la demo con documentos

El [registro de despliegue](AWS-DEPLOYMENT.md) recoge la ejecución posterior del SQL aprobado y el resultado del
primer intento de crear Api.

El despliegue de Api y Web está autorizado. El SQL que modifica PostgreSQL y cualquier variante con el Worker activo
requieren su propia aprobación. Esta revisión no ejecutó cambios en AWS ni SQL sobre RDS.

## PostgreSQL y alternativa recomendada

Usar una base lógica independiente `sia_unsch_demo` dentro de `admision-unsch-db` conserva la instancia, el
endpoint y la base original. `TEMPLATE template0` crea la base vacía. En ella se aplican las migraciones originales
y una semilla sintética. Prisma conserva los doce nombres de `@@schema` y el SQL de contadores, límites, outbox y
asignación de asientos sigue apuntando a los esquemas originales de los módulos, dentro de la base nueva. Evita
introducir una variante del cliente y de cada consulta calificada.

Scripts definitivos propuestos, en orden de aplicación una vez autorizados:

1. [Crear la base lógica y el rol sin acceso inicial](postgresql/logical-db/01-create-database.sql). Ejecutar con
   el DBA fuera de una transacción. La base permanece cerrada mientras se revocan los permisos predeterminados.
2. Verificar que `current_database()` es `sia_unsch_demo` antes de `prisma migrate deploy` y antes de sembrar datos
   sintéticos. Mantener la conexión administrativa restringida y configurar `ADMIN_INITIAL_FILE` en un directorio
   protegido, fuera de Git, si la semilla crea una cuenta inicial. Construir la URL administrativa de la demo
   sustituyendo el nombre de la base solo en la sesión de migración. Evitar los comandos que cargan `.env.rds`
   directamente porque ese archivo aún apunta a la base original.
3. [Conceder permisos de la aplicación](postgresql/logical-db/02-grant-runtime.sql). El rol tiene un máximo de cinco
   conexiones, sin propiedad de los esquemas ni permisos para crear objetos persistentes. El pool de Lambda usa una
   conexión por entorno.
4. [Auditar el acceso a la base original](postgresql/logical-db/03-audit-original.sql). La auditoría es de solo
   lectura. Conectar a la base original y pasar su nombre a `psql` con `-v original_database=<nombre>`.
   Una base existente puede seguir concediendo `CONNECT` a `PUBLIC`. El criterio es que el rol no pueda leer ni
   escribir los datos existentes o ejecutar funciones privilegiadas. Si la auditoría falla, mantener `NOLOGIN`
   y revisar los permisos sin modificar las ACL de la base original.
5. Configurar la contraseña con `\password sia_demo_lambda` en `psql`, habilitar `LOGIN` y probar la sesión del rol
   limitado contra `sia_unsch_demo`. Solo esa conexión entra en Lambda, con TLS y verificación de la CA de RDS.

La base lógica usa el almacenamiento provisionado de RDS, sin un segundo cargo de instancia. Puede incrementar el
espacio usado y el volumen de respaldo. No requiere NAT ni endpoints de pago. [Bases lógicas en RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Overview.DBInstance.html) ·
[CREATE DATABASE y template0](https://www.postgresql.org/docs/18/sql-createdatabase.html) ·
[Prisma multiesquema](https://docs.prisma.io/docs/orm/prisma-schema/data-model/multi-schema) ·
[Facturación de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html).

La verificación remota confirmó autenticación con TLS en una transacción de solo lectura y los doce esquemas
originales. Todavía no existen `sia_unsch_demo` ni `sia_demo_lambda`. La auditoría de ACL actual encontró `CONNECT`
para `PUBLIC`, sin concesiones públicas sobre tablas, columnas ni funciones con privilegios de propietario en
esquemas accesibles. No se cambia ese permiso de conexión. Los scripts comprueban el acceso efectivo del rol
cuando exista, antes de habilitar su inicio de sesión.

En el PostgreSQL efímero de Jest, el rol de prueba consultó los doce esquemas de la base migrada y ejecutó el SQL
de contadores, límites, relay de outbox y asignaciones. Una tabla homónima en otra base conservó su dato y su
lectura con el mismo rol devolvió `42501`. Pasaron 25 pruebas de aislamiento, outbox y exámenes. Este resultado
corresponde al entorno local. No se aplicaron los scripts propuestos en RDS.

### Alternativa anterior con esquemas prefijados

Mantener la instancia `admision-unsch-db`, la misma base y el mismo endpoint. Las tablas y los registros actuales
quedan en sus esquemas originales. La demo usa doce esquemas nuevos `sia_demo_*`, uno por módulo, y recibe únicamente
datos sintéticos. Prisma genera SQL con los nombres de `@@schema` de forma explícita. La variante de despliegue debe
generar su cliente con la asignación `módulo → sia_demo_módulo` y usar esa misma asignación en el SQL crudo de
contadores, límites, outbox y asignación de asientos. Verificar la asignación, las migraciones transformadas y la
semilla sintética antes de ejecutar cualquier DDL. Un cambio de `search_path` por sí solo no logra ese aislamiento.

Los scripts para revisar antes de autorizar son [creación de rol y esquemas](postgresql/01-create-isolated-role.sql)
y [concesión y comprobación de permisos](postgresql/02-grant-and-check-isolation.sql). El rol `sia_demo_lambda` se
crea sin `LOGIN`, membresías de roles, permisos administrativos ni privilegios de creación. El límite es de cinco
conexiones para el rol y una conexión en el pool por entorno Lambda. El DBA conserva la propiedad de las tablas.
Las únicas escrituras concedidas son en esquemas de la demo. El permiso de borrar o modificar eventos de auditoría
queda fuera de la concesión. La comprobación interrumpe la operación si detecta privilegios heredados sobre
objetos existentes de la base, incluidas funciones `SECURITY DEFINER` accesibles.

Tras aprobar el SQL y verificar la variante sobre una instancia temporal de pruebas, el DBA aplica la creación,
migra y siembra los esquemas nuevos y concede los permisos. Con un canal administrativo ya autorizado, configura el
secreto con `\password sia_demo_lambda` en `psql`, habilita `LOGIN` y valida los permisos con el rol de aplicación.
En Lambda se usa TLS con verificación de la CA de RDS. Las variables se incorporan directamente en la función.
Esta alternativa requiere aprobar y verificar el remapeo del cliente antes de usarla. [Permisos sobre esquemas](https://www.postgresql.org/docs/18/ddl-schemas.html) ·
[Contraseñas en psql](https://www.postgresql.org/docs/18/app-psql.html).

## Red y S3

Con [SIAUNSCHDemoNetworkTemporary](../iam/SIAUNSCHDemoNetworkTemporary.json) adjunta, el perfil
`sia-unsch-deploy` pudo leer el CIDR de la VPC y el CORS del bucket. `CreateSubnet`, `CreateRouteTable` y
`CreateVpcEndpoint` de tipo S3 Gateway devolvieron `DryRunOperation`. El intento de control de un endpoint
Interface para SQS devolvió `UnauthorizedOperation`. Los DryRun no crearon recursos. Retirar la política
temporal al terminar el aprovisionamiento.

La regla temporal de TCP 5432 `179.1.157.61/32` está presente en `sg-0335f8d4bd0cc7d5e`. Retirarla cuando termine
la administración de PostgreSQL y se haya validado la conectividad de Lambda, conservando las demás reglas.

Tras verificar los CIDR, se crearían dos subredes privadas nuevas, una tabla de rutas exclusiva y un endpoint
`Gateway` para `com.amazonaws.us-east-2.s3`. Las subredes y la tabla principal actuales conservan sus rutas.
La [política del endpoint](s3-gateway-policy.json), el límite de ejecución y el rol de Lambda acotan los objetos
accesibles a `admision-unsch-documentos-2027/sia-unsch-demo/*`. La aplicación antepone ese prefijo a lecturas,
escrituras, borrados y URLs prefirmadas. La base conserva las claves lógicas de los archivos.

El navegador envía el formulario prefirmado directamente a S3. El endpoint Gateway solo cubre las llamadas desde
la VPC. El CORS actual del bucket admite únicamente `http://127.0.0.1:4200`. Para la carga desde la demo, aprobar
una regla adicional para el origen HTTPS exacto de CloudFront, conservando las reglas actuales. Mantener este
cambio separado del aprovisionamiento de las pilas. [S3 Gateway Endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html).

## Worker y presupuesto

Para la demo principal bastan Api y Web con cuentas ya verificadas y resultados sintéticos publicados. El inicio de
sesión, la inscripción, el pago simulado, la carga y consulta de documentos y la consulta de resultados usan la API.
La aprobación de resultados guarda su estado y fecha en la misma operación. El Worker procesa reintentos de outbox,
avisos y correos diferidos, y tareas periódicas de resultados. Con el transporte `console`, la demo no entrega correos
reales. El código de Worker, SQS y DLQ se conserva.

Si se añade a la presentación el consumo real de SQS, debe aprobarse aparte el Worker y su conectividad. Como orden
de magnitud, 120 invocaciones ARM64 de 1 GB y 1 s cuestan unos US$0,0016 fuera de cuota, además de las solicitudes SQS
y logs. El acceso a SQS desde la VPC aislada mediante un endpoint Interface cuesta US$0,01 por zona y hora, más datos.
Con dos zonas durante una hora serían US$0,02 por el endpoint. El costo por hora continúa mientras exista.
[Lambda](https://aws.amazon.com/lambda/pricing/) · [SQS](https://aws.amazon.com/sqs/pricing/) ·
[PrivateLink](https://aws.amazon.com/privatelink/pricing/).

El presupuesto mensual de US$5 y los umbrales de US$4 y US$5 están autorizados. Falta un correo real para las alertas.
El perfil tampoco tiene `budgets:ViewBudget`. La creación corresponde a un operador de facturación con
`budgets:ModifyBudget` para `SIA-UNSCH-Demo-5USD` y acceso de lectura para comprobar los avisos.
