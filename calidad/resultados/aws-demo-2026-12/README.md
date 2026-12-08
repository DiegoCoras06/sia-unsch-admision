# Evidencias de la demostración en AWS

Las comprobaciones se realizaron el 6 de diciembre de 2026 en el portal Angular de CloudFront con datos sintéticos almacenados en `sia_unsch_demo`. Cada rol se abrió en un contexto nuevo del navegador.

| Recorrido | Observación |
| --- | --- |
| Activación de cuenta | Angular confirmó la activación de `99900039` y permitió iniciar sesión. El Worker depositó el código cifrado en el buzón privado. [Captura](cuenta-activada.png) |
| Expedientes EXO | Se autorizaron los casos `27000033` y `27000058`, con cinco requisitos cada uno. El historial de `27000033` conserva la asignación, observación y subsanación. |
| Pago de Exonerados | Angular confirmó ambos pagos con el proveedor `mock` y la interfaz de simulación. Después del procesamiento, ambas inscripciones pasaron a `APTA`. |
| Aula y asistencia | El portal devolvió `ASSIGNED` y aula `A-101` para `27000033`. La ficha se descargó desde Angular con `200` y firma PDF válida. El responsable marcó ingreso a las 11:01:14 y el coordinador confirmó la asistencia a las 11:02:09 de Lima. [Captura](asistencia-exo.png) |
| Puntajes | Operación de Resultados importó una fila válida, procesó el orden de mérito y lo envió a aprobación. Admisión publicó la versión 1 con otra cuenta. [Panel de publicación](publicacion-exo.png) |
| Consulta pública | `27000033` devolvió «No admitido», con 55,00 puntos. `27000058` devolvió «Ausente», sin puntaje. [Puntaje publicado](resultado-99900031.png) |
| Reinscripción | El portal creó `27000066` como reinscripción de `27000033`, por S/ 180,00, en estado `PENDIENTE_PAGO`. Se comprobó que `27000058` puede reinscribirse por el mismo importe y se dejó disponible. [Reinscripción registrada](reinscripcion-ordinario.png) |
| Estado para la exposición | La identidad de `99900048` se consultó desde el formulario del Ordinario con la etapa activa hasta el 12 de diciembre a las 23:56 de Lima. El DNI `99900049` pasó la verificación inicial y Angular mostró el formulario de contacto. Ambos quedaron disponibles para usarlos en vivo. |

La [guía de presentación](../../DEMO-ACADEMICA-AWS.md) incluye el acceso, el calendario, el guion y los demás módulos. La [auditoría AWS](../../AUDITORIA-DESPLIEGUE-AWS.md#publicación-y-verificación-en-aws) conserva las comprobaciones previas de IAM, PostgreSQL, archivos, outbox y DLQ.
## Cierre verificado el 7 de diciembre de 2026

La comprobación final usó el portal de CloudFront en contextos nuevos de navegador y las cuentas sintéticas existentes. Las operaciones de registro, pago, evaluación, publicación y activación se respaldan con las evidencias fechadas de la demo. En el cierre se consultaron esos estados y se conservaron los casos reservados.

| Comprobación del cierre | Resultado observado |
| --- | --- |
| Portal | Portada, programas, cronograma y formulario ordinario HTTP 200. `/health/ready`, Swagger y OpenAPI devolvieron HTTP 200. OpenAPI contiene 194 rutas. |
| Recorridos desde Angular | La reinscripción previamente pagada mostró estado `APTA` y entregó una ficha PDF válida. Consultar el EXO publicado devolvió aula A-101 y 55,00 puntos. |
| Casos reservados | El caso EXO reservado sigue elegible para reinscripción. El DNI reservado para activación pasó la verificación inicial. La búsqueda protegida del DNI reservado para el Ordinario devolvió cero inscripciones. |
| Roles | ADMIN, ADMISION, TESORERIA, EVALUADOR, COORDINADOR_EXAMEN, RESPONSABLE_AULA, OPERADOR_RESULTADOS, SOPORTE y AUDITOR ingresaron con MFA y abrieron la pantalla de su rol. Auditor obtuvo HTTP 403 al leer la gestión de usuarios. |
| Integraciones | Api conserva el catálogo sintético y Culqi sandbox activo. La vista previa de ApiPeruDev sin invitación devolvió HTTP 403. SES está en sandbox en Ohio, con envío habilitado y cuota de 200 por día. OpenRouter sigue disponible para las preguntas públicas de la demo. |
| Red y datos | Api, Web y Worker están en `UPDATE_COMPLETE`. CloudFront está desplegado con redirección HTTPS y OAC. Los dos buckets tienen bloqueo público en sus cuatro controles. API Gateway es HTTP con tasa 10 y ráfaga 20. Api y Worker apuntan a `sia_unsch_demo` con rol restringido, CA de RDS y una conexión por entorno. |
| PostgreSQL | El RDS existente informa versión 18.3 y acceso público a nivel de instancia. Para PostgreSQL se observó una regla por grupo de seguridad y una regla CIDR acotada, cero reglas abiertas a todo IPv4 o IPv6 y ausencia de la regla administrativa temporal. |
| Outbox y SQS | Modo `worker`. Cola cifrada, visibilidad de 180 segundos, redrive a la DLQ tras cinco recepciones, lotes de 10, fallos parciales habilitados y concurrencia del consumidor de 2. El Worker confirmó TLS a la base de demo. El límite IAM de ejecución vigente es v8. |
| IAM | Seis funciones comprobadas, Api, Worker y cuatro transportes, con `SIAUNSCHRuntimeBoundary` y ninguna política administrada `AdministratorAccess` adjunta a sus roles. |
| Reportes | Los reportes protegidos de inscripciones en PDF y XLSX devolvieron HTTP 200 con firmas de archivo válidas. |

Evidencias específicas de las cuatro integraciones. [ApiPeruDev](../../../infra/demo/IDENTIDAD-APIPERU.md) · [Culqi sandbox](../../../infra/demo/CULQI-SANDBOX.md) · [SES sandbox](../../../infra/demo/SES-SANDBOX.md) · [OpenRouter](../../../infra/demo/OPENROUTER.md)

La [validación posterior de Swagger UI en CloudFront](swagger-cloudfront.md) comprueba la carga de los archivos estáticos y la ejecución de una consulta desde la interfaz.

La [publicación y validación de la sesión académica de DNI](sesion-dni-aws.md) registra la recuperación de Api, el autocompletado controlado desde Angular y el estado de las integraciones de la demo.

### Regresión y PostgreSQL temporal

En el cierre, Jest con PostgreSQL 16.14 embebido aprobó **362 de 362 pruebas en 51 suites**. La cobertura V8 fue **92,23 % de líneas y sentencias, 91,81 % de funciones y 79,03 % de ramas**. CDK aprobó sus **18 pruebas**. GitHub Actions aprobó Backend, Frontend y E2E en el commit desplegado. [Ejecución de CI](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/47874379250)

En una ejecución local anterior, `event-queue` falló al adquirir una transacción de Prisma; `database-scalability` recibió un estado distinto de los HTTP 201 o 409 esperados durante una carrera. El segundo caso no registró el código inesperado. El bloqueo de inicio de transacción queda demostrado para el primero. Una misma causa para ambos sigue por verificar.

Jest utiliza una sola instancia de prueba y un solo worker. Para una comprobación aislada se ejecutaron esas dos suites después de terminar la cobertura completa. Aprobaron sus **10 casos**. Se observaron 100 lecturas concurrentes en 289 ms, 12 altas en 1 267 ms con códigos únicos y una carrera de ocho solicitudes con una alta, siete conflictos controlados y cero duplicados. Se mantuvieron la cobertura y los límites temporales de las pruebas. Si vuelve a ocurrir, registrar los códigos de respuesta y los tiempos de adquisición y ejecución de Prisma para identificar el punto preciso del fallo.

### Revisión de credenciales

Se sincronizó la llave local desde `.env.rds` hacia `.env`, con un identificador enmascarado de la anterior. Ambos archivos están ignorados, fuera del índice y ausentes de las rutas rastreadas en el historial revisado. El procedimiento local no interactúa con Secrets Manager.

Después de actualizar las referencias de GitHub se examinaron **2 518 blobs y 209 objetos de commits y etiquetas** alcanzables desde las referencias o el reflog local. La búsqueda por patrones de OpenRouter, AWS, GitHub, Culqi, ApiPeru, JWT y claves privadas no detectó coincidencias. Se revisaron los candidatos de PostgreSQL como credenciales de localhost o contraseñas de ejemplo. Este alcance no incluye historiales borrados del servidor, artefactos externos ni secretos codificados de formas que queden fuera de los patrones.

La revocación de la llave local expuesta se confirma desde el panel de OpenRouter. La [guía de rotación](../../../infra/demo/OPENROUTER.md#rotación-local-en-powershell) conserva el procedimiento seguro.
