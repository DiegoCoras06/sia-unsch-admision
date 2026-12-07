# Demostración académica de SIA-UNSCH en AWS

La ventana va del **5 de diciembre de 2026 a las 23:56** al **12 de diciembre de 2026 a las 23:56**, hora de Lima. Las etapas temporalmente abiertas se cierran por fecha. La infraestructura y los registros sintéticos permanecen disponibles hasta que se haga el retiro por separado.

- [Portal público](https://d1rbkzu153dwg3.cloudfront.net/)
- [Ingreso del personal](https://d1rbkzu153dwg3.cloudfront.net/admin/ingreso)
- [Ingreso de postulantes](https://d1rbkzu153dwg3.cloudfront.net/ingresar)
- [Swagger](https://d1rbkzu153dwg3.cloudfront.net/api/docs/) y [OpenAPI](https://d1rbkzu153dwg3.cloudfront.net/api/openapi.json)

## Credenciales y roles

Desde la raíz del repositorio, abrir la credencial del rol con `./infra/demo/Show-DemoAccess.ps1 -Rol ADMISION`, sustituyendo el rol según la tabla. El cuadro de Windows utiliza el almacén cifrado local y muestra un código MFA de corta duración cuando corresponde. Para la cuenta de postulante existente se usa `-Rol POSTULANTE`. Para la cuenta que completó la activación en esta ventana se usa `-Rol POSTULANTE_ACTIVADO`.

| Rol | Qué mostrar en el panel |
| --- | --- |
| `ADMIN` | Panel general, personal, permisos y auditoría |
| `ADMISION` | Convocatorias, cronograma, comunicados, asignación y aprobación de resultados |
| `TESORERIA` | Órdenes, pagos simulados, comprobantes y reportes de pagos |
| `EVALUADOR` | Expedientes asignados, documentos, observaciones y dictamen |
| `COORDINADOR_EXAMEN` | Programación, aulas habilitadas y distribución |
| `RESPONSABLE_AULA` | Registro de ingreso, asistencia e incidencias |
| `OPERADOR_RESULTADOS` | Importación de puntajes y envío de orden de mérito a aprobación |
| `SOPORTE` | Casos de atención y denuncias sintéticas |
| `AUDITOR` | Auditoría y reportes con el alcance de lectura de su rol |

El buzón usa direcciones con formato `activacion-<DNI sintético>@example.invalid`. Para una activación en vivo, abrir **Crear cuenta**, registrar el DNI sintético `99900049` y utilizar `./infra/demo/Show-DemoActivation.ps1 -Correo activacion-99900049@example.invalid` cuando llegue su código. La consulta usa S3 privado y el perfil local `sia-unsch-deploy`. El código se entrega fuera del portal, con correo de prueba. La outbox lo procesa en el ciclo del Worker. Se verificaron desde Angular el alta, la recepción cifrada, la confirmación y el inicio de sesión del DNI sintético `99900039`.

## Inscripción en vivo

Usar el DNI sintético `99900048` para la inscripción ordinaria y `99900049` con dígito verificador `5` para el alta de una cuenta en vivo. Evitar inscribir ambos antes de la exposición. Para el formulario de inscripción se puede usar lugar de nacimiento y residencia **Ayacucho → Huamanga → Ayacucho**, fecha de nacimiento `14/03/2008`, egreso `2025`, un colegio ficticio y el correo `activacion-99900048@example.invalid`. Elegir modalidad Ordinario y un programa que muestre vacantes. Como foto de prueba se puede seleccionar la [imagen local de ejemplo](../apps/frontend/public/img/escudo-unsch.jpg), que el formulario recorta. Como adjunto usar el [PDF sintético](../infra/demo/datos/documento-sintetico.pdf).

En **Mi inscripción**, elegir **Pagar ahora** y comprobar que se abre **Culqi en ambiente de pruebas**. Usar `review@culqi.com` y una tarjeta de la tabla oficial de sandbox. El recibo y la ficha se habilitan cuando el Worker procesa el evento de confirmación. Si se reactiva el simulador para la exposición, la misma pantalla muestra sus botones de prueba. [Guía de Culqi sandbox](../infra/demo/CULQI-SANDBOX.md#prueba-desde-el-navegador)

## Casos preparados

| Caso | DNI sintético | Código | Uso durante la exposición |
| --- | --- | --- | --- |
| Exonerado que asistió | `99900031` | `27000033` | Expediente, pago, aula `A-101` y resultado «No admitido», 55,00 puntos |
| Reinscripción comprobada | `99900031` | `27000066` | Reinscripción al Ordinario de S/ 180,00 pagada en Culqi sandbox con ficha descargada |
| Exonerado ausente | `99900037` | `27000058` | Resultado «Ausente» y caso disponible para efectuar una reinscripción en vivo |
| Inscripción ordinaria en vivo | `99900048` | Se genera al registrar | Inscripción, documento, pago sandbox y ficha |
| Activación en vivo | `99900049` | Verificador `5` | Alta y activación desde Angular con el buzón privado |

El [calendario aplicado](../infra/demo/calendario-ventana-demo.json) conserva las fechas exactas de la ventana. El Ordinario mantiene inscripción abierta hasta el 12 de diciembre a las 23:56 de Lima. Su horario de examen es independiente y la asignación de aulas del Ordinario todavía no se confirma. El [CSV de lectora](../infra/demo/datos/lectora-exo-demo.csv) es el que se importó en el examen EXO. Para la exposición, revisar el lote y la publicación existente desde el panel de Resultados.

## Guion de presentación

1. Abrir el portal en una ventana privada. Mostrar Programas, Cronograma y el reglamento en el visor. Destacar que los PDF públicos y los documentos privados tienen controles diferentes.
2. Usar una identidad reservada para recorrer la inscripción del Ordinario. Seleccionar un programa con vacantes, adjuntar una foto de prueba y guardar la solicitud. Volver a **Mi inscripción** con DNI y código. Cargar un documento sintético, pagar con una tarjeta de prueba de Culqi y descargar la ficha cuando se confirme la inscripción.
3. Abrir **Mi inscripción** con `99900031` y `27000033`. Comparar la vista del postulante con el dictamen del evaluador y su historial de observaciones y subsanación.
4. Ingresar como coordinador para mostrar la distribución y luego consultar el aula `A-101` como postulante. Mostrar el cierre de asistencia y el registro del responsable desde su panel.
5. Mostrar el lote CSV y la aprobación separada de resultados. Consultar los 55,00 puntos con `99900031` y `27000033`, y la condición de ausente con `99900037` y `27000058`. Con el segundo par se puede iniciar **Reinscripción al Ordinario** y crear una orden independiente por S/ 180,00.
6. Mostrar la activación desde Angular con el buzón privado. Enseñar un caso de Soporte, una notificación, una consulta al asistente con su fuente y un reporte PDF o XLSX.
7. Cerrar con Swagger, el diagrama de arquitectura, las evidencias de outbox, SQS y DLQ, y los costos de la ventana.

## Matriz de validación en AWS

La columna de evidencia indica qué se verificó en el entorno público. La [auditoría de despliegue](AUDITORIA-DESPLIEGUE-AWS.md#publicación-y-verificación-en-aws) conserva las comprobaciones previas que se reutilizaron en la demostración.

Las [evidencias de la ventana](resultados/aws-demo-2026-12/README.md) incluyen capturas y observaciones de los recorridos ejecutados desde Angular.

| Módulo | Comprobación en AWS | Evidencia |
| --- | --- | --- |
| Convocatorias | Se creó el borrador `2027-II` y se verificaron las etapas activas de `2027-I`, con fechas originales respaldadas. | Angular y consulta del cronograma publicado |
| Configuración | Se programó un comunicado sintético y se verificó su exclusión del listado público antes de la fecha. | Panel y consulta pública de la auditoría |
| Usuarios | Se completaron alta, activación e ingreso del postulante `99900039` con el buzón privado. | Angular y objeto cifrado de S3 |
| Seguridad | Se comprobaron los nueve roles con MFA, el `403` de Auditor en gestión de usuarios y el aislamiento de documentos del postulante. Soporte atendió un caso sintético. | Paneles y controles de API de la auditoría |
| Inscripciones | El flujo ordinario admitió registro, consulta y PDF privado. La reinscripción creó un nuevo código por S/ 180,00 y quedó otro exonerado elegible. | Angular y comprobaciones de S3 |
| Pagos | Los dos exonerados completaron el pago simulado inicial. En la fase Culqi sandbox se comprobaron aprobación, rechazo, reinscripción pagada e idempotencia con HTTP 409 al repetir el cargo. | [Pruebas Culqi](../infra/demo/CULQI-SANDBOX.md) y consulta de ficha PDF desde Angular |
| Expedientes | El evaluador autorizó los dos casos EXO. El primero pasó por carga de cinco documentos, asignación, observación y subsanación. | Angular, documentos sintéticos en S3 y estados persistidos |
| Exámenes | Se distribuyeron y publicaron las aulas de los dos exonerados. `27000033` consultó el aula `A-101` y descargó su ficha en PDF. Se registró su asistencia a tiempo y se cerró el examen. | Angular en el portal, Coordinación de Examen y Responsable de Aula |
| Resultados | Se importó un puntaje válido, se procesó el orden de mérito y Admisión aprobó la versión 1. El portal mostró «No admitido» con 55,00 puntos y «Ausente» sin puntaje. | Angular con dos roles distintos y consulta pública con DNI y código |
| Notificaciones | Se verificaron la bandeja, el aviso de pago, el buzón cifrado y la entrega de un solo efecto al repetir un evento. Un mensaje malformado llegó a la DLQ tras cinco recepciones. SES aceptó activación y notificación en el simulador. | [Pruebas SES](../infra/demo/SES-SANDBOX.md), SQS, DLQ y CloudWatch |
| Asistente | OpenRouter respondió sobre tasas, calendario y vacantes. La consulta personal respondió con el motor por reglas. | [Pruebas OpenRouter](../infra/demo/OPENROUTER.md) |
| Reportes | Se verificó un PDF con referencias internas válidas y se abrió el XLSX de inscripciones. | Descargas protegidas y validación de archivos de la auditoría |

Las pruebas locales dirigidas al expediente aprobaron ocho casos, incluido un evento de observación que llega después de la autorización. Otras ocho pruebas dirigidas comprobaron, entre otros casos, la renovación de una sola conexión física y la continuidad de una transacción. La publicación actualizó únicamente el código de las funciones de Api y Worker. La API quedó lista y el Worker confirmó TLS con `sia_unsch_demo`.

## Costos de la ventana

| Concepto | Estimación incremental antes de créditos |
| --- | --- |
| Dos endpoints Interface, SQS y Lambda en una zona cada uno | **US$0,02 por hora en conjunto** o **US$3,36** si ambos permanecen activos 168 horas, más datos procesados. |
| S3 Gateway Endpoint | Sin cargo horario del endpoint. |
| Tres secretos de integración | A US$0,40 por secreto al mes, aproximadamente **US$0,28** en siete días, más solicitudes. |
| Base fija de referencia | **US$3,64** en siete días con esos recursos durante toda la ventana. Excluye la instancia RDS existente y servicios por consumo. |
| Consumo medible del proveedor | El asistente registró **US$0,000505** por tres respuestas en AWS. OpenRouter tiene un tope acumulado de US$0,50 en su llave dedicada. Las pruebas anteriores registraron dos aceptaciones de SES en el simulador. |

Lambda, API Gateway, SQS, CloudFront, S3, logs y SES dependen del volumen, las cuotas y los créditos vigentes. La auditoría de cierre utilizó principalmente lecturas sobre los recursos existentes. El importe facturado AWS queda pendiente de revisión en la consola de facturación autorizada. Una comprobación anterior de Cost Explorer recibió `AccessDenied`; su API tiene un cargo por consulta. La consulta de inventario por el rol de lectura no devolvió presupuestos activos. Las alertas de US$4 y US$5 siguen pendientes de configuración. [AWS PrivateLink](https://aws.amazon.com/privatelink/pricing/) · [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [Cost Explorer](https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/) · [Amazon SES](https://aws.amazon.com/ses/pricing/)

## Vencimientos

| Elemento | Vigencia y comportamiento |
| --- | --- |
| Calendario temporal y buzón privado | Hasta el **12 de diciembre de 2026 a las 23:56** de Lima. Se cierran las etapas abiertas por la ventana y vence el buzón para nuevas activaciones. |
| ApiPeruDev | Cada invitación vence a los **cinco minutos** o al primer uso válido. El catálogo sintético y la captura manual permanecen en el formulario. |
| Culqi sandbox | El horizonte de costo aprobado del endpoint compartido llega al **14 de diciembre a las 00:07** de Lima. Su facturación sigue mientras el endpoint exista. |
| SES sandbox y OpenRouter | Las configuraciones desplegadas vencen el **14 de diciembre a las 00:07** de Lima. El Worker vuelve al modo de correo previo y el asistente responde por reglas. La llave de OpenRouter registrada vence después, el 14 de diciembre alrededor de las 11:55 de Lima. |

## Restauración y retiro

1. Al terminar la evaluación, conservar las evidencias y abrir el [respaldo exacto del calendario](../infra/demo/calendario-anterior-demo.json). Incluye las 13 etapas y los dos horarios de examen, en UTC. Para editar en el panel, convertir a hora de Lima, restando cinco horas.
2. Con el rol de Admisión, revisar **Convocatoria → Cronograma** y restaurar las fechas de las etapas modificadas según el respaldo. Con el coordinador, usar **Exámenes → Programación** para recuperar las horas originales de ingreso, cierre y publicación. Si Angular solicita un motivo, consignar «Restauración de la ventana de demostración».
3. Abrir el cronograma público y comprobar las fechas restauradas. Mantener los registros sintéticos y su auditoría como evidencia. Restaurar fechas no reabre la asistencia cerrada ni revierte resultados ya publicados.
4. Si se decide terminar antes del vencimiento, deshabilitar OpenRouter con `node .\infra\demo\set-openrouter-demo.mjs disable` y SES con `node .\infra\demo\set-ses-sandbox.mjs disable`. Tras confirmar los modos básicos, pasar Culqi al simulador con `node .\infra\demo\set-culqi-sandbox.mjs disable`. El orden conserva el endpoint requerido por OpenRouter hasta completar su desactivación. Dejar de emitir invitaciones de ApiPeruDev y conservar el catálogo sintético.
5. Para cerrar el buzón tras la evaluación, retirar solo `DEMO_MAILBOX_KEY` y `DEMO_MAILBOX_UNTIL` del Worker, conservando sus demás variables. El archivo local cifrado y los objetos del prefijo `sia-unsch-demo/buzon-demo/` quedan sujetos a una autorización de retiro independiente.
6. Si la infraestructura ya no se utilizará, revisar que la outbox, la cola y la DLQ no tengan trabajo de la demo por resolver. Confirmar el inventario y seguir el [retiro autorizado de las pilas de demo](../infra/demo/AWS-DEPLOYMENT.md#retiro-de-la-demo). Los endpoints Interface requieren retiro explícito para detener su costo horario. Conservar la instancia RDS, el bucket de documentos, las colas históricas, la VPC y `CDKToolkit`. Revisar por separado la retención de los secretos de integración.
