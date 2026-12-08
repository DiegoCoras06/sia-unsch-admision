# Revisión de publicación del PILOTO

## Publicación en AWS

El 8 de diciembre de 2026 se desplegaron `SiaUnsch-pilot-Api`, `SiaUnsch-pilot-Worker` y `SiaUnsch-pilot-Web` en Ohio. GitHub Actions aprobó `8dc53ce` antes de la ejecución y aprobó `c8d423b` antes del cambio compartido de IdentityPreview. [CI de prepublicación](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/48076180690) · [CI del límite de IdentityPreview](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/48082548869)

La actualización Web de `436bbc3` publicó directamente el formulario de inscripción con captura manual. El código personal se usa solo al elegir la acreditación. Edge verificó modalidad, DNI, apellidos y nombres en AWS y que escribir ocho dígitos sin acreditar no inicia la consulta real. Una prueba separada con respuestas simuladas verificó que la acreditación activa el autocompletado. El recorrido con ApiPeru.dev, pago sandbox y ficha queda pendiente con el titular y el aviso publicado. [CI del formulario](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/48090424973) · [Inscripción](https://d2253et4imncjo.cloudfront.net/inscripcion)

Cost Explorer mostró un estimado de **US$4,97 de consumo y US$4,97 en créditos** para toda la cuenta del 1 al 8 de diciembre de 2026. El neto visible redondea a US$0,00. El dato es provisional y no atribuye el importe exclusivamente al piloto. SES está habilitado en sandbox en Ohio. La prueba de transporte del PILOTO llegó a SES mediante Transactional Outbox, SQS y el Worker. [Resultado y procedimiento SES](SES-Y-PERSONAL.md)

- CloudFront publica Angular desde un bucket S3 privado con OAC. La API HTTP y el Worker usan las subredes, el grupo y la instancia PostgreSQL existentes. Los endpoints cambiaron únicamente para agregar las declaraciones del piloto. El CORS admite su origen exacto además de las reglas vigentes. El preflight con el método `POST` de carga de documentos respondió HTTP 200. [Portal](https://d2253et4imncjo.cloudfront.net/) · [Inscripción](https://d2253et4imncjo.cloudfront.net/inscripcion) · [API](https://899hwo511m.execute-api.us-east-2.amazonaws.com/api/v1/health/ready)
- Edge abrió Angular en un contexto nuevo, con el acceso de titular visible y sin la indicación de DNI de ejemplo. Swagger UI renderizó trece grupos, incluidos los doce módulos y Sistema. Se expandió una operación y se ejecutó `/health/live` con HTTP 200. OpenAPI 3.1.0, el script y la hoja de estilos respondieron correctamente. [Swagger UI](https://d2253et4imncjo.cloudfront.net/api/docs/) · [OpenAPI](https://d2253et4imncjo.cloudfront.net/api/openapi.json)
- La primera corrección para reducir las solicitudes concurrentes de Swagger produjo HTTP 500 por un identificador duplicado en el JavaScript compilado. Se restauró el paquete anterior de la API y se añadió `node --check` a la compilación de los seis paquetes Lambda. El paquete verificado en `c46934f` se publicó únicamente en Api del piloto y pasó la comprobación real en Edge. [CI del paquete final](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/48086512152)
- `IdentityPreview` usa el límite dedicado y reconoce el nuevo origen. La consulta de estado devolvió HTTP 200, `method: academic` y acceso inactivo. El conjunto de cambios actualizó sus variables, artefacto y permisos. Se compararon los identificadores físicos antes y después, la fecha de modificación de la Lambda principal y las plantillas de Web y Worker de DEMO. Las comprobaciones no detectaron reemplazos ni cambios en esas plantillas y la Lambda principal quedó fuera de la actualización.
- El Worker consume `sia-unsch-piloto-events`, con `sia-unsch-piloto-events-dlq` configurada. El evento sintético de despliegue se registró en la outbox del piloto, pasó a SQS y quedó procesado al primer intento, sin errores ni paso a DLQ. Esta prueba no simula un fallo ni registra una inscripción.
- El rol de despliegue puede desprenderse de `SIAUNSCHPilotSharedNetworkOperator`. La política permite editar endpoints y CORS durante la publicación. El acceso de Api y Worker lo determinan sus roles y las políticas ya persistidas en los endpoints. Volver a adjuntar el permiso si se aprueba otro cambio de red.

### Pruebas de humo contra los módulos

| Módulos | Resultado en AWS |
| --- | --- |
| Convocatorias, Configuración, Inscripciones y Asistente | HTTP 200 en convocatoria vigente, contenido inicial, opciones de inscripción y sugerencias. Inscripciones declara `pilotIdentityRequired=true` e `identitySimulated=false`. |
| Seguridad y Reportes | HTTP 401 al acceder sin sesión a rutas administrativas. |
| Pagos, Expedientes, Exámenes, Resultados y Notificaciones | HTTP 400 ante consultas incompletas, sin introducir identificadores ni datos personales. |
| Usuarios | El aviso vigente devuelve HTTP 500 mientras no exista una versión publicada del aviso en la base del piloto. SES aceptó el envío de la prueba de transporte. La activación completa espera la publicación del aviso y la participación del titular. |

OpenAPI documenta los doce módulos. Las comprobaciones anteriores cubren disponibilidad, validación de entrada y control de acceso inicial. La inscripción real, el cargo de Culqi sandbox, la ficha, la activación de cuenta y las operaciones de gestión requieren un recorrido con el titular y el calendario aprobado. [Borrador de aviso y fechas](AVISO-PRIVACIDAD-Y-CALENDARIO.md)

## PostgreSQL

En `admision-unsch-db`, el 8 de diciembre de 2026 se aplicaron 21 migraciones únicamente en `sia_unsch_piloto`. La conexión administrativa usó TLS con validación de la CA. La verificación encontró los doce esquemas y cero migraciones sin resolver. Las huellas de permisos y configuración específica de `postgres` y `sia_unsch_demo` coincidieron con las capturadas antes de crear el piloto.

`sia_pilot_lambda` tiene un máximo de cinco conexiones y ningún rol heredado. Puede usar los doce esquemas del piloto y no puede modificar el registro de auditoría. La comprobación de `postgres` encontró `CONNECT` y `TEMP` heredados de `PUBLIC`, sin privilegios efectivos sobre tablas, columnas, secuencias ni funciones con privilegios de propietario. En `sia_unsch_demo` no heredó conexión. Los permisos de las bases existentes se conservaron.

El perfil `sia-unsch-deploy` pudo usar [SIAUNSCHPilotRuntimeOperator](SIAUNSCHPilotRuntimeOperator.json) para crear `sia-unsch/piloto/runtime`. El [inicializador](initialize-runtime.mjs) auditó las bases existentes antes de habilitar `LOGIN` y comprobó una conexión con la credencial del piloto y TLS. El secreto ya existe. El permiso de creación puede retirarse al cerrar la preparación.

La semilla explícita `--pilot` valida el destino, exige TLS verificado para RDS y evita crear cuentas, consentimientos de la DEMO o datos de postulantes. Antes de abrir inscripciones, registrar el aviso de tratamiento de datos aprobado para este piloto y configurar el calendario de prueba. La semilla deja los periodos del catálogo como referencia, sin abrir una ventana real por sí sola.

La verificación de la semilla en RDS encontró una convocatoria, 40 opciones académicas, 10 roles, cero usuarios y cero inscripciones.

## Políticas IAM usadas en el despliegue

Para reproducir la configuración en esta cuenta, crear las siguientes políticas administradas desde **IAM → Políticas → Crear política → JSON** y asignarlas al rol indicado. Las plantillas CDK seleccionan los límites de permisos.

| Política administrada | Asociación |
| --- | --- |
| [SIAUNSCHPilotRuntimeBoundary](SIAUNSCHPilotRuntimeBoundary.json) | Límite para los roles nuevos de Api, Worker y publicador de Web. |
| [SIAUNSCHIdentityPreviewBoundary](SIAUNSCHIdentityPreviewBoundary.json) | Límite dedicado para `SiaUnsch-demo-Api-IdentityPreviewRole` mediante una actualización acotada de su pila. Incluye los permisos efectivos de la identidad de DEMO y el acceso a su estado del piloto. |
| [SIAUNSCHPilotCloudFormationCore](SIAUNSCHPilotCloudFormationCore.json) | Adjuntar a `cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2`. |
| [SIAUNSCHPilotCloudFormationWeb](SIAUNSCHPilotCloudFormationWeb.json) | Adjuntar al mismo rol de ejecución. |
| [SIAUNSCHPilotRuntimeResolver](SIAUNSCHPilotRuntimeResolver.json) | Adjuntar al mismo rol de ejecución. Permite resolver exclusivamente el secreto del piloto. |

El rol de ejecución usa tres políticas adicionales sobre las siete previas. `SIAUNSCHRuntimeBoundary` ocupa 6.023 de los 6.144 caracteres permitidos. IdentityPreview usa un límite propio. El rol de despliegue de CDK ya tiene las acciones de cambios de CloudFormation. [SIAUNSCHPilotCloudFormationRead](SIAUNSCHPilotCloudFormationRead.json) es opcional en `SIAUNSCHDeploymentRole` para consultar directamente las tres pilas con AWS CLI. [Cuotas de IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_iam-quotas.html)

## Endpoints y despliegue

Las políticas de los endpoints existen desde la DEMO. Para reproducir la modificación de red aprobada, agregar las declaraciones correspondientes de [endpoint-policy-additions.json](endpoint-policy-additions.json) a cada política activa y conservar sus declaraciones actuales.

| Endpoint compartido | Permiso adicional |
| --- | --- |
| S3 Gateway `vpce-091ed8a6eec2f1aeb` | Limitar Api y Worker al prefijo `sia-unsch-piloto/` en el bucket de documentos. |
| SQS Interface `vpce-0a93dc3113997912a` | Permitir al Worker publicar exclusivamente en la cola del piloto. |
| Lambda Interface `vpce-00a8c513a42b39e78` | Permitir a la Api del piloto invocar IdentityPreview y Culqi sandbox. |

Un administrador puede realizar esa actualización en **VPC → Endpoints → Política**. Si se delega al perfil de despliegue, [SIAUNSCHPilotSharedNetworkOperator](SIAUNSCHPilotSharedNetworkOperator.json) se adjunta temporalmente a `SIAUNSCHDeploymentRole` y permite editar únicamente esos tres endpoints y el CORS del bucket compartido. Añadir solo el origen HTTPS que asigne CloudFront al piloto. Conservar los orígenes actuales del entorno local y de DEMO.

Antes de publicar se completaron la comprobación de TypeScript, las 23 pruebas de CDK y la síntesis. El `cdk diff --method template` mostró únicamente incorporaciones en las tres pilas nuevas. Los documentos IAM vigentes coincidieron con sus JSON y el `DryRun` comprobó el permiso de modificación en los tres endpoints.

1. Revisar el diff para Api, Web y Worker. El plan agrega la API HTTP, las funciones del piloto, dos colas propias y una distribución CloudFront con su bucket Angular privado. El diff usa un origen de API provisional. RDS, NAT y endpoints quedan fuera de esas tres plantillas.
2. Obtener el origen HTTPS de `SiaUnsch-pilot-Web`. Comparar la plantilla activa de la API DEMO con la actualización acotada de IdentityPreview. Añadir el origen exacto y `identityPilotAcademic=true`, reutilizar el secreto de ApiPeru.dev y comprobar que la Lambda principal de DEMO quede fuera del conjunto de cambios.
3. Completar `SiaUnsch-pilot-Worker` y `SiaUnsch-pilot-Api` con colas exclusivas, TLS y referencia dinámica al secreto. Usar las llaves de prueba de Culqi. Vincular CloudFront a la API del piloto, completar CORS y verificar la conectividad. Aprobar el aviso y el calendario del piloto antes de la primera inscripción real.

El único cargo fijo incremental previsto es el secreto dedicado, **US$0,40 por mes**, aproximadamente **US$0,09 por siete días** antes de créditos. El resto depende del consumo de almacenamiento, CloudFront, API Gateway, Lambda, SQS y CloudWatch. Esta estimación reutiliza los endpoints ya disponibles y el RDS vigente. [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [CloudFront](https://aws.amazon.com/cloudfront/pricing/) · [PrivateLink](https://aws.amazon.com/privatelink/pricing/)

## Validación con el titular

1. Confirmar en el panel de ApiPeru.dev el saldo vigente y reservar una parte para el piloto. El operador ejecuta `Open-ApiPeruDemo.ps1 -OrigenPiloto <HTTPS-exacto> -Cupo <saldo-asignado> -Minutos <ventana>`.
2. Verificar el DNI y el consentimiento del titular en privado. El operador usa `Open-ApiPeruDemo.ps1 -OrigenPiloto <HTTPS-exacto>` una vez para emitir el código. El titular abre `/inscripcion?acceso=academico` del PILOTO, canjea el código y continúa en el formulario original. El enlace habitual `/inscripcion` abre directamente el formulario con captura manual. Tras activar su sesión, el titular ingresa sus ocho dígitos para consultar y completar sus apellidos y nombres automáticamente.
3. Verificar en un contexto nuevo de Edge la recarga, el límite y el rechazo de un segundo canje o un DNI ajeno. Con autorización explícita del titular, enviar la inscripción y verificar el registro exclusivo en `sia_unsch_piloto`, el pago con credenciales sandbox y la etiqueta académica de la ficha PDF. La evidencia conserva códigos HTTP, conteos y resultado de las comprobaciones, sin DNI ni capturas con datos personales.
4. Al terminar, ejecutar `Open-ApiPeruDemo.ps1 -OrigenPiloto <HTTPS-exacto> -Cerrar` para revocar las sesiones temporales del piloto. La ventana de la DEMO es independiente.
