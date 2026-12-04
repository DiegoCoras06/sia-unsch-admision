# Conectividad e IAM para la demo de SIA-UNSCH en Ohio

Cuenta `601068118284` · Región `us-east-2` · Entorno `demo` · Calificador CDK `hnb659fds`.

Los cinco archivos JSON están preparados para revisión y alta manual en IAM. Corresponden al **primer despliegue**
de las plantillas `Api`, `Worker` y `Web` vigentes. No se han aplicado en la cuenta.

## 1. Inventario y red propuesta

El inventario de `vpc-044161094936baa29`, consultado con `sia-unsch-deploy`, dio **0 endpoints y 0 NAT Gateways**.
Sus tres subredes públicas, en `us-east-2a`, `us-east-2b` y `us-east-2c`, heredan la ruta `0.0.0.0/0` hacia el
Internet Gateway. Las tres usan la ACL predeterminada `acl-0ee2026d40e8aa55e`. La regla 100 permite IPv4 de
entrada y salida. Los grupos de seguridad siguen filtrando las conexiones. El Internet Gateway por sí solo no
proporciona salida a Internet a Lambda porque la función no recibe una IPv4 pública.

Para una demo con los proveedores actuales (pagos simulados, identidad de prueba y correo por consola):

1. Cuando se apruebe la red, reservar dos subredes privadas sin solapamiento en la VPC de RDS, en dos zonas. Usar
   grupos dedicados para Lambda y endpoints. Pasar sus IDs a `LambdaSubnetIds` y `LambdaSecurityGroupIds`.
2. Permitir TCP 5432 desde el grupo de Lambda hasta el de RDS, conservando las reglas actuales. Mantener la ruta local
   de la VPC y TLS con validación del certificado. La Lambda inicia las conexiones y su grupo no necesita entradas.
3. Crear endpoints **Interface** para `com.amazonaws.us-east-2.ssm` y `com.amazonaws.us-east-2.sqs`, con DNS privado.
   Los grupos de esos endpoints admiten HTTPS (TCP 443) desde Lambda. Limitar sus políticas al prefijo
   `/sia-unsch/demo` y a la cola del proyecto, respectivamente. El Worker llama a SQS por SDK para publicar la outbox.
4. Asociar un endpoint **Gateway** de S3 con las tablas privadas. Limitar su política al bucket privado de documentos
   y verificar su propietario antes de usarlo. Mantener la compatibilidad con las subidas prefirmadas desde el navegador.
5. Mantener IAM en API Gateway y los disparadores del Worker desactivados durante la validación. Una vez autorizado
   el despliegue, la prueba de conexión a PostgreSQL será una petición firmada a `/api/v1/health/ready`.

Los endpoints cubren las llamadas a servicios AWS. Si se activan Culqi, OpenRouter o APIPerú, revisar la salida a
Internet desde las subredes privadas antes de habilitar esos proveedores.
[Red de Lambda en VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html) ·
[Diseño de despliegue](../../docs/adr/ADR-009-despliegue-aws-serverless.md).

### Costo comparativo en Ohio

Estimación en USD para 730 horas, antes de impuestos, créditos, transferencias entre zonas y costo del tráfico.
El RDS existente queda fuera de esta comparación.

| Variante                                         | Costo fijo estimado | Procesamiento                                                |
| ------------------------------------------------ | ------------------: | ------------------------------------------------------------ |
| SQS y SSM Interface en una zona, más S3 Gateway  |        US$14,60/mes | US$0,01/GB en los endpoints Interface                        |
| SQS y SSM Interface en dos zonas, más S3 Gateway |        US$29,20/mes | US$0,01/GB en los endpoints Interface                        |
| Un NAT Gateway zonal más una IPv4 pública        |        US$36,50/mes | US$0,045/GB procesado por NAT, más transferencias si aplican |

Cada endpoint Interface cuesta US$0,01 por hora y zona. El endpoint Gateway de S3 no añade tarifa de hora ni
procesamiento. La opción de dos zonas mantiene el diseño y cubre la demo sin salida general a Internet. La opción de
una zona reduce el costo fijo si se acepta el punto único de falla y se revisa el tráfico entre zonas.
[Tarifario de VPC de Ohio](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/current/us-east-2/index.json) ·
[Precios de PrivateLink](https://aws.amazon.com/privatelink/pricing/) · [Precios de NAT](https://aws.amazon.com/vpc/pricing/).

## 2. Políticas que debe crear el administrador

| Nombre exacto y JSON                                                      | Tipo                                                         | Destino                                                                                                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| [SIAUNSCHCloudFormationCore](SIAUNSCHCloudFormationCore.json)             | Administrada por el cliente                                  | Rol `cfn-exec` creado por el bootstrap. Funciones, roles, API Gateway, Logs y EventBridge.                            |
| [SIAUNSCHCloudFormationWeb](SIAUNSCHCloudFormationWeb.json)               | Administrada por el cliente                                  | Mismo rol `cfn-exec`. Bucket nuevo del portal, CloudFront y publicación de Angular.                                   |
| [SIAUNSCHRuntimeBoundary](SIAUNSCHRuntimeBoundary.json)                   | Administrada por el cliente, usada como permissions boundary | Roles de ejecución que creen las tres pilas. Aplicar al sintetizar con `runtimeBoundaryName=SIAUNSCHRuntimeBoundary`. |
| [SIAUNSCHBootstrapTemporary](SIAUNSCHBootstrapTemporary.json)             | Insertada temporal                                           | `SIAUNSCHDeploymentRole`, solo durante el bootstrap autorizado.                                                       |
| [SIAUNSCHParameterWriterTemporary](SIAUNSCHParameterWriterTemporary.json) | Insertada temporal                                           | Operador que cargará los `SecureString`. Retirar cuando termine.                                                      |

En **IAM → Políticas → Crear política → JSON**, se crean las tres administradas con ruta `/`. En **IAM → Roles →
Permisos → Crear política insertada**, se asigna la temporal de cada fase. Si el rol llega a la cuota de políticas
insertadas, puede adjuntarse ese mismo JSON como política administrada temporal y retirarla al terminar.

Las dos políticas de CloudFormation se pasan al **rol de ejecución** mediante bootstrap. La política Core exige el
límite en `iam:CreateRole`. Limita `iam:PassRole` a los roles de Lambda del proyecto y la adhesión a las dos políticas
AWS de ejecución de Lambda que usa la plantilla. El límite no concede permisos por sí solo y limita lo que puedan hacer
las políticas insertadas en esos roles. No se usa como límite de `cfn-exec`.

El alcance es la creación inicial y sus lecturas de estabilización. CloudFront exige `Resource: "*"` para ciertas
creaciones antes de que existan los IDs. Las escrituras sobre S3 se limitan a los buckets nuevos de portal y bootstrap
en las políticas de aprovisionamiento. La política Core permite leer los ZIP del bucket de bootstrap. Los permisos
de uso de la cola y de documentos existentes corresponden a los roles Lambda, bajo el límite de ejecución.

Usar estos JSON con un **primer despliegue controlado**. Las políticas de CloudFormation no incluyen el conjunto de
acciones para destruir o actualizar recursos de la demo. Si hay un error de creación y el rollback exige eliminar
recursos, revisar primero cuáles se crearon y conceder la limpieza de forma separada y por ARN. Las políticas se
contrastaron con las plantillas y con los permisos de los proveedores de CloudFormation. La autorización efectiva y
los permisos condicionales que requiera AWS se confirman en el despliegue aprobado.
[Permisos de CloudFront](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudfront.html) ·
[Límites de permisos de IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html).

## 3. Bootstrap previsto y comprobaciones

En el inventario inicial la cuenta regional carecía de `CDKToolkit`, de los cinco roles estándar y de
`/cdk-bootstrap/hnb659fds/version`. El bootstrap de la demo en `us-east-2` terminó en `CREATE_COMPLETE` y publicó
la versión `34`. Las plantillas actuales requieren una versión de bootstrap de al menos 6.

Después de la autorización y de adjuntar la política temporal:

```powershell
$siaExecutionPolicies = 'arn:aws:iam::601068118284:policy/SIAUNSCHCloudFormationCore,arn:aws:iam::601068118284:policy/SIAUNSCHCloudFormationWeb'
npm.cmd run cdk -w @sia/infra -- bootstrap aws://601068118284/us-east-2 --profile sia-unsch-deploy --no-bootstrap-customer-key --cloudformation-execution-policies $siaExecutionPolicies
```

Esto aprovisionará únicamente `CDKToolkit`, su bucket de artefactos, su repositorio ECR, los cinco roles y el
parámetro estándar de versión. Se usa la clave administrada por AWS para el bucket. La política temporal permite
adjuntar al rol de ejecución solo las dos políticas de este proyecto y deniega adjuntar `AdministratorAccess` a
los roles de bootstrap. El bootstrap estándar incluye roles con permisos que abarcan más que las tres pilas.
Mantener la asunción de esos roles fuera del permiso temporal y revisar la confianza y el alcance de
`sts:AssumeRole` antes de autorizar un despliegue de la aplicación.

La primera versión de `SIAUNSCHBootstrapTemporary` aplicaba la condición `cloudformation:ChangeSetName` a
`DescribeChangeSet`. CloudFormation rechazó esa lectura incluso con el nombre corto. El bootstrap se completó
ejecutando un conjunto de cambios con nombre explícito tras comparar su plantilla original con la del CDK local.
El JSON actualizado autoriza la lectura sobre `CDKToolkit` y conserva la condición de nombre para las operaciones
que crean, ejecutan o eliminan conjuntos de cambios.

Verificar `CREATE_COMPLETE`, el valor del marcador y la política adjunta a `cfn-exec`. Retirar
`SIAUNSCHBootstrapTemporary`. El bootstrap sin artefactos tiene un costo fijo cercano a cero con la configuración
indicada. El almacenamiento, por ejemplo, cuesta unos US$0,023 por 1 GB-mes en S3 Standard de Ohio; se cobran
también solicitudes y transferencias según uso. Los binarios actuales son ZIP y no requieren almacenar imágenes en ECR.
[Bootstrap de CDK](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-env.html) ·
[S3 en Ohio](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-2/index.json) ·
[Precios de ECR](https://aws.amazon.com/ecr/pricing/).

Antes de autorizar el primer despliegue, sintetizar con el límite y verificar que cada `AWS::IAM::Role` tenga
`PermissionsBoundary`. Preparar los parámetros de red y el bucket de documentos existente. Volver a ejecutar el
diff con `--method=template` sobre ese mismo ensamblado.

Para la demo con `configSource=environment`, suministrar una URL de PostgreSQL de un usuario de aplicación con
permisos limitados sobre una base con datos sintéticos. La cuenta maestra queda reservada para tareas de
administración y migraciones. Los parámetros enmascarados de ese modo se describen en la
[guía de infraestructura](../README.md#alternativa-con-parámetros-enmascarados-de-cloudformation). Para la
demostración docente, `configSource=lambda` permite introducir los secretos directamente en Lambda, según el
[procedimiento de demo](../DEMO.md#configuración-y-validación-tras-la-autorización).

```powershell
npm.cmd run synth -w @sia/infra -- --profile sia-unsch-deploy --region us-east-2 --no-lookups --no-staging -c runtimeBoundaryName=SIAUNSCHRuntimeBoundary
```

## 4. Cargar los SecureString sin exponerlos

1. Entrar en la consola AWS en `us-east-2` con el operador autorizado y abrir **Systems Manager → Parameter Store →
   Create parameter**.
2. Crear cinco entradas como máximo. Las cuatro obligatorias son estas:

   | Nombre completo                         | Contenido que se ingresa directamente en la consola                                                                   |
   | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
   | `/sia-unsch/demo/DATABASE_URL`          | URL PostgreSQL con el usuario de la aplicación. Codificar los caracteres especiales de la contraseña en la URL.       |
   | `/sia-unsch/demo/JWT_SECRET`            | Secreto de firma de sesiones, al menos 32 caracteres.                                                                 |
   | `/sia-unsch/demo/IDENTITY_TOKEN_SECRET` | Secreto de los tokens de identidad, al menos 32 caracteres.                                                           |
   | `/sia-unsch/demo/HMAC_SECRET`           | Secreto de HMAC, al menos 32 caracteres. Mantener el valor existente si de él depende el segundo factor del personal. |

   La quinta entrada, `/sia-unsch/demo/STAFF_SECRET_KEY`, solo aplica si esa clave ya se usa de forma separada para
   el segundo factor. En ese caso conserva su valor al migrar la base.

3. Seleccionar **Standard**, tipo **SecureString** y la clave predeterminada `alias/aws/ssm`. Pegar cada secreto en
   el campo **Value** de la consola. La política temporal limita `PutParameter` a esos nombres y deniega la
   sobrescritura. Mantén los valores fuera del chat, Git, el historial del terminal y las salidas de verificación.
4. Comprobar únicamente nombres y tipos con la política de preflight que ya existe y retirar la política temporal:

   ```powershell
   aws ssm describe-parameters --profile sia-unsch-deploy --region us-east-2 --parameter-filters 'Key=Path,Option=OneLevel,Values=/sia-unsch/demo' --query 'Parameters[].[Name,Type,Tier]' --output table
   ```

Los roles Lambda obtendrán los valores al arrancar por medio de `GetParametersByPath`. La validación anterior
consulta únicamente metadatos. [Controles de Parameter Store](https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-store-policy-conditions.html).
