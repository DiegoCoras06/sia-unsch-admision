# Presentación y defensa técnica

## Distribución sugerida — 15 minutos

|      Tiempo | Diapositiva    | Mensaje principal                                                 |
| ----------: | -------------- | ----------------------------------------------------------------- |
|   0:00–1:00 | Problema       | Trazabilidad, autoservicio e integridad durante picos.            |
|   1:00–2:00 | Solución       | Portal, inscripción, pago, examen, resultados y panel.            |
|   2:00–3:30 | Requerimientos | Diez SDD y atributos medibles.                                    |
|   3:30–5:00 | Arquitectura   | Monolito modular + Clean Architecture; por qué no microservicios. |
|   5:00–6:00 | Datos          | Esquemas, restricciones, transacciones, outbox e índices.         |
|   6:00–7:00 | Escalabilidad  | lazy loading, caché, pool y CDN.                                  |
|   7:00–8:00 | Confiabilidad  | circuit breaker, DLQ, health checks e idempotencia.               |
|   8:00–9:30 | Pruebas        | 362 Jest, 92,23 % de líneas, E2E AWS y nueve roles con MFA.        |
|  9:30–10:30 | k6             | 2 000 VU locales. p95 de meseta 975 ms sin caché y 440 ms con caché. |
| 10:30–13:30 | Demo           | Ficha existente, aula, puntaje, asistente y panel.                  |
| 13:30–14:30 | Despliegue     | AWS, DNS/CDN y evidencia final.                                   |
| 14:30–15:00 | Cierre         | decisiones justificadas y resultados medibles.                    |

## Guion de demostración

1. **Antes de proyectar.** Abrir el portal en una ventana privada y preparar las sesiones de Admisión, Evaluador, Responsable de Aula y Auditor. Abrir las credenciales sintéticas con `Show-DemoAccess.ps1` fuera de la pantalla compartida. Comprobar la ventana del calendario y de cada integración. [Accesos y casos de demostración](../../calidad/DEMO-ACADEMICA-AWS.md)
2. Mostrar el portal, el cronograma y el formulario Ordinario. Explicar que el DNI de demo completa datos sintéticos, que existe captura manual y que la vista previa real de ApiPeruDev requiere una invitación de un uso y consentimiento. Mostrar la evidencia de la vista previa durante la exposición.
3. En **Mi inscripción**, usar el caso de reinscripción pagada del guion de AWS. Mostrar la orden, el estado Apta y la ficha PDF. Explicar la reserva de la orden, el rechazo de un reintento de pago y la confirmación por outbox y Worker. [Flujo de Culqi](../../infra/demo/CULQI-SANDBOX.md)
4. En **Buscar mi aula** y **Resultados**, mostrar el caso EXO que asistió. El aula es A-101 y el resultado publicado es de 55,00 puntos. Mostrar la pantalla de asistencia y explicar que Operador y Admisión separan preparación y aprobación del lote.
5. Abrir el asistente y elegir la sugerencia sobre la tasa de colegio estatal o sobre vacantes de Medicina Humana. Mostrar la fuente. Preguntar «¿Cómo va mi inscripción?» para explicar cómo el seguimiento personal permanece en el monolito. Mostrar después la evidencia SES y el buzón cifrado. [OpenRouter](../../infra/demo/OPENROUTER.md) · [SES sandbox](../../infra/demo/SES-SANDBOX.md)
6. Abrir Swagger y consultar `GET /api/v1/health/ready`. Cerrar con el [diagrama de despliegue](../04-modelo-c4/despliegue-y-secuencias-aws.md), la [matriz de trazabilidad](matriz-trazabilidad.md) y [GitHub Actions](https://github.com/DiegoCoras06/sia-unsch-admision/actions).

Cuando el docente conceda tiempo adicional, usar el DNI ordinario reservado para enviar una inscripción, adjuntar el PDF sintético, pagar en sandbox y descargar la ficha cuando el Worker confirme el pago. Para la activación en vivo usar el DNI separado y consultar el código en la consola del operador. La presentación corta usa los casos ya procesados y deja disponibles las acciones de escritura.

Conservar fuera de la proyección `.env`, contraseñas, TOTP, tokens, DNI reales y la conexión de RDS.

## Plan alternativo si falla Internet

- ejecutar localmente con PostgreSQL embebido;
- conservar capturas de AWS, GitHub Actions y Swagger;
- llevar el informe y resultados en PDF;
- tener un video corto del flujo principal.

## Preguntas probables y respuestas

### ¿Por qué monolito modular y no microservicios?

El equipo y dominio no justifican la complejidad operacional de microservicios. El monolito permite transacciones y
despliegue simple; los límites automáticos permiten separar módulos en el futuro si la carga lo exige.

### ¿Dónde está Clean Architecture?

Dentro de cada módulo. Dominio y aplicación no dependen de Express, Prisma ni AWS. Los servicios externos implementan
puertos en infraestructura y las rutas son adaptadores de entrada.

### ¿Cómo evitan una doble inscripción?

El caso de uso valida la regla y PostgreSQL mantiene una restricción única. Una prueba lanza ocho solicitudes simultáneas
y demuestra una creación y siete conflictos HTTP 409.

### ¿Cómo evitan un pago doble?

Con claves de idempotencia, transacciones únicas y estados persistidos. Un segundo cobro efectivo queda marcado como
duplicado para devolución y genera un evento auditable.

### ¿Qué solucionó la caché?

Antes, con 500 usuarios aparecía 25 % de errores. Después de cachear catálogo y contenido, k6 alcanzó 2000 usuarios con
p95 de 589 ms y 0 % de errores.

### ¿La caché puede mostrar datos personales de otro usuario?

No. Solo se cachean rutas públicas. Inscripciones, pagos, sesiones y panel envían `Cache-Control: no-store`.

### ¿Qué ocurre si falla un proveedor?

El circuit breaker deja de insistir temporalmente. Los eventos asíncronos se reintentan y terminan en DLQ tras cinco
fallos para revisión y reintento manual.

### ¿Qué significan liveness y readiness?

Liveness indica que el proceso responde. Readiness comprueba que puede atender tráfico, incluida la base.

### ¿Por qué k6 local no demuestra capacidad productiva?

Demuestra el comportamiento del software, pero comparte recursos con el generador. La medición final debe ejecutarse en
AWS, cerca de RDS, observando CPU, conexiones, IOPS y latencia.

### ¿Qué contiene GitHub sobre la base de datos?

Esquema Prisma, migraciones y semillas sintéticas. No contiene datos personales, dump de RDS ni credenciales.

### ¿Cómo funciona CI/CD?

CI compila contratos, Lambda y Angular, verifica arquitectura y tipos, corre Jest y E2E. CD se habilita con OIDC de
GitHub después de aprobar CI, sin claves AWS permanentes.

## Lista de ensayo

- cada integrante explica una decisión y una evidencia;
- la demo dura menos de cuatro minutos;
- se memorizan 342, 92,24 %, 2000 VU, 589 ms y 0 %;
- se diferencia claramente qué está desplegado y qué no;
- se responde desde evidencia, sin afirmar resultados no medidos.
