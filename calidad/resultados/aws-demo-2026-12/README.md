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
