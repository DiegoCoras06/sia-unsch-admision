# Auditoría del despliegue integral de SIA-UNSCH

La [guía de la ventana académica](DEMO-ACADEMICA-AWS.md) reúne las evidencias más recientes, los usuarios sintéticos y los recorridos preparados para la presentación.

Revisión del 5 de diciembre de 2026 desde el commit `2574d58`. El [registro de despliegue](../infra/demo/AWS-DEPLOYMENT.md) conserva el inventario de las pilas actuales, las evidencias del navegador y el retiro. El [portal](https://d1rbkzu153dwg3.cloudfront.net/), la [API pública](https://6cuitvvsg4.execute-api.us-east-2.amazonaws.com/api/v1/health/ready), [Swagger](https://d1rbkzu153dwg3.cloudfront.net/api/docs/) y [OpenAPI](https://d1rbkzu153dwg3.cloudfront.net/api/openapi.json) conservaron sus URLs.

La [validación posterior en AWS](#publicación-y-verificación-en-aws) registra el estado después de aplicar las políticas IAM. Las secciones de diagnóstico y pruebas locales conservan el punto de partida de esa ampliación.

## Matriz de diagnóstico

Se contrastaron las 194 rutas y 211 operaciones del contrato OpenAPI publicado con el contrato del repositorio. Coincidieron los pares método y ruta. Las referencias locales indican casos disponibles en pruebas o SDD. La columna AWS distingue los flujos con evidencia de los que requieren una prueba funcional.

| Módulo | Funcionalidad | Estado local | Estado AWS | Dependencias | Problema detectado | Solución | Prueba requerida |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Convocatorias | Catálogo de programas, etapas, vacantes, tasas, requisitos y cronograma | SDD 001 y pruebas de contrato | Programas y cronograma verificados en Angular | Prisma, caché, S3 y rol de Admisión | PDF enmarcado bloqueado. Edición administrativa pendiente de validar | Política de cabeceras acotada a PDF y convocatoria sintética | Cambiar una etapa de prueba y comprobar vigencia, caché y permisos |
| Configuración | Comunicados, portada, consentimiento, contacto y activos | SDD 001/008 y pruebas de administración de contenido | Portada y consentimiento funcionando en la inscripción | S3, Admisión y soporte | Falta demostrar publicación, activo editable y caso de contacto | Crear contenido aislado con fechas de evaluación | Publicar, modificar y comprobar efecto en navegador |
| Usuarios | Registro, inicio/cierre de sesión, verificación y recuperación | SDD 002/008 y recorridos de cuenta | Inicio de sesión, perfil y rechazo sin sesión comprobados | Identidades mock, correo y TOTP | El proveedor `console` omite el correo real y no permite recuperar el código del destinatario | Incorporar buzón privado de pruebas para direcciones sintéticas | Registro, código de verificación, recuperación y cierre en sesiones distintas |
| Seguridad | Identidad, permisos, auditoría, MFA y padrón de inhabilitados | Diseño de roles y pruebas de autorización del backend | MFA y perfil validados en los nueve roles de personal. Auditor rechazado al consultar la gestión de usuarios, `403` | JWT, cookies, TOTP y roles de personal | Pendiente la cobertura funcional de cada rol y del padrón | Usar las cuentas sintéticas separadas y sus segundos factores | Verificar operaciones permitidas y denegadas por rol en el recorrido completo |
| Inscripciones | Ordinaria, reinscripción, consulta, fotografía y documentos | SDD 003/004 y E2E de inscripción | Registro desde Angular `201`, consulta y carga de PDF probadas | Etapas, programas, PostgreSQL, S3 y outbox | Reinscripción requiere un exonerado apto para ese recorrido | Sembrar exonerado sin vacante en una etapa sintética | Reinscribir, validar condiciones y descarga de ficha |
| Pagos | Orden, pago simulado, IPN y conciliación de tesorería | SDD 005 y prueba E2E de pago | Desplegado con `PAYMENTS_PROVIDER=mock`. Flujo completo pendiente | Inscripción pendiente, Tesorería y simulador | Culqi real queda fuera de los recorridos sintéticos | Validar el simulador y evaluar Culqi sandbox sin datos ni cargos reales | Confirmar que cambia el estado, probar duplicado y conciliación |
| Expedientes | Carga, subsanación y dictamen documental | SDD 004 y E2E de expediente | El bucket y CORS quedaron validados en el flujo de documentos de inscripción | EXO, S3 y rol Evaluador | Falta un expediente EXO y un dictamen en AWS | Preparar expediente sintético con documentos propios | Subir, observar, subsanar y verificar acceso ajeno denegado |
| Exámenes | Aulas, asignación, asistencia e incidencias | SDD 006 y E2E de examen | Pendiente de demostrar con candidatos aptos | Matrículas aptas, cupos y roles de examen | Faltan datos que recorran el proceso completo | Reutilizar semillas de sede y aulas | Asignar aulas, marcar asistencia y comprobar publicación |
| Resultados | Registro de puntajes, publicación y consulta | SDD 007 y E2E de resultados | Pendiente la demostración completa y la publicación programada | Asistencia, convocatoria, rol de resultados y Worker | La tarea periódica aún no está desplegada | Configurar el Worker y preparar un examen sintético calificado | Verificar etapa y publicación, puntaje propio y acceso ajeno denegado |
| Notificaciones | Buzón, avisos, correos y ventanas automáticas | SDD 010 y pruebas de outbox/SQS | Procesamiento local bajo demanda. Sin Worker programado ni DLQ de demo | PostgreSQL, EventBridge y SQS | Las colas históricas pueden contener eventos de otros entornos | Colas de demo y buzón privado para correo sintético | Verificar efecto en DB, reintento, duplicado y redrive real |
| Asistente | Base de conocimiento, chat y escalamiento | SDD 009 y E2E del asistente | Modo por reglas sin OpenRouter | Contenido, casos y API externa opcional | Sin proveedor externo configurado para la demo | Probar respuestas y escalamiento. Acordar un canal sandbox si se requiere el modelo | Comprobar respuestas, límites, escalamiento y borrado programado |
| Reportes | Exportaciones PDF y Excel, consolidación y dashboard | SDD 008 y recorridos de panel y reportes | Swagger documenta las operaciones. Descargas protegidas pendientes | Roles, inscripciones, pagos y resultados | Faltan registros de muestra y validación de archivos y sus totales | Preparar datos sintéticos completos y consultar con permisos diferenciados | Verificar firmas de archivo, apertura, exactitud y acceso denegado |

Se verificaron el ingreso con MFA y el perfil devuelto por la API para `ADMIN`, `ADMISION`, `TESORERIA`, `EVALUADOR`, `COORDINADOR_EXAMEN`, `RESPONSABLE_AULA`, `OPERADOR_RESULTADOS`, `SOPORTE` y `AUDITOR`. El personal ingresa en `/admin/ingreso` y el postulante en `/ingresar`. Desde la raíz del proyecto, `./infra/demo/Show-DemoAccess.ps1 -Rol AUDITOR` abre en Windows la credencial sintética y un código MFA temporal. `-Rol POSTULANTE` abre la cuenta de postulante. El mecanismo usa archivos cifrados de Windows ligados a la cuenta local y excluidos de Git.

La [semilla de personal sintético](../apps/backend/scripts/seed-demo-staff.ts) verifica la conexión TLS y la identidad SQL antes de escribir. Recibe las contraseñas iniciales por entrada estándar desde el almacén cifrado del operador, usa nombres y dominios ficticios, y conserva contraseñas, MFA y roles de cuentas existentes. Para ejecutarla se necesita un canal autorizado hacia la base de demo. La regla administrativa temporal se mantiene retirada.

## Visor de documentos públicos

Edge mostró la denegación del iframe causada por `X-Frame-Options: DENY`. Los siete PDF públicos se encontraron en CloudFront, devolvieron `206`, `application/pdf` y una firma `%PDF-` válida. El botón **Descargar** entregó el reglamento en Edge. El enlace **Ver documento completo** apunta al mismo PDF. La consulta directa de la ruta Angular devuelve el HTML de la aplicación, como corresponde.

La corrección declara `/docs/*.pdf` antes del comportamiento genérico de `/docs/*`. Solo esos PDF admiten marcos del mismo origen mediante `SAMEORIGIN` y `frame-ancestors 'self'`. Se mantienen OAC, `nosniff`, HTTPS, `DENY` en el portal y la API, y el soporte para solicitudes parciales. La comparativa CDK agrega una política y modifica la distribución actual. La nueva cabecera y el visor renderizado aún deben verificarse en AWS después de aplicar esa actualización.

## Pruebas ejecutadas durante la revisión

| Validación | Resultado |
| --- | --- |
| Jest sobre PostgreSQL efímero | 47 suites y 344 pruebas aprobadas. Cobertura de 92,11 % de líneas, 79,14 % de ramas y 91,86 % de funciones. La ejecución se inició durante la preparación del Worker. |
| Contrato OpenAPI local frente al publicado | 194 rutas y 211 operaciones idénticas por método y ruta. |
| PDF en AWS con `Range` | 7 de 7 con `206`, firma PDF y tipo MIME correctos. Edge reprodujo el bloqueo del iframe y descargó el archivo válido. |
| Navegador sin sesión en AWS | `/`, `/documentos/reglamento` y `/admin/ingreso` devolvieron `200` al navegar y al recargar. Angular renderizó el título de cada página. El visor del reglamento aún conserva el bloqueo descrito arriba. |
| CDK Diff de Web contra la pila activa | Agrega `PublicPdfHeaders` y actualiza una sola distribución, sin sustituciones ni eliminaciones. |
| CDK | 15 pruebas aprobadas, incluidas la prioridad del comportamiento PDF, el aislamiento de SQS, el arranque con desencadenadores apagados y la activación separada de las tareas de mantenimiento. |
| Angular E2E local | Inscripción aprobada. Incluyó DNI, autocompletado, fotografía recortada a 240 × 320, programa, importe, registro `201`, orden y rechazo de duplicado. Se ejecutó con un único PostgreSQL efímero y proveedores de prueba. |
| Pago simulado y ficha local | E2E aprobado con Angular compilado. La inscripción pasó a Apta, la ficha se descargó, el QR alterado se rechazó y el doble pago devolvió `409`. El recorrido reconoce el encabezado actual de la constancia. El token válido se verificó en la prueba de integración, ya que el ejecutor de navegador no decodificó el QR del PDF. |
| Cuenta local con correo de prueba | E2E aprobado con Angular compilado y buzón de archivos local. El flujo verificó el DNI, confirmó la cuenta con un código de correo, inició sesión, mostró la inscripción asociada y actualizó el celular. |
| Acceso de personal en AWS | MFA y perfil correcto para los nueve roles. Auditor recibió `403` al consultar la gestión de usuarios. Las cuentas y los segundos factores utilizados son sintéticos. |
| Aislamiento del postulante en AWS | Perfil `200`, una inscripción asociada y documentos propios `200`. Vincular el mismo código a un DNI sintético diferente devolvió `404`. La gestión de usuarios devolvió `403` con la sesión de postulante. |
| Logs de AWS | Cero entradas JSON con nivel de error en la consulta de seis horas para API y publicador Web. |

## Worker e IAM

La pila Worker aún no existe en AWS. `sia-unsch-events` usa SSE-SQS, 180 segundos y un máximo de cinco recepciones. `sia-unsch-events-dlq` es su cola de fallos. La revisión fue de solo lectura. Estas colas se conservan fuera del despliegue de la demo integral, porque sus mensajes no se pueden atribuir de forma segura a una base de datos a partir del identificador de outbox.

La variante local de CDK prepara `sia-unsch-demo-events` y `sia-unsch-demo-events-dlq`, la redirección de fallos limitada a ese par y un endpoint Interface SQS en una subred dedicada. El SDK del Worker usa explícitamente el DNS regional de ese endpoint. El DNS privado general de la VPC queda deshabilitado para el endpoint. Su política permite publicar exclusivamente en la cola nueva con el rol del Worker. Lambda administra el polling de SQS y entrega los lotes al Worker. El endpoint lo necesita el envío de la outbox desde el código en la VPC. [AWS Lambda con SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html) · [DNS de endpoints Interface](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-ec2-vpcendpoint.html).

El despliegue inicial del Worker conserva deshabilitadas las tareas y el consumidor. Antes de habilitarlos, se debe comprobar `current_database()` en `sia_unsch_demo`, TLS verificado, la cola de demo y el destino de almacenamiento. La API conserva el modo actual hasta activar el Worker con `enableWorkerProcessing=true`. El modo nuevo escribe la outbox en PostgreSQL y deja su publicación al Worker. El plan reserva hasta tres ejecuciones de API y dos de Worker, con una conexión por entorno y límite de cinco en el rol PostgreSQL. Las tareas diarias de retención y expiración se mantienen deshabilitadas hasta validar sus efectos en datos sintéticos y elegir explícitamente `enableDemoMaintenance=true`. El S3 Gateway Endpoint de la demo también requiere permitir al Worker usar únicamente `sia-unsch-demo/`.

| Política | Archivo JSON | Rol correspondiente | Acción requerida | Justificación |
| --- | --- | --- | --- | --- |
| `SIAUNSCHDemoWebUpdate` | [JSON](../infra/iam/SIAUNSCHDemoWebUpdate.json) | `cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2` | Adjuntar tras autorización | `cloudfront:UpdateDistribution` para la distribución existente `E10XWN59MTRIH0` |
| `SIAUNSCHDemoWorkerInfrastructure` | [JSON](../infra/iam/SIAUNSCHDemoWorkerInfrastructure.json) | `cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2` | Adjuntar después de aprobar el endpoint | Crear y mantener solamente las colas, el endpoint, los logs y los recursos del Worker de demo. También permite actualizar el código de la API existente |
| `SIAUNSCHRuntimeBoundary` | [JSON](../infra/iam/SIAUNSCHRuntimeBoundary.json) | Límite de ejecución existente de las funciones | Actualizar la versión predeterminada tras autorización | Añade la cola de demo y el grupo de logs del Worker. Las políticas del rol del Worker se limitan a las colas de demo |
| `SIAUNSCHDemoReleaseOperator` | [JSON](../infra/iam/SIAUNSCHDemoReleaseOperator.json) | `SIAUNSCHDeploymentRole` | Adjuntar temporalmente y retirar al concluir | Configuración cifrada de las funciones, prueba de colas exclusivas y cambio del endpoint S3 propio de la demo |

IAM Access Analyzer validó los cuatro JSON sin hallazgos. Los despliegues y pruebas reales determinarán los permisos efectivos de las operaciones nuevas. Los permisos de sustitución o retiro que dependan de identificadores generados se deben acotar después de inventariarlos.

Después de las autorizaciones correspondientes, aplicar primero la actualización de Web y comprobar en incógnito el iframe, la apertura directa y la descarga. Para el Worker, sintetizar y comparar con `createIsolatedDemoQueues=true` y los desencadenadores apagados. Configurar el entorno con el mismo mecanismo protegido utilizado por la API, el pool de una conexión y el proveedor de correo de prueba. Invocar `health.check` antes de habilitar la entrega desde SQS. Con mensajes sintéticos, verificar la fila de outbox antes y después de publicar, repetir la entrega del mismo identificador y comprobar que el efecto ocurra una sola vez. Para probar el redrive, comprobar el fallo de un mensaje en un lote mixto y su llegada a la DLQ de demo después de las cinco recepciones. Conservar el identificador sintético, los estados de base, los contadores y la hora de cada prueba como evidencia.

## Arquitectura actualmente desplegada

```mermaid
flowchart LR
    Docente -->|HTTPS| CF[CloudFront]
    CF -->|OAC| Web[S3 privado de Angular]
    CF -->|HTTPS /api/*| API[API Gateway HTTP]
    API --> Lambda[Lambda API ARM64]
    Lambda -->|TLS| DB[(RDS existente, sia_unsch_demo)]
    Lambda -->|S3 Gateway Endpoint| Docs[S3 privado de documentos]
    Lambda --> Logs[CloudWatch Logs]
    DB --- Outbox[Transactional Outbox en PostgreSQL]
    Rules[Reglas operativas de EventBridge] --> Worker[Lambda Worker ARM64]
    Worker -->|TLS| DB
    Worker -->|S3 Gateway Endpoint| Docs
    Worker -->|Endpoint Interface en us-east-2a| SQS[Cola exclusiva de demo]
    SQS -->|Lotes| Worker
    SQS -->|Cinco recepciones| DLQ[DLQ exclusiva de demo]
    Worker --> Logs
```

EventBridge ejecuta el publicador de la outbox y la tarea de notificaciones y resultados cada minuto. El publicador lee PostgreSQL y emite identificadores a SQS. El consumidor confirma el efecto en la misma base lógica. Las reglas diarias de purga y retención permanecen deshabilitadas.

## Costos estimados

Escenario de 1–5 usuarios, 1.000 solicitudes en la presentación y 10.000 en la semana. Para treinta días se modelan 30.000 solicitudes. Se toma una ejecución media de 1 s a 1 GB, hasta dos invocaciones programadas por minuto y dos diarias. El cálculo contempla solicitudes y duración de Lambda, API Gateway, CDN, operaciones de cola, almacenamiento y solicitudes S3, transferencia moderada y un volumen bajo de logs. El uso del nivel gratuito depende de las cuotas de la cuenta. Los rangos son proyecciones sin impuestos.

- Endpoint Interface SQS en una zona, **US$0,01/h**, más tráfico procesado. En dos zonas serían US$0,02/h. Un NAT Gateway añadiría tarifa horaria y procesamiento y ofrecería salida más amplia que la necesaria. Un endpoint Gateway de S3 no admite SQS. [PrivateLink](https://aws.amazon.com/privatelink/pricing/) · [Costos de VPC](https://aws.amazon.com/vpc/pricing/).
- El RDS existente es `db.t4g.micro` Single-AZ con 20 GiB `gp2`. El catálogo de Ohio reporta US$0,016 por hora y US$0,115 por GiB-mes. Se agrega al escenario US$0,005/h si la dirección pública IPv4 se factura. El estimado no incorpora créditos de la cuenta, copias fuera de la cuota ni ráfagas de CPU. [RDS PostgreSQL](https://aws.amazon.com/rds/postgresql/pricing/) · [Catálogo regional RDS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/us-east-2/index.json).
- Los montos en soles usan S/3,474 por US$ del último día disponible, 3 de diciembre de 2026. La serie del 4 de diciembre aún figuraba sin dato. [Serie BCRP de tipo de cambio interbancario de venta](https://estadisticas.bcrp.gob.pe/estadisticas/series/diarias/resultados/PD04638PD).

| Periodo | Consumo aplicación con/sin cuota, USD | Endpoint fijo, USD | RDS existente, USD | Total con/sin cuota, USD | Total aproximado, PEN |
| --- | ---: | ---: | ---: | ---: | ---: |
| Una hora | 0,01 / 0,05 | 0,01 | 0,02 | 0,04 / 0,08 | 0,15 / 0,29 |
| Dos horas | 0,01 / 0,06 | 0,02 | 0,05 | 0,08 / 0,13 | 0,27 / 0,45 |
| Un día | 0,02 / 0,15 | 0,24 | 0,58 | 0,84 / 0,97 | 2,92 / 3,37 |
| Siete días | 0,05 / 0,70 | 1,68 | 4,06 | 5,79 / 6,44 | 20,11 / 22,36 |
| Treinta días | 0,20 / 2,75 | 7,20 | 17,39 | 24,79 / 27,34 | 86,12 / 94,98 |

El incremento semanal estimado sin cuota gratuita es **US$2,38** frente al RDS existente. La estimación supone un PDF y recursos estáticos de tamaño moderado, sin pruebas masivas ni integraciones externas de pago. [Lambda](https://aws.amazon.com/lambda/pricing/) · [API Gateway](https://aws.amazon.com/api-gateway/pricing/) · [CloudFront](https://aws.amazon.com/cloudfront/pricing/) · [Amazon SQS](https://aws.amazon.com/sqs/pricing/) · [EventBridge](https://aws.amazon.com/eventbridge/pricing/) · [Amazon CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) · [Amazon S3](https://aws.amazon.com/s3/pricing/).

La última consulta autorizada a AWS Budgets confirmó que no había un presupuesto activo de la demo. En esta revisión, `SIAUNSCHDeploymentRole` no tuvo `budgets:ViewBudget` para repetir la consulta. El presupuesto propuesto es US$10, con alertas de gasto real en US$5, US$8 y US$10. Se necesita el correo de destino antes de configurarlo. [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html).

## Guion docente y cierre

1. Abrir el portal en incógnito y mostrar Programas, Cronograma y Reglamentos. Tras publicar la corrección, abrir el PDF dentro del portal y después descargarlo.
2. Consultar la cuenta sintética con `Show-DemoAccess.ps1`. Mostrar inscripción, consulta, el aislamiento del documento y el panel con un rol de prueba autorizado.
3. Cuando esté verificado el Worker, mostrar en la misma sesión la inscripción o el evento que lo origina, su confirmación en PostgreSQL y la evidencia de reintento y DLQ con eventos sintéticos.
4. Presentar Swagger, la arquitectura desplegada y el estado de cada módulo. Retirar los recursos de la demo con el [procedimiento vigente](../infra/demo/AWS-DEPLOYMENT.md#retiro-de-la-demo) y añadir allí el identificador del endpoint, las colas y la pila Worker cuando existan.

## Publicación y verificación en AWS

- **CloudFront.** `SiaUnsch-demo-Web` completó la actualización de la distribución `E10XWN59MTRIH0`. En un contexto nuevo de navegador, el reglamento se abrió dentro del iframe, el enlace apuntó al PDF correcto y la descarga entregó un archivo PDF válido. Las siete rutas públicas de documentos devolvieron `206`, firma `%PDF-`, `application/pdf` y `SAMEORIGIN`. El portal general conservó `DENY`.
- **Worker y red.** `SiaUnsch-demo-Worker` se creó en Ohio. La función ARM64 confirmó `current_database() = sia_unsch_demo`, `current_user = sia_demo_lambda` y TLS activo. `vpce-0a93dc3113997912a` es el endpoint Interface SQS en `us-east-2a`, con DNS privado general deshabilitado y uso explícito del DNS del endpoint. La política del endpoint S3 exclusivo de la demo conservó la regla de Api y añadió únicamente el ARN del Worker al prefijo `sia-unsch-demo/`.
- **Colas.** `sia-unsch-demo-events` y `sia-unsch-demo-events-dlq` existen en AWS y usan SSE-SQS. La cola principal tiene 180 segundos de visibilidad y deriva a la DLQ después de cinco recepciones. La DLQ solo acepta redrive de esa cola de demo.
- **IAM.** El rol de consulta de CDK asumido desde `sia-unsch-deploy` confirmó las nuevas políticas adjuntas. La actualización de CloudFront, la creación de recursos del Worker, la configuración de Lambda, la lectura de ambas colas y la modificación acotada del endpoint S3 confirmaron permisos efectivos para esas operaciones.
- **Api.** La actualización cambió el artefacto de Lambda y redujo la concurrencia reservada de cinco a tres. El entorno cifrado se conservó durante la operación de CloudFormation. `/api/v1/health/ready` devolvió `200` con PostgreSQL después del cambio. Worker tiene concurrencia reservada de dos y cada entorno usa una conexión.
- **Outbox.** Un caso sintético se registró mediante la API (`201`) y se consultó (`200`). Los pendientes pasaron de cero a uno con el consumidor deshabilitado. Una invocación del publicador devolvió un evento confirmado por SQS. CloudWatch registró el efecto de correo de prueba una vez. Al volver a enviar el mismo identificador a SQS, el Worker confirmó el lote y el efecto siguió apareciendo una sola vez. Una invocación de Lambda con un lote mixto devolvió únicamente el identificador malformado en `batchItemFailures`. Se usó `EMAIL_PROVIDER=console`.
- **Redrive.** El mensaje malformado falló cinco veces en el Worker a intervalos de 180 segundos y se observó en `sia-unsch-demo-events-dlq` con `DeadLetterQueueSourceArn` de la cola de demo. Durante el diagnóstico inicial, una lectura manual con visibilidad cero también agotó las recepciones de una copia del evento válido. La outbox volvió a enviarlo, el caso completó su efecto una sola vez y la repetición posterior se confirmó sin duplicarlo. Ambas entregas de diagnóstico quedaron en la DLQ.
- **Recursos conservados.** Los cuatro bloqueos de acceso público de S3 siguen habilitados en el bucket Angular. `admision-unsch-db` continuó disponible. La cola histórica mantuvo sus 180 segundos y la redirección tras cinco recepciones. El CORS del bucket de documentos conservó el origen local y el origen HTTPS exacto de CloudFront.
- **Descargas de la API.** La denuncia reveló que el adaptador Lambda convertía bytes PDF a texto. Se configuraron PDF y XLSX como respuestas binarias, conservando imágenes y JSON. Después de publicar, el adjunto de denuncia descargado coincidió byte a byte con el objeto original de S3. El reporte PDF y la ficha tenían referencias internas válidas y ExcelJS abrió el XLSX con una hoja.

### Comprobación funcional por módulo en AWS

| Módulo | Comprobación efectiva en la demo |
| --- | --- |
| Convocatorias | El formulario publicado calculó el código para los periodos I y II y creó el borrador `2027-II` (`201`). La API devolvió `400 VALIDATION_ERROR` para el periodo inválido y para el código que no coincidía con el año. La edición de una etapa del borrador se guardó y el calendario público conservó sus fechas. |
| Configuración | La portada devolvió bloques de contenido. Un comunicado sintético programado se registró en el panel y permaneció fuera del listado público antes de su fecha. |
| Usuarios | Inicio de sesión sintético, MFA de personal y perfil de postulante comprobados. Cierre de sesión `204` y rechazo `401` al intentar renovar esa sesión. El código por correo, la activación y el cambio de celular se probaron con buzón local. |
| Seguridad | Postulante y auditor rechazados con `403` al entrar en gestión de usuarios. Soporte cambió el caso sintético a «En atención». Una denuncia sintética devolvió `201`, su PDF privado devolvió `401` sin sesión y la consulta pública presentó solo datos de seguimiento. |
| Inscripciones | Inscripción y documentos previamente comprobados desde Angular. La consulta actual devolvió los documentos de la misma cuenta sintética. Reinscripción pendiente. |
| Pagos | Se aprobó un pago sintético con `mock`, se rechazó el segundo intento con `409`, el Worker dejó la inscripción Apta y se obtuvo la ficha PDF. La bandeja de postulante reflejó una notificación de pago. |
| Expedientes | Bandeja y estadísticas consultadas. No había expedientes y el servicio rechazó al postulante ordinario con `NOT_EXEMPT`. La etapa EXO vigente está cerrada. Quedan por verificar carga, subsanación y dictamen de un expediente EXO sintético. |
| Exámenes | Se consultaron dos exámenes. La consulta de aula de la inscripción sintética pagada devolvió `NOT_PUBLISHED`. Quedan por verificar reparto y asistencia con una programación preparada para la demo. |
| Resultados | Se consultaron dos procesos. La consulta individual devolvió `NOT_PUBLISHED`. Quedan por verificar carga, publicación y consulta de un puntaje sintético. |
| Notificaciones | La bandeja propia y el inventario administrativo respondieron. |
| Asistente | Contestó con los documentos requeridos y lápiz 2B, citó una fuente y declaró el modo `basico`. |
| Reportes | Se descargaron en memoria las exportaciones de inscripciones. Se validó la tabla de referencias del PDF y se abrió el XLSX como libro de Excel. |

Las cuatro pruebas locales dirigidas para la copia cubrieron el ingreso de personal, los dos rechazos por validación y la copia válida. Otras cuatro pruebas del adaptador Lambda cubrieron PDF, XLSX, imágenes y JSON. Angular se publicó en el bucket privado existente y las actualizaciones de Api cambiaron su artefacto Lambda sin restaurar variables ni desactivar la outbox. El contrato de Swagger conservó las 194 rutas y 211 operaciones.
