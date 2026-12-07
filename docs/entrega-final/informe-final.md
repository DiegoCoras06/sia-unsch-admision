# Informe final — Sistema Integral de Admisión UNSCH

> Cierre académico del 7 de diciembre de 2026, hora de Lima. El portal HTTPS está desplegado y se verificó en AWS. Los datos de portada corresponden al equipo.

## Datos generales

| Campo            | Información                                                                          |
| ---------------- | ------------------------------------------------------------------------------------ |
| Proyecto         | Sistema Integral de Admisión de la Universidad Nacional de San Cristóbal de Huamanga |
| Repositorio      | <https://github.com/DiegoCoras06/sia-unsch-admision>                                 |
| Arquitectura     | Monolito modular con Clean Architecture por módulo                                   |
| Frontend         | Angular 22                                                                           |
| Backend          | Node.js 22, Express 5 y TypeScript                                                   |
| Base de datos    | Amazon RDS PostgreSQL 18.3 en la demo y PostgreSQL 16.14 embebido en las pruebas |
| Portal académico | [SIA-UNSCH en CloudFront](https://d1rbkzu153dwg3.cloudfront.net/) |
| Integrantes      | **Completar nombres**                                                                |
| Curso y docente  | **Completar**                                                                        |
| Fecha de entrega | **Completar**                                                                        |

## 1. Resumen ejecutivo

El proyecto reemplaza procesos fragmentados de admisión por una plataforma web que concentra información pública,
inscripción, pagos, expedientes de exonerados, distribución de aulas, asistencia, resultados, notificaciones, atención y
administración. La primera versión funcional implementa diez especificaciones SDD y doce módulos de negocio.

La solución utiliza un monolito modular porque permite transacciones consistentes y un despliegue sencillo, pero protege
los límites mediante Clean Architecture y pruebas automáticas. El portal público y el panel administrativo consumen una
API REST documentada con OpenAPI. PostgreSQL separa los módulos en esquemas y aplica restricciones únicas, transacciones,
índices y una bandeja de eventos transaccional.

La suite final aprobó **362 de 362 pruebas Jest** con **92,23 % de líneas cubiertas**. En Angular sobre AWS se comprobó el acceso con MFA de los nueve roles, una ficha PDF de una inscripción pagada, un aula publicada y un puntaje visible. ApiPeruDev, Culqi sandbox, SES sandbox y OpenRouter conservan sus pruebas funcionales en AWS. Las pruebas de carga hasta 2 000 usuarios corresponden a la API local. [Evidencia de cierre](../../calidad/resultados/aws-demo-2026-12/README.md)

## 2. Problema y requerimientos

Los principales problemas identificados fueron la duplicación de información, los trámites presenciales, la poca
visibilidad del estado del postulante, los errores manuales en pagos y resultados, y la dificultad para atender picos de
demanda. Los actores, historias, requisitos funcionales, restricciones y atributos de calidad están documentados en
`docs/01-analisis-del-sistema/`, `docs/reglas-negocio.md`, `docs/trazabilidad-requisitos.md` y `docs/vision.md`.

Los requisitos se priorizaron alrededor de rendimiento, seguridad, disponibilidad, integridad, mantenibilidad,
interoperabilidad, usabilidad, confiabilidad y auditabilidad.

## 3. Análisis, diseño y arquitectura

La arquitectura de alto nivel contiene una SPA Angular, API Express, PostgreSQL, almacenamiento de documentos,
integraciones de identidad, pagos y correo, y un worker de eventos. El modelo C4 está documentado desde contexto hasta
código en `docs/04-modelo-c4/`.

La arquitectura de bajo nivel organiza las responsabilidades de presentación, aplicación, dominio e infraestructura dentro de los módulos. Las pruebas de fronteras vigilan que las dependencias de aplicación no lleguen directamente a Prisma, presentación o infraestructura y que los módulos conversen por sus entradas públicas. Los puntos de entrada Lambda componen los adaptadores. [Prueba de fronteras](../../apps/backend/tests/unit/arquitectura/limites-modulos.test.ts) · [Despliegue y secuencias](../04-modelo-c4/despliegue-y-secuencias-aws.md)

## 4. Desarrollo basado en SDD

Las carpetas `specs/001` a `specs/010` contienen requisitos, escenarios de aceptación, diseño y tareas técnicas. Cubren
portal, cuentas, inscripción ordinaria, exonerados, pagos, examen, resultados, panel, asistente y notificaciones. Los
contratos REST se consolidan en OpenAPI y Swagger, disponible en `/api/docs`.

La trazabilidad conecta requisito, especificación, tarea, implementación y prueba. La matriz de cierre añade la evidencia observable en AWS y el alcance de cada comprobación. [Matriz de trazabilidad](matriz-trazabilidad.md)

## 5. Implementación

El workspace npm integra Angular, Express, Prisma, contratos TypeScript, CDK y las pruebas. Los puertos desacoplan la aplicación de los proveedores. Se aplican transacciones y Transactional Outbox a pagos y notificaciones, reserva idempotente de órdenes, consumo idempotente en SQS, caché TTL con SWR y single-flight, y circuit breaker con respuesta por reglas en el asistente. [Decisiones arquitectónicas](../adr/README.md) · [Patrones](../03-diseño-de-software/patrones-diseño.md)

## 6. Base de datos y caché

PostgreSQL utiliza un esquema por módulo, restricciones únicas, índices por patrones de consulta, transacciones y
contadores atómicos. El pool es configurable. La caché en memoria protege catálogo, portada, comunicados, recursos y
dashboard. Las rutas públicas incluyen `Cache-Control` para CDN; los datos personales y administrativos usan `no-store`.

| Escenario concurrente del 26/11/2026  | Resultado                                        |
| ------------------------------------- | ------------------------------------------------ |
| 100 lecturas                          | 1410 ms, 0 errores                               |
| 12 inscripciones simultáneas          | 628 ms, 12 códigos únicos, 0 errores             |
| 8 solicitudes para el mismo documento | 1 creada, 7 conflictos controlados, 0 duplicados |

## 7. Pruebas y aseguramiento de calidad

| Tipo                    | Herramienta                            | Resultado                                                    |
| ----------------------- | -------------------------------------- | ------------------------------------------------------------ |
| Unitarias e integración | Jest + Supertest + PostgreSQL temporal | 362/362 aprobadas en 51 suites                               |
| Cobertura               | V8/Jest                                | 92,23 % líneas y sentencias, 91,81 % funciones y 79,03 % ramas |
| E2E                     | Playwright + Edge                      | CI aprobado y verificación final de AWS desde Angular        |
| Contrato REST           | Jest + OpenAPI                         | Todas las rutas documentadas                                 |
| Carga                   | k6                                     | Meseta local de 2 000 VU, p95 de 975 ms sin caché de contenidos y 440 ms con caché |
| API                     | Postman/Newman                         | 70/70 comprobaciones de lectura aprobadas                    |
| Accesibilidad           | axe-core y Playwright                  | 44 combinaciones, 0 violaciones y 0 overflow                 |
| Experiencia             | Lighthouse                             | Rendimiento 96, accesibilidad 100, CLS 0,003                 |
| Confiabilidad           | Jest                                   | circuit breaker, DLQ, health checks, idempotencia y métricas |

Las evidencias están en `calidad/resultados/`. Las capturas E2E y la cobertura se guardan como artefactos de CI.

## 8. Escalabilidad

El frontend aplica carga diferida, presupuestos de bundle y service worker. El backend reduce presión sobre PostgreSQL con caché, cabeceras para CDN, pool acotado y procesamiento asíncrono. La demo reserva tres ejecuciones para Api y dos para Worker. Cada entorno usa una conexión TLS a la base lógica `sia_unsch_demo`. Para dimensionar un entorno productivo hacen falta mediciones independientes de latencia, conexiones, bloqueos, CPU e IOPS. [Comparativa de carga local](../../calidad/resultados/2026-12-03-k6-carga-2000-local-comparativo.md)

## 9. CI/CD y repositorio

GitHub Actions ejecuta lint, tipos, compilación de contratos, backend Lambda y Angular, Jest con cobertura y E2E aislado.
El código, esquema Prisma, migraciones y semillas seguras están en GitHub; credenciales, `.env` y datos reales están
excluidos.

El CI del commit desplegado aprobó Backend, Frontend y E2E. El despliegue se realizó con CDK y el rol de ejecución autorizado. El pipeline automatiza compilación y pruebas. La entrega automática a AWS con OIDC queda pendiente si la evaluación exige CD. [GitHub Actions](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/47874379250)

## 10. Despliegue, dominio, DNS y CDN

CloudFormation confirma las pilas Api, Web y Worker en `UPDATE_COMPLETE`. Angular se sirve desde S3 privado por OAC y usa el nombre HTTPS gestionado por CloudFront. API Gateway HTTP enruta el tráfico a Lambda. El Worker procesa la outbox por SQS Standard con DLQ y fallos parciales. Dos endpoints Interface y un endpoint Gateway de S3 aíslan las llamadas privadas. Las cuatro integraciones externas operan en el alcance académico documentado. [Portal](https://d1rbkzu153dwg3.cloudfront.net/) · [Swagger](https://d1rbkzu153dwg3.cloudfront.net/api/docs/) · [Vista efectiva de AWS](../04-modelo-c4/despliegue-y-secuencias-aws.md)

### Alcance académico y producción

| Aspecto | Demo académica | Producción institucional |
| --- | --- | --- |
| Datos e identidad | Base lógica `sia_unsch_demo`, catálogo sintético e invitaciones de un uso para vistas previas | Entorno y datos segregados, autorización y verificación de identidad institucional |
| Pagos y correo | Culqi sandbox, SES con simulador y código privado de activación | Credenciales productivas, conciliación operativa y SES con remitentes y destinatarios aprobados |
| IA | Tres preguntas públicas con tope de gasto y seguimiento personal por reglas | Política de tratamiento de datos, monitoreo de calidad y límites dimensionados |
| Red y continuidad | RDS existente, endpoints de una zona para la demo y concurrencia limitada | Subredes privadas para RDS, redundancia según los objetivos de recuperación, observabilidad, backups comprobados y pruebas de capacidad |
| Entrega y costo | CI automático, publicación autorizada con CDK y ventana de demostración | CD con OIDC, control de cambios, alertas de presupuesto, rotación y disponibilidad acordada |

## 11. Conclusiones

**SIA-UNSCH está listo para la exposición dentro de la ventana de demostración.** Se conservaron los casos reservados. El calendario de inscripción y el buzón vencen el 12 de diciembre a las 23:56 de Lima. SES y OpenRouter se deshabilitan el 14 de diciembre a las 00:07 de Lima. Para una fecha posterior corresponde verificar el calendario y la vigencia de las integraciones antes de presentar.

El informe distingue la capacidad local medida con k6, las evidencias funcionales AWS, los costos estimados y el importe facturado pendiente de confirmación. El retiro queda para después de la evaluación con autorización del propietario. [Ventanas, costos y retiro](../../calidad/DEMO-ACADEMICA-AWS.md)

## 12. Anexos

- `docs/avance/entrega-sprint-2.md`.
- `docs/arquitectura.md`, `docs/04-modelo-c4/` y `docs/adr/`.
- `specs/001` a `specs/010`.
- `apps/backend/swagger/openapi.json`.
- `calidad/resultados/`.
- `docs/entrega-final/presentacion-y-defensa.md`.
- `docs/entrega-final/matriz-criterios.md`.
