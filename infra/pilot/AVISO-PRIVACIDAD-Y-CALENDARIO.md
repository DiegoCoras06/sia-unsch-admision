# Aviso de privacidad y calendario del PILOTO

**Publicado en el PILOTO.** La versión `piloto-2026-12-08` incluye los datos de contacto confirmados por el responsable y está disponible en el formulario. Las inscripciones reales permanecen cerradas hasta contar con autorización institucional. [Portal PILOTO](https://d2253et4imncjo.cloudfront.net/inscripcion)

## Modelo del aviso

SIA-UNSCH es un proyecto académico del curso de Arquitectura de Software, sin validez institucional. La finalidad del piloto es demostrar el formulario de inscripción, la consulta de identidad del propio participante, el pago de prueba, la ficha y la activación de cuenta. La participación es voluntaria y la ficha tiene valor exclusivamente académico.

El aviso vigente contiene el nombre, el canal de contacto y el correo confirmados por el responsable. El participante puede usarlos para solicitar acceso, rectificación, supresión, oposición o retiro del consentimiento. El canal de contacto se muestra en el portal.

Cuando autorices el autocompletado y se verifique tu titularidad, el piloto enviará tu DNI a ApiPeru.dev para obtener nombres y apellidos. En la inscripción se guardarán los datos solicitados por el formulario y los registros asociados de la prueba en una base exclusiva del piloto. Usa archivos de prueba para las cargas. AWS procesa y aloja estos datos en Ohio, Estados Unidos. Culqi procesa únicamente operaciones de prueba con tarjetas de su sandbox. Para activar una cuenta por correo se usará la modalidad aprobada para los destinatarios del piloto, si está disponible.

El acceso a los registros se limita a los participantes titulares y al personal autorizado para operar la prueba. Las evidencias académicas se presentan sin nombres, DNI, correos, documentos personales ni tokens. Puedes completar el formulario manualmente desde el inicio. El autocompletado es opcional. Acredita tu titularidad antes de guardar la inscripción o consultar al proveedor. También puedes demostrar el sistema con datos sintéticos en el portal DEMO.

El plazo máximo de retención del piloto es de siete días después del cierre, para verificación y atención de solicitudes. La supresión en la base y el prefijo del piloto se realizará dentro de ese plazo. Las copias automáticas de RDS vencen según su política de retención. La decisión de apertura y la fecha de supresión deben quedar registradas antes de recibir participantes.

## Calendario de referencia

Hora de Lima (UTC−5). El calendario de DEMO es independiente.

| Hito | Fecha y hora de Lima |
| --- | --- |
| Apertura de inscripción ordinaria y pago de prueba | Pendiente de autorización institucional |
| Cierre de la convocatoria y del acceso académico | 15 de diciembre de 2026, 18:00 |
| Límite de retención y supresión | 22 de diciembre de 2026, 18:00 |

Antes de abrir, confirmar la autorización institucional, la vigencia del calendario y el cupo asignado a ApiPeru.dev. Registrar las ventanas de otras modalidades de acuerdo con su secuencia de negocio, si se incluyen en la prueba. Guardar los valores anteriores y comprobar que el cambio se aplica exclusivamente a `sia_unsch_piloto`.

El [script de publicación del aviso](postgresql/08-publish-privacy-notice-only.sql) usa TLS y exige que las modalidades y la reinscripción estén cerradas. En vista previa informa la versión y su huella y revierte. Con `publish_notice=true` guarda exclusivamente el aviso y su registro de auditoría. El aviso ya está publicado. La futura apertura del calendario requiere una operación autorizada sobre las etapas correspondientes.

## Limpieza de las pruebas

Anota en privado los códigos de postulante de las pruebas. Al terminar el recorrido, cierra su acceso académico y confirma que sus pagos sandbox y eventos pendientes ya se resolvieron. Con un DBA, ejecuta primero la vista previa del [script de limpieza](postgresql/04-cleanup-test-inscriptions.sql), usando una conexión TLS con validación de la CA y los códigos exactos separados por coma.

```powershell
psql 'host=<endpoint-RDS> dbname=sia_unsch_piloto user=<DBA> sslmode=verify-full sslrootcert=apps/backend/certs/global-bundle.pem' -W -v 'applicant_codes=<codigo1>,<codigo2>' -f infra/pilot/postgresql/04-cleanup-test-inscriptions.sql
```

La vista previa devuelve conteos y el inventario privado de objetos referenciados sin aplicar el borrado. Después de revisar el alcance y obtener autorización, `-v commit_cleanup=true` habilita la transacción de limpieza. Verifica y retira por separado solo las claves identificadas en `sia-unsch-piloto/`. Revisa la bitácora, las notificaciones sin código, las cargas temporales, las conversaciones y el estado académico cuando sus referencias no permiten atribuirlos a una prueba con certeza. Los datos de terceros, el catálogo, las convocatorias, las plantillas y las bases existentes quedan fuera de la operación.

Para la cohorte ficticia del 8 de diciembre, ejecuta primero el [inventario de examen y resultados](postgresql/06-inventory-integral-fixtures.sql) y la vista previa del [retiro del examen](postgresql/07-retire-integral-test-exam.sql), con la misma conexión TLS. La vista previa devuelve el alcance y revierte la transacción.

```powershell
psql 'host=<endpoint-RDS> dbname=sia_unsch_piloto user=<DBA> sslmode=verify-full sslrootcert=apps/backend/certs/global-bundle.pem' -W -f infra/pilot/postgresql/07-retire-integral-test-exam.sql
```

Tras aprobar expresamente el alcance, `-v commit_exam_cleanup=true` retira el examen `QA-1208-EXO`, su única asignación y su historial, la sede y el aula exclusivas, el lote de calificaciones y la versión publicada de prueba. El script aborta si cambia la selección, aparece un vínculo ajeno o queda un evento pendiente del examen. Ejecuta el retiro antes de la limpieza de inscripciones, ya que usa la inscripción ficticia como comprobación de alcance. Aplica la limpieza de inscripciones y objetos de S3 con su autorización correspondiente. [Matriz de validación](MATRIZ-VALIDACION-2026-12-08.md)

Referencia para el contenido del aviso. [Reglamento de la Ley de Protección de Datos Personales](https://www.gob.pe/institucion/anpd/normas-legales/6554453-16-2024-jus)
