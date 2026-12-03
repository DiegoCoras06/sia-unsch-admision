<p align="center">
  <img src="apps/frontend/public/img/escudo-unsch-oficial-120.png" width="72" alt="Escudo de la UNSCH">
</p>

<h1 align="center">SIA-UNSCH</h1>
<p align="center"><strong>Sistema Integral de Admisión</strong><br>Universidad Nacional de San Cristóbal de Huamanga · Concurso 2027-I</p>

<p align="center">
  <a href="#inicio-rápido">Inicio rápido</a> ·
  <a href="#arquitectura">Arquitectura</a> ·
  <a href="#pruebas-y-evidencias">Pruebas y evidencias</a> ·
  <a href="docs/avance/entrega-sprint-2.md">Entrega del Sprint 2</a>
</p>

> Proyecto académico del curso de Arquitectura de Software. El portal es una implementación de demostración independiente del portal oficial de la UNSCH.

El sistema reúne el proceso de admisión en un portal para postulantes y un panel para el personal. Cubre desde la consulta de vacantes y la inscripción hasta la asignación de aulas, la publicación de resultados y la emisión de constancias.

## Funcionalidades

| Postulantes                                                                                                                  | Personal de admisión                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Consultar programas, tasas, requisitos y cronograma.                                                                         | Gestionar convocatorias, vacantes y contenidos del portal.                              |
| Inscribirse en Ordinario o Exonerados, presentar expedientes y consultar el trámite con DNI y código. La cuenta es opcional. | Revisar expedientes, administrar pagos y conciliar operaciones.                         |
| Pagar en línea, descargar documentos con QR, buscar aula y consultar resultados.                                             | Programar exámenes, distribuir postulantes, registrar asistencia y publicar resultados. |
| Recibir notificaciones y consultar al asistente de admisión.                                                                 | Gestionar usuarios, roles, reportes y auditoría.                                        |

## Inicio rápido

Usa **Node.js 22 o superior**. El proyecto fija **npm 11.19.0** en [package.json](package.json). Ejecuta estos comandos desde la raíz del repositorio. Si ya tienes un archivo `.env`, conserva tu configuración y omite la copia.

```powershell
npm ci
Copy-Item apps/backend/.env.example apps/backend/.env
npm run db:setup
npm run dev
```

En Bash, usa `cp apps/backend/.env.example apps/backend/.env`. En PowerShell, puedes usar `npm.cmd` si la política de ejecución bloquea `npm.ps1`.

`db:setup` aplica las migraciones y carga los datos iniciales del Concurso 2027-I en PostgreSQL 16 embebido, sin Docker. Con la configuración de ejemplo, el formulario ofrece DNI sintéticos, los pagos se simulan y los correos se guardan en `apps/backend/.dev-mail/`.

Si el cronograma ya cerró, puedes probar la inscripción Ordinaria con `APP_FIXED_NOW=2026-10-25T10:00:00-05:00` en el `.env` local. Reinicia la API para aplicar el cambio.

| Servicio                        | URL local                                                         |
| ------------------------------- | ----------------------------------------------------------------- |
| Portal público                  | [127.0.0.1:4200](http://127.0.0.1:4200)                           |
| Panel administrativo            | [/admin](http://127.0.0.1:4200/admin)                             |
| Swagger UI                      | [/api/docs](http://127.0.0.1:3000/api/docs)                       |
| Contrato OpenAPI 3.1            | [/api/openapi.json](http://127.0.0.1:3000/api/openapi.json)       |
| Estado de preparación de la API | [/api/v1/health/ready](http://127.0.0.1:3000/api/v1/health/ready) |

Al inicializar una base nueva, la semilla guarda el acceso temporal del primer administrador en `apps/backend/.admin-inicial.txt`. El primer inicio de sesión solicita cambiar la contraseña y configurar la autenticación de dos factores (TOTP).

### Conectarse a Amazon RDS

Crea `apps/backend/.env.rds` a partir de su [plantilla](apps/backend/.env.rds.example), configura `DATABASE_URL` y permite que tu equipo alcance la instancia RDS. La conexión verifica TLS con los certificados del repositorio. Guarda las credenciales en tu entorno local.

```bash
npm run rds:check
npm run dev:rds
```

Si el esquema aún no existe, ejecuta `npm run rds:setup` antes de iniciar. Este comando aplica migraciones y carga la semilla 2027-I. Para una base ya inicializada, usa `npm run rds:migrate` cuando haya migraciones pendientes.

### Integraciones opcionales

| Integración | Configuración y referencia                                                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Culqi       | `PAYMENTS_PROVIDER=culqi` con las llaves de sandbox en el servidor. Admite tarjeta y Yape. [Guía y evidencia de prueba](calidad/resultados/2026-11-25-culqi-yape.md). |
| Amazon SES  | `EMAIL_PROVIDER=ses` con un remitente verificado. [Guía de SES](docs/aws-ses.md).                                                                                     |
| Amazon SQS  | `SQS_QUEUE_URL` y credenciales del perfil AWS local para publicar eventos en la cola existente. [Guía de SQS](docs/aws-sqs.md).                                       |
| OpenRouter  | `OPENROUTER_API_KEY` habilita el proveedor de IA. El asistente funciona en modo básico sin la clave. [Diseño del asistente](specs/009-chatbot-ia/design.md).          |

## Arquitectura

Angular consume una API REST en Node.js, Express y TypeScript. El backend es un **monolito modular** que aplica **Clean Architecture** con capas de dominio, aplicación, infraestructura y presentación. PostgreSQL conserva las operaciones de inscripción y pago, mientras que **Transactional Outbox** registra sus eventos para procesar los efectos secundarios, como correos y notificaciones.

```mermaid
flowchart LR
  Web["Portal y panel · Angular"] --> API["API REST · Express"]
  API --> DB["PostgreSQL · Prisma + Outbox"]
  DB --> Relay["Publicador de eventos"]
  Relay --> SQS["Amazon SQS"]
  SQS --> Worker["Lambda Worker"]
```

Con SQS sin configurar, la aplicación procesa la outbox localmente. La estrategia de rendimiento combina caché en memoria para lecturas públicas y _single-flight_ para agrupar consultas idénticas que coinciden en el tiempo. El proyecto incorpora comprobaciones de salud, métricas, circuit breakers e idempotencia para operaciones críticas.

| Ruta                                         | Contenido                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`apps/frontend/`](apps/frontend/)           | Portal público y panel administrativo en Angular.                                   |
| [`apps/backend/`](apps/backend/)             | API, módulos de negocio, Worker, migraciones y pruebas Jest.                        |
| [`packages/contracts/`](packages/contracts/) | DTO y esquemas compartidos.                                                         |
| [`specs/`](specs/)                           | Diez especificaciones SDD con requisitos, criterios de aceptación, diseño y tareas. |
| [`calidad/`](calidad/README.md)              | Guías, pruebas de carga, colección Postman y resultados publicados.                 |
| [`infra/`](infra/README.md)                  | Infraestructura como código y pruebas de plantillas con AWS CDK.                    |

Consulta el [modelo C4](docs/arquitectura.md), las [decisiones de arquitectura](docs/adr/README.md) y el [análisis de PostgreSQL y caché](docs/03-diseño-de-software/base-de-datos-y-cache.md).

Si cambias una ruta REST, regenera el contrato con `npm run openapi -w @sia/backend`. Las pruebas comprueban que el contrato cubra las rutas y que el código respete los límites de cada módulo. [Contrato versionado](apps/backend/swagger/openapi.json) · [Pruebas de arquitectura](apps/backend/tests/unit/arquitectura/).

## Pruebas y evidencias

```bash
npm test                             # Jest: pruebas unitarias e integración
npm run test:coverage -w @sia/backend # Reporte en apps/backend/coverage/index.html
npm run test:e2e                      # Angular + API + PostgreSQL aislado
npm run build                         # Contratos, backend, Angular y tipos de CDK
```

GitHub Actions ejecuta las validaciones en `push` y `pull_request` a `main`. El flujo guarda cobertura y evidencias E2E como artefactos. [Configuración del CI](.github/workflows/ci.yml).

| Validación                                                                    | Resultado documentado                                                                                                                                         |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Jest y cobertura](calidad/resultados/2026-11-27-cobertura-jest.md)           | **342 pruebas aprobadas en 46 suites**. 92,24 % de líneas, 91,49 % de funciones y 79,10 % de ramas.                                                           |
| [E2E de inscripción](calidad/resultados/2026-11-26-e2e.md)                    | Registro desde Angular, consulta con DNI y código y rechazo de una inscripción duplicada.                                                                     |
| [Postman con Newman](calidad/resultados/2026-11-20-postman-solo-lectura.txt)  | 70 comprobaciones aprobadas en 22 peticiones de solo lectura.                                                                                                 |
| [k6 con caché de contenidos](calidad/resultados/2026-11-20-k6-carga-2000.txt) | **2 000 usuarios virtuales** en el último escalón, p95 de **589 ms** y **0 % de errores**.                                                                    |
| [k6 sin caché de contenidos](calidad/resultados/2026-11-26-k6-sin-cache.md)   | **2 000 usuarios virtuales** en el último escalón, p95 de **1 682 ms** y **0 % de errores**. TTL de catálogo y contenido en cero, con _single-flight_ activo. |
| [Confiabilidad local](calidad/resultados/2026-11-25-confiabilidad-local.md)   | Pruebas de circuit breaker, reintentos de la outbox, idempotencia y health checks.                                                                            |

Las pruebas de k6 se ejecutaron sobre rutas públicas de lectura, con la API en el equipo de pruebas y PostgreSQL en Amazon RDS.

## Entrega académica

- **Sprint 2.** La entrega incluye la primera versión funcional, el contrato REST, las pruebas automatizadas y la evidencia de calidad. SQS cuenta con una prueba controlada de publicación en la cola existente. [Matriz de entrega](docs/avance/entrega-sprint-2.md) · [Evidencia de SQS](calidad/integracion-sqs.md).
- **Sprint 3.** Quedan pendientes el despliegue del portal y la API, la configuración de dominio y HTTPS, la validación de Lambda con SQS y su DLQ en AWS y la prueba de restauración de RDS. CDK ya prepara CloudFront, S3 privado con OAC y el Worker. [Guía de CloudFront](docs/aws-cloudfront.md) · [Infraestructura](infra/README.md).

[Informe final](docs/entrega-final/informe-final.md) · [Matriz de criterios](docs/entrega-final/matriz-criterios.md) · [Trazabilidad de requisitos](docs/trazabilidad-requisitos.md) · [Presentación](docs/Expo.pdf)
