# Revisión de publicación del PILOTO

## PostgreSQL

En `admision-unsch-db`, el 8 de diciembre de 2026 se aplicaron 21 migraciones únicamente en `sia_unsch_piloto`. La conexión administrativa usó TLS con validación de la CA. La verificación encontró los doce esquemas y cero migraciones sin resolver. Las huellas de permisos y configuración específica de `postgres` y `sia_unsch_demo` coincidieron con las capturadas antes de crear el piloto.

`sia_pilot_lambda` tiene un máximo de cinco conexiones y ningún rol heredado. Puede usar los doce esquemas del piloto y no puede modificar el registro de auditoría. La comprobación de `postgres` encontró `CONNECT` y `TEMP` heredados de `PUBLIC`, sin privilegios efectivos sobre tablas, columnas, secuencias ni funciones con privilegios de propietario. En `sia_unsch_demo` no heredó conexión. Los permisos de las bases existentes se conservaron.

El perfil `sia-unsch-deploy` pudo usar [SIAUNSCHPilotRuntimeOperator](SIAUNSCHPilotRuntimeOperator.json) para crear `sia-unsch/piloto/runtime`. El [inicializador](initialize-runtime.mjs) auditó las bases existentes antes de habilitar `LOGIN` y comprobó una conexión con la credencial del piloto y TLS. El secreto ya existe. El permiso de creación puede retirarse al cerrar la preparación.

La semilla explícita `--pilot` valida el destino, exige TLS verificado para RDS y evita crear cuentas, consentimientos de la DEMO o datos de postulantes. Antes de abrir inscripciones, registrar el aviso de tratamiento de datos aprobado para este piloto y configurar el calendario de prueba. La semilla deja los periodos del catálogo como referencia, sin abrir una ventana real por sí sola.

La verificación de la semilla en RDS encontró una convocatoria, 40 opciones académicas, 10 roles, cero usuarios y cero inscripciones.

## Permisos IAM pendientes

Crear las siguientes políticas administradas desde **IAM → Políticas → Crear política → JSON**, con sus nombres exactos. Luego abrir el rol indicado y asociar los permisos correspondientes. Los límites se seleccionan como *permissions boundary* en las plantillas CDK.

| Política administrada | Asociación |
| --- | --- |
| [SIAUNSCHPilotRuntimeBoundary](SIAUNSCHPilotRuntimeBoundary.json) | Límite para los roles nuevos de Api, Worker y publicador de Web. |
| [SIAUNSCHIdentityPreviewBoundary](SIAUNSCHIdentityPreviewBoundary.json) | Límite dedicado para `SiaUnsch-demo-Api-IdentityPreviewRole` mediante una actualización acotada de su pila. Incluye los permisos efectivos de la identidad de DEMO y el acceso a su estado del piloto. |
| [SIAUNSCHPilotCloudFormationCore](SIAUNSCHPilotCloudFormationCore.json) | Adjuntar a `cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2`. |
| [SIAUNSCHPilotCloudFormationWeb](SIAUNSCHPilotCloudFormationWeb.json) | Adjuntar al mismo rol de ejecución. |
| [SIAUNSCHPilotRuntimeResolver](SIAUNSCHPilotRuntimeResolver.json) | Adjuntar al mismo rol de ejecución. Permite resolver exclusivamente el secreto del piloto. |

El rol de ejecución conserva sus siete políticas administradas. Con las tres asociaciones adicionales quedaría con diez. `SIAUNSCHRuntimeBoundary` ocupa 6.023 de los 6.144 caracteres permitidos. El límite exclusivo de IdentityPreview conserva ese límite compartido para los demás roles. El rol de despliegue de CDK ya tiene las acciones de cambios de CloudFormation. [SIAUNSCHPilotCloudFormationRead](SIAUNSCHPilotCloudFormationRead.json) es opcional en `SIAUNSCHDeploymentRole` para consultar directamente las tres pilas con AWS CLI. [Cuotas de IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_iam-quotas.html)

## Endpoints y despliegue

Los endpoints existentes se inspeccionaron y sus políticas todavía cubren los permisos de la DEMO. Tras aprobar la modificación de red, agregar las declaraciones correspondientes de [endpoint-policy-additions.json](endpoint-policy-additions.json) a cada política activa y conservar sus declaraciones actuales.

| Endpoint compartido | Permiso adicional |
| --- | --- |
| S3 Gateway `vpce-091ed8a6eec2f1aeb` | Limitar Api y Worker al prefijo `sia-unsch-piloto/` en el bucket de documentos. |
| SQS Interface `vpce-0a93dc3113997912a` | Permitir al Worker publicar exclusivamente en la cola del piloto. |
| Lambda Interface `vpce-00a8c513a42b39e78` | Permitir a la Api del piloto invocar IdentityPreview y Culqi sandbox. |

Un administrador puede realizar esa actualización en **VPC → Endpoints → Política**. Si se delega al perfil de despliegue, [SIAUNSCHPilotSharedNetworkOperator](SIAUNSCHPilotSharedNetworkOperator.json) se adjunta temporalmente a `SIAUNSCHDeploymentRole` y permite editar únicamente esos tres endpoints y el CORS del bucket compartido. Añadir solo el origen HTTPS que asigne CloudFront al piloto. Conservar los orígenes actuales del entorno local y de DEMO.

La comprobación de TypeScript, las 23 pruebas de CDK y la síntesis finalizaron correctamente. El `cdk diff --method template` con `sia-unsch-deploy` mostró solo incorporaciones en las tres pilas nuevas. La consulta de CloudFormation confirmó que todavía no existen. Los archivos IAM se revisaron contra los permisos disponibles y el tamaño de las políticas administradas. Su aplicación en AWS sigue pendiente.

1. Revisar el diff para Api, Web y Worker. El plan agrega la API HTTP, las funciones del piloto, dos colas propias y una distribución CloudFront con su bucket Angular privado. El diff usa un origen de API provisional. RDS, NAT y endpoints quedan fuera de esas tres plantillas.
2. Obtener el origen HTTPS de `SiaUnsch-pilot-Web`. Comparar la plantilla activa de la API DEMO con la actualización acotada de IdentityPreview. Añadir el origen exacto y `identityPilotAcademic=true`, reutilizar el secreto de ApiPeru.dev y comprobar que la Lambda principal de DEMO quede fuera del conjunto de cambios.
3. Completar `SiaUnsch-pilot-Worker` y `SiaUnsch-pilot-Api` con colas exclusivas, TLS y referencia dinámica al secreto. Usar las llaves de prueba de Culqi. Vincular CloudFront a la API del piloto, completar CORS y verificar la conectividad. Aprobar el aviso y el calendario del piloto antes de la primera inscripción real.

El único cargo fijo incremental previsto es el secreto dedicado, **US$0,40 por mes**, aproximadamente **US$0,09 por siete días** antes de créditos. El resto depende del consumo de almacenamiento, CloudFront, API Gateway, Lambda, SQS y CloudWatch. Esta estimación reutiliza los endpoints ya disponibles y el RDS vigente. [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [CloudFront](https://aws.amazon.com/cloudfront/pricing/) · [PrivateLink](https://aws.amazon.com/privatelink/pricing/)

## Validación con el titular

1. Confirmar en el panel de ApiPeru.dev el saldo vigente y reservar una parte para el piloto. El operador ejecuta `Open-ApiPeruDemo.ps1 -OrigenPiloto <HTTPS-exacto> -Cupo <saldo-asignado> -Minutos <ventana>`.
2. Verificar el DNI y el consentimiento del titular en privado. El operador usa `Open-ApiPeruDemo.ps1 -OrigenPiloto <HTTPS-exacto>` una vez para emitir el código. El titular entra en `/inscripcion` del PILOTO, canjea el código en la pantalla de acceso y continúa en el formulario original. Después de activar su sesión, solo ingresa sus ocho dígitos. El formulario consulta automáticamente y completa sus apellidos y nombres.
3. Verificar en un contexto nuevo de Edge la recarga, el límite y el rechazo de un segundo canje o un DNI ajeno. Con autorización explícita del titular, enviar la inscripción y verificar el registro exclusivo en `sia_unsch_piloto`, el pago con credenciales sandbox y la etiqueta académica de la ficha PDF. La evidencia conserva códigos HTTP, conteos y resultado de las comprobaciones, sin DNI ni capturas con datos personales.
4. Al terminar, ejecutar `Open-ApiPeruDemo.ps1 -OrigenPiloto <HTTPS-exacto> -Cerrar` para revocar las sesiones temporales del piloto. La ventana de la DEMO es independiente.
