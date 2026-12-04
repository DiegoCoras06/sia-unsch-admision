# Revisión previa a la demo con documentos

El despliegue de Api y Web está autorizado. El SQL que modifica PostgreSQL y cualquier variante con el Worker activo
requieren su propia aprobación. Esta revisión no ejecutó cambios en AWS ni SQL sobre RDS.

## PostgreSQL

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
El puerto 5432 del RDS no respondió desde el equipo actual. Se requiere una ruta administrativa existente y
autorizada para aplicar el SQL. [Permisos sobre esquemas](https://www.postgresql.org/docs/18/ddl-schemas.html) ·
[Contraseñas en psql](https://www.postgresql.org/docs/18/app-psql.html).

## Red y S3

El perfil `sia-unsch-deploy` recibió `UnauthorizedOperation` para `DescribeVpcs`, `CreateRouteTable` y
`CreateVpcEndpoint`. Las dos comprobaciones de creación usaron DryRun. `GetBucketCors` recibió `AccessDenied`.
Para reintentar, el administrador de IAM puede adjuntar temporalmente
[SIAUNSCHDemoNetworkTemporary](../iam/SIAUNSCHDemoNetworkTemporary.json) al rol `SIAUNSCHDeploymentRole`.
La política limita la creación al VPC de RDS, exige la etiqueta `SIAUNSCHDemoNetwork=academic-demo` y autoriza
asociar únicamente las subredes y la tabla de rutas de la demo. Retirarla al terminar el aprovisionamiento.

Tras verificar los CIDR, se crearían dos subredes privadas nuevas, una tabla de rutas exclusiva y un endpoint
`Gateway` para `com.amazonaws.us-east-2.s3`. Las subredes y la tabla principal actuales conservan sus rutas.
La [política del endpoint](s3-gateway-policy.json), el límite de ejecución y el rol de Lambda acotan los objetos
accesibles a `admision-unsch-documentos-2027/sia-unsch-demo/*`. La aplicación antepone ese prefijo a lecturas,
escrituras, borrados y URLs prefirmadas. La base conserva las claves lógicas de los archivos.

El navegador envía el formulario prefirmado directamente a S3. El endpoint Gateway solo cubre las llamadas desde
la VPC. Hay que verificar que el CORS existente permita el origen de CloudFront y `POST` antes de probar esa ruta.
Si no coincide, se requiere aprobar una alternativa antes de cambiar el bucket. [S3 Gateway Endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html).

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
