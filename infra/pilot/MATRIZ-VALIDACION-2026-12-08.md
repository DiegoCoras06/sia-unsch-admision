# Validación funcional del PILOTO en AWS

**8 de diciembre de 2026, hora de Lima.** Se usaron registros ficticios en `sia_unsch_piloto`, con conexión PostgreSQL por TLS verificado. El calendario vigente y el aviso de privacidad conservaron su estado. Edge abrió los portales, reprodujo los recorridos públicos y ejecutó el checkout sandbox. El panel se probó mediante la API publicada con sesiones de los roles correspondientes. [PILOTO](https://d2253et4imncjo.cloudfront.net/) · [DEMO](https://d1rbkzu153dwg3.cloudfront.net/) · [Swagger del PILOTO](https://d2253et4imncjo.cloudfront.net/api/docs/)

## Doce módulos

| Módulo | Evidencia en AWS | Pendiente |
| --- | --- | --- |
| Convocatorias | `ADMISION` consultó la convocatoria `2027-I` con HTTP 200. Angular cargó las opciones de inscripción con las reglas del PILOTO. | La apertura pública requiere autorización institucional. |
| Configuración | Inicio y formulario original renderizaron en Edge. Los comunicados del panel respondieron HTTP 200. El aviso de privacidad publicado se mostró en el paso de revisión de Angular. | — |
| Inscripciones | Angular recuperó una inscripción ordinaria ficticia preparada en PostgreSQL. Tras el pago sandbox quedó `APTA`. La constancia y la ficha devolvieron PDF válidos y Edge descargó la ficha desde Angular. Se verificó en AWS el autocompletado real de nombres y apellidos con un titular autorizado. La pantalla de reinscripción validó un EXO ficticio con resultado publicado y mostró `eligible=false` porque la etapa está cerrada. | Alta pública completa con un titular autorizado y reinscripción exitosa en una etapa vigente. |
| Pagos | Angular abrió Culqi con llave de prueba. Un cargo de prueba quedó `RECHAZADO` y otro `AUTORIZADO` por S/ 300,00 simulados. PostgreSQL confirmó una orden `PAGADA`, un intento de cada tipo y una única referencia `chr_test_` aprobada. El reenvío devolvió HTTP 409. | — |
| Usuarios | Nueve roles ficticios completaron cambio obligatorio de contraseña, alta TOTP, emisión de códigos de recuperación y consulta de `/admin/me`. | Activación de una cuenta de postulante desde Angular, desde la creación hasta el canje del código de SES. |
| Seguridad | Ocho roles recibieron HTTP 403 al solicitar un recurso ajeno. Una solicitud anónima obtuvo HTTP 401. La cuenta `ADMIN` recibió HTTP 400 con un código MFA mal formado y HTTP 401 con código incorrecto y con el reenvío de un código válido ya utilizado. La auditoría recuperó el evento `exam.created` de la sesión de prueba. | — |
| Expedientes | Un EXO ficticio pasó de `BORRADOR` a `EN_REVISION`. Se descargaron y revisaron cinco PDF privados de S3. El dictamen dejó el expediente `AUTORIZADO`. Outbox, SQS y Worker movieron la inscripción a `PENDIENTE_PAGO`. | — |
| Exámenes | El coordinador creó sede, aula y examen ficticios. Distribuyó al único candidato apto de la prueba y confirmó la publicación. Angular devolvió `ASSIGNED`. El responsable de aula registró `PRESENTE`, la repetición devolvió `already=true` y se cerró la asistencia. | — |
| Resultados | El operador importó una calificación ficticia, procesó el lote y lo envió a aprobación. Su intento de aprobar recibió HTTP 403. `ADMISION` aprobó y Angular mostró el resultado `PUBLISHED` con el documento y código ficticios. | — |
| Notificaciones | El panel respondió HTTP 200. `PagoConfirmado`, `ExpedienteEnviado` y `ExpedienteDictaminado` quedaron encolados y procesados en un intento, sin errores ni paso por DLQ. El titular confirmó la recepción del envío de prueba de SES. | Canje del código desde **Mi cuenta**. La validación de entrega se realizó con un evento controlado. |
| Asistente | El PILOTO respondió HTTP 200 en modo `basico`. En Angular del DEMO, una pregunta ficticia obtuvo HTTP 200 en modo `ia` y una fuente. | — |
| Reportes | Ocho descargas HTTP 200 de inscripciones, pagos, expedientes y asistencia. Se comprobaron las firmas de los cuatro PDF y cuatro contenedores XLSX. | — |

## Nueve roles de personal

| Rol | Acceso autorizado, HTTP 200 | Acceso rechazado |
| --- | --- | --- |
| `ADMIN` | Usuarios | Auditoría sin sesión, HTTP 401 |
| `ADMISION` | Convocatorias | Usuarios, HTTP 403 |
| `TESORERIA` | Pagos | Usuarios, HTTP 403 |
| `EVALUADOR` | Expedientes | Pagos, HTTP 403 |
| `COORDINADOR_EXAMEN` | Exámenes | Usuarios, HTTP 403 |
| `RESPONSABLE_AULA` | Asistencia | Configuración de exámenes, HTTP 403 |
| `OPERADOR_RESULTADOS` | Resultados | Usuarios y aprobación de resultados, HTTP 403 |
| `SOPORTE` | Casos de atención | Pagos, HTTP 403 |
| `AUDITOR` | Auditoría | Usuarios, HTTP 403 |

Las cuentas de validación fueron adicionales a las del operador. Al terminar cada ejecución se desactivaron sus cuentas y se revocaron sus sesiones. La evidencia confirma el alta TOTP y la primera autenticación de los nueve roles. Los códigos de recuperación se emitieron y se descartaron durante la prueba.

## Verificaciones de despliegue

- El PILOTO y el DEMO devolvieron `ready` con `database: ok`. Edge renderizó el inicio y el formulario de ambos entornos. Las opciones de inscripción confirmaron la acreditación obligatoria del PILOTO y el proveedor simulado del DEMO.
- En Swagger del PILOTO se comprobó HTTP 200 para JavaScript y CSS con sus tipos MIME correctos. Edge desplegó el grupo de operaciones y mostró 14 operaciones en el grupo expandido.
- IAM confirmó que `SIAUNSCHPilotSharedNetworkOperator` ya está desadjuntada. Se verificó el límite `SIAUNSCHRuntimeBoundary` vigente y el permiso acotado del Worker en `SIAUNSCHPilotRuntimeBoundary`. [Evidencia del envío de SES](SES-Y-PERSONAL.md)
- El checkout y las descargas se validaron con una inscripción sembrada para la prueba. El primer intento de descarga reveló que el registro de prueba necesitaba el campo `legalNote` y una imagen de prueba en S3. Al completar esos datos, ambos documentos devolvieron HTTP 200 y la descarga desde Angular se completó.
- Los tres casos ficticios `29960446`, `29960447` y `29960448` quedan identificados para una limpieza selectiva posterior. El retiro del examen y del aula de prueba se registra abajo. [Procedimiento del PILOTO](README.md)
- La integración continua del código de activación y personal aprobó la revisión `4373e6d`. Las comprobaciones de esta matriz se hicieron sobre el entorno desplegado en AWS. [GitHub Actions](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/48108729390)

## Comprobaciones posteriores

- IdentityPreview respondió HTTP 200 con sesión académica inactiva. La consulta ficticia sin sesión y el origen ajeno devolvieron HTTP 403 con `Cache-Control: no-store, private`. Se repitieron las consultas en secuencia tras dos respuestas HTTP 503 al ejecutarlas en paralelo.
- Cuatro suites locales de Jest aprobaron 21 pruebas. La suite de integración validó una reinscripción permitida, su persistencia, el rechazo del duplicado y el rechazo de categorías excluidas en PostgreSQL temporal. También aprobaron las suites de IdentityPreview, acceso del PILOTO y envío SES. La comprobación local de reinscripción usó reloj de pruebas. En AWS, las ventanas ordinaria y de reinscripción seguían cerradas.
- En la verificación previa a la publicación, PostgreSQL confirmó cero avisos de privacidad del PILOTO y su endpoint público devolvió HTTP 500. DEMO respondió HTTP 200 en esa ruta y ambos entornos devolvieron `database: ok`. El estado tras publicar el aviso se registra abajo.
- La vista previa con rollback encontró tres inscripciones ficticias, dos intentos de pago, tres eventos y ocho claves de archivos. El inventario de solo lectura identificó un examen, una sede, un aula, una asignación, un lote y una versión publicada con una calificación. Confirmó cero vínculos de terceros detectados, cero pagos bloqueantes y cero eventos pendientes. La ejecución terminó sin borrar registros ni objetos. [Inventario SQL](postgresql/06-inventory-integral-fixtures.sql) · [Procedimiento de limpieza](AVISO-PRIVACIDAD-Y-CALENDARIO.md#limpieza-de-las-pruebas)
- La vista previa del retiro de `QA-1208-EXO` verificó su alcance en AWS y confirmó que el examen seguía presente después del rollback. En PostgreSQL temporal con las migraciones del proyecto se comprobó el retiro del examen ficticio y sus referencias, la conservación de la inscripción y de un segundo examen, y el rechazo de un aula vinculada a ese segundo examen. [Script de retiro](postgresql/07-retire-integral-test-exam.sql)
- GitHub Actions aprobó el commit de la matriz `e42ba39`. [Ejecución de CI](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/48121343294)

## Retiro autorizado del examen ficticio

- Antes del retiro se exportaron los nueve registros de las nueve tablas afectadas. La copia lógica quedó cifrada con DPAPI del usuario de Windows y fuera de Git. Se restauraron los nueve registros originales en PostgreSQL local con las migraciones del proyecto y se comprobó la igualdad de cada fila. La huella SHA-256 del respaldo lógico es `81c66acd928b6e285689df691d09615b1c230a056fb5f07a951c7a52492f1e83`.
- Se repitió la vista previa en `sia_unsch_piloto` por TLS. La inspección encontró ocho claves foráneas esperadas, 15 columnas de referencia y cero disparadores personalizados activos en las tablas afectadas. La transacción de retiro volvió a validar las dependencias y la huella de las filas bajo bloqueo antes de ejecutar el script aprobado.
- El retiro afectó solo el examen `QA-1208-EXO`, su vínculo de aula, la asignación y su historial, la sede y el aula ficticias y el lote, la versión y la calificación de prueba. Una conexión posterior confirmó cero exámenes EXO en `2027-I`, tres inscripciones ficticias conservadas, cero asignaciones huérfanas y cero versiones de resultados sin examen o lote válido. Las huellas de las inscripciones, convocatorias, etapas y avisos fueron iguales antes y después de la operación.
- Después del retiro, Edge cargó los formularios de PILOTO y DEMO con HTTP 200 y ambas API informaron `database: ok`. La consulta de la inscripción ficticia del examen siguió devolviendo `APTA` y la búsqueda de aula devolvió `NO_EXAM`. Se mantuvo cerrado el acceso para participantes reales y Culqi siguió en sandbox.

## Publicación del aviso de privacidad

- Se publicó la versión `piloto-2026-12-08` con el contacto confirmado por el responsable. La operación insertó exclusivamente el aviso y un evento `consent.published`. Una conexión TLS posterior comprobó la versión, la huella del texto y la existencia de un único evento de auditoría. El calendario y el número de inscripciones conservaron sus valores.
- En Edge, el formulario original del PILOTO obtuvo el aviso por HTTP 200. Se avanzó con datos ficticios hasta el paso de revisión, se abrió **Leer el texto de tratamiento de datos personales** y se comprobó el texto renderizado completo. La prueba se detuvo antes de enviar el formulario. DEMO siguió devolviendo su propia versión del aviso.
- Las tres modalidades y la reinscripción estaban cerradas al publicar el aviso. La comprobación en Edge devolvió una sesión académica inactiva para un visitante nuevo. La apertura general queda pendiente de autorización institucional. [Portal PILOTO](https://d2253et4imncjo.cloudfront.net/inscripcion)
- La plantilla activa de CloudFormation mantiene `PAYMENTS_PROVIDER=culqi-sandbox` para la API del PILOTO. La comprobación consultó la plantilla con el rol de lectura existente. La publicación del aviso no modificó AWS ni generó intentos de pago.

## Formulario del PILOTO publicado el 10 de diciembre de 2026

- Edge abrió el formulario original directamente desde `/inscripcion`, con los campos de nombres y apellidos editables y sin el bloque «Acreditar mi DNI». En un contexto nuevo, `/inscripcion?acceso=academico` mostró la pantalla de acceso por código. Las tres modalidades seguían cerradas. [Formulario del PILOTO](https://d2253et4imncjo.cloudfront.net/inscripcion)
- El ensayo local en Edge validó el canje y el llenado de los tres campos de nombres y apellidos con una respuesta ficticia. En AWS se comprobó que las solicitudes sin sesión y desde un origen ajeno devuelven HTTP 403.
- CloudFormation terminó en `UPDATE_COMPLETE` después de aplicar exclusivamente el cambio `SourceObjectKeys` del publicador de Angular en `SiaUnsch-pilot-Web`. Los comentarios existentes de CloudFront se conservaron mediante escapes Unicode en la plantilla enviada. PILOTO y DEMO devolvieron `database: ok` y DEMO conservó el mismo archivo Angular. [CI del cambio de Angular](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/48141889451)

## Autocompletado real verificado en AWS

- Edge abrió el formulario de inscripción con la sesión privada de un titular autorizado. Al ingresar su DNI, ApiPeru.dev completó el apellido paterno, el apellido materno y los nombres. La evidencia registra el resultado de la consulta sin incluir el DNI ni los nombres devueltos.
- Se verificó en AWS que un visitante puede escribir o elegir DNI ficticios para ensayar el autocompletado sin consumir consultas de ApiPeru.dev. Después de la consulta real, el acceso directo **Mi DNI** se mostró en la sesión privada. [Ejemplos del PILOTO](https://github.com/DiegoCoras06/sia-unsch-admision/commit/96295b9) · [Acceso privado Mi DNI](https://github.com/DiegoCoras06/sia-unsch-admision/commit/2d52e6c)
