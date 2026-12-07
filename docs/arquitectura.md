# Arquitectura general — SIA-UNSCH

**Versión de cierre:** 7 de diciembre de 2026 · **Modelo:** C4 con vista de despliegue AWS. Las copias en la subcarpeta anidada del modelo C4 conservan el diseño inicial.
**Decisiones que la justifican:** [`docs/adr/`](adr/README.md)

> Esta vista es transversal a todas las funcionalidades de `specs/`. Cada `design.md` debe respetarla; si una funcionalidad necesita desviarse, se registra un ADR nuevo.

---

## 1. Impulsores de la arquitectura

Lo que más condiciona el diseño, tomado de la constitución y las especificaciones:

| Impulsor                                                                                                | Fuente                                 | Consecuencia arquitectónica                                                                |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------ |
| Picos de carga muy concentrados (cierre de inscripción, día de resultados) y casi nada el resto del año | RNF-04, RNF-05                         | Cómputo que escala por demanda y no cuesta cuando está inactivo → **AWS Lambda** (ADR-009) |
| Reglas de negocio densas y cambiantes por convocatoria                                                  | Constitución II.2, `reglas-negocio.md` | **Dominio aislado** y **configuración como datos** (ADR-002, ADR-011)                      |
| Integridad de pagos, inscripciones y resultados                                                         | RNF-09                                 | Base **relacional transaccional** y **idempotencia** (ADR-005, ADR-008)                    |
| Integraciones externas acotadas a la demostración                                                | Constitución II.3                      | **Puertos y adaptadores**, con simulaciones intercambiables (ADR-007)                      |
| Datos personales y documentos sensibles                                                                 | RNF-03, Ley 29733                      | Almacenamiento privado, URLs temporales, RBAC y auditoría (ADR-006, ADR-010)               |
| Equipo pequeño, plazo de un semestre                                                                    | Contexto académico                     | **Un solo backend desplegable**, no microservicios (ADR-001)                               |
| Publicación a fecha y hora exactas (aulas, resultados) y recordatorios                                  | specs 006, 007, 010                    | **Tareas programadas** y procesamiento asíncrono (ADR-012)                                 |

---

## 2. Nivel 1 — Diagrama de contexto

El [diagrama de contexto](04-modelo-c4/Nivel1-DiagramadeContextodelSistema.md) muestra el portal, los nueve roles de personal y las cuatro integraciones de demostración. Los archivos de lectora y recaudación forman parte de los flujos de importación del panel.

---

## 3. Nivel 2 — Diagrama de contenedores

El [diagrama de contenedores](04-modelo-c4/Nivel2-DiagramadeContenedores.md) muestra Angular, Api, Worker, PostgreSQL, documentos y los transportes de las integraciones. La API expone REST sobre HTTPS y separa las respuestas públicas cacheables de las privadas.

| Contenedor            | Tecnología                                    | Responsabilidad                                          | ADR                       |
| --------------------- | --------------------------------------------- | -------------------------------------------------------- | ------------------------- |
| Aplicación web        | Angular, standalone components, signals, SCSS | Interfaz para los tres públicos, carga diferida por área | ADR-003                   |
| API                   | Node.js 22 + Express + TypeScript + Zod       | Casos de uso, reglas, seguridad, contratos REST          | ADR-001, ADR-002, ADR-004 |
| Procesador asíncrono  | Mismo paquete que la API, otro _handler_      | Eventos de la outbox, correos, tareas programadas        | ADR-008, ADR-012          |
| Base de datos         | PostgreSQL 18.3 en RDS + Prisma                        | Datos transaccionales, auditoría, outbox                 | ADR-005                   |
| Almacén de documentos | Amazon S3 (privado)                           | Archivos binarios; la base guarda solo metadatos         | ADR-010                   |

---

## 4. Nivel 3 — Componentes de la API

### 4.1 Capas dentro de cada módulo (Clean Architecture)

```mermaid
flowchart LR
  HTTP["Petición HTTP"] --> PRES
  subgraph MOD["Módulo (p. ej. inscripcion-ordinaria)"]
    PRES["<b>presentation</b><br/>rutas · controladores ·<br/>validación Zod · mapeo DTO"]
    APP["<b>application</b><br/>casos de uso ·<br/>DTO · transacciones"]
    DOM["<b>domain</b><br/>entidades · reglas RN ·<br/>eventos · <i>puertos</i>"]
    INF["<b>infrastructure</b><br/>repositorios Prisma ·<br/>adaptadores externos"]
    IDX["index.ts<br/><i>API pública del módulo</i>"]
  end
  PRES --> APP --> DOM
  INF -.->|"implementa puertos"| DOM
  APP -->|"usa puertos"| DOM
  IDX --> APP
```

**Regla de dependencias:** las flechas solo apuntan hacia `domain`. El dominio no conoce Express, Prisma ni AWS. Otros módulos solo pueden usar lo que exporta `index.ts` (verificado con reglas de ESLint, ADR-002).

### 4.2 Módulos y sus dependencias

```mermaid
flowchart TB
  subgraph G1["Gestión de admisión"]
    M01["M01<br/>Convocatorias"]
    M02["M02<br/>Usuarios"]
    M03["M03<br/>Inscripciones"]
    M04["M04<br/>Pagos"]
  end
  subgraph G2["Evaluación"]
    M05["M05<br/>Expedientes"]
    M06["M06<br/>Exámenes, sedes y aulas"]
    M07["M07<br/>Resultados"]
  end
  subgraph G3["Soporte"]
    M08["M08<br/>Chatbot IA"]
    M09["M09<br/>Notificaciones"]
    M10["M10<br/>Reportes"]
    M11["M11<br/>Seguridad"]
    M12["M12<br/>Configuración"]
  end

  M03 -->|"consulta etapas, tasas, vacantes"| M01
  M03 -->|"consulta postulante"| M02
  M03 -->|"crea expediente"| M05
  M03 -->|"solicita orden"| M04
  M04 -. "evento PagoConfirmado" .-> M03
  M05 -. "evento ExpedienteAutorizado" .-> M03
  M06 -->|"lista de aptos"| M03
  M07 -->|"asignaciones, asistencia"| M06
  M08 -->|"consultas autorizadas"| M03 & M04 & M05 & M06 & M07
  M09 -. "escucha todos los eventos" .-> G1 & G2
  M10 -. "lectura de vistas de reporte" .-> G1 & G2
  M11 ===|"transversal: autenticación,<br/>permisos y auditoría"| G1 & G2 & G3
  M01 -->|"parámetros"| M12
```

- **Flecha continua** = llamada síncrona a la API pública del otro módulo (`index.ts`).
- **Flecha punteada** = **evento de dominio** publicado en la _outbox_ dentro de la misma transacción y entregado después mediante Amazon SQS (ADR-008 y ADR-021). Así, por ejemplo, Pagos no necesita conocer a Inscripción.
- **Reportes (M10)** solo lee **vistas de base de datos** preparadas para reportes; nunca escribe.

### 4.3 Componentes transversales (`apps/backend/src/shared`)

| Componente | Función                                                                                 |
| ---------- | --------------------------------------------------------------------------------------- |
| `http/`    | Formato `{ data, meta }` / `{ error }`, `requestId`, manejo central de errores          |
| `auth/`    | Middleware de autenticación (JWT) y autorización (RBAC + propietario), provisto por M11 |
| `audit/`   | Servicio `audit.record()` usado por cualquier módulo en operaciones críticas            |
| `events/`  | Outbox: `publish()` dentro de la transacción y despachador                              |
| `clock/`   | Reloj inyectable con zona horaria `America/Lima`, para probar etapas y fechas           |
| `db/`      | Cliente Prisma único y helper de transacciones                                          |
| `config/`  | Variables de entorno validadas con Zod al iniciar                                       |

---

## 5. Nivel 3 — Componentes de la aplicación web

```mermaid
flowchart TB
  ROOT["app.routes.ts"] --> PUB & POST & ADM
  subgraph CORE["core/"]
    AUTH["AuthService · tokens"]
    INT["Interceptores: auth, errores, requestId"]
    GUARD["Guards: autenticado, rol"]
  end
  subgraph SHARED["shared/ — sistema de diseño UNSCH"]
    UI["Botones, tarjetas, tablas,<br/>línea de tiempo, asistente por pasos,<br/>cuenta regresiva, carga de archivos"]
  end
  PUB["features/public<br/><i>inicio, cronograma, programas,<br/>tasas, requisitos, buscar aula,<br/>puntaje, verificar ficha</i>"]
  POST["features/postulante<br/><i>panel, inscripción, expediente,<br/>pagos, examen, resultados</i>"]
  ADM["features/admin<br/><i>convocatorias, expedientes, pagos,<br/>aulas, resultados, reportes, usuarios</i>"]
  POST & ADM --> GUARD
  PUB & POST & ADM --> UI
  PUB & POST & ADM --> INT
```

Cada área se carga de forma diferida: el visitante del portal público no descarga el código del panel administrativo (RNF-14).

---

## 6. Vista de despliegue en AWS

El [diagrama efectivo de despliegue](04-modelo-c4/despliegue-y-secuencias-aws.md#despliegue-en-ohio) muestra CloudFront, OAC, HTTP API, las funciones, la VPC, los tres endpoints y el alcance de cada integración. CloudWatch recibe los logs de la demo. AWS CDK en TypeScript define las pilas. La [auditoría operativa](../calidad/DEMO-ACADEMICA-AWS.md) recoge las fechas, los costos y el retiro autorizado.

---

## 7. Flujo crítico de ejemplo: pago confirmado

La [secuencia de inscripción y confirmación](04-modelo-c4/despliegue-y-secuencias-aws.md#secuencia-de-inscripción-y-confirmación) corresponde a Culqi sandbox, la reserva de órdenes, la outbox y los efectos del Worker. Las [secuencias de activación y asistente](04-modelo-c4/despliegue-y-secuencias-aws.md#secuencia-de-activación-y-asistencia-virtual) documentan el buzón cifrado, SES y OpenRouter.

---

## 8. Atributos de calidad y tácticas

| Atributo                   | Escenario (estímulo → respuesta medida)                                          | Tácticas                                                                                                | RNF            |
| -------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------- |
| Rendimiento                | 2 000 consultas de resultados simultáneas → p95 < 3 s                            | Escalado de Lambda, índices, consultas de solo lectura, caché HTTP en CloudFront para contenido público | RNF-04, RNF-05 |
| Disponibilidad             | Falla de una zona de AWS → el servicio continúa                                  | Lambda multi-AZ; RDS con respaldo automático; en `demo`, RDS en una sola AZ (riesgo aceptado, ADR-009)  | RNF-06, RNF-12 |
| Disponibilidad (monitoreo) | Detectar indisponibilidad y consultar el contexto del fallo | Liveness, readiness y logs de CloudWatch. Las alertas de producción se evalúan por separado. | RNF-12 |
| Integridad | Repetir el intento de una orden ya pagada conserva una confirmación | Reserva transaccional, idempotencia y outbox | RNF-09 |
| Seguridad                  | Postulante cambia el ID en la URL → 404                                          | Autorización por propietario en cada caso de uso, IDs no secuenciales (UUID)                            | RNF-03         |
| Seguridad                  | Robo de contraseña de personal → sin acceso                                      | MFA TOTP obligatorio para personal                                                                      | RF-13.06       |
| Auditabilidad              | Cambio de vacantes → quién, cuándo, antes y después                              | `audit_events` solo de inserción; rol de base de datos sin UPDATE ni DELETE en esa tabla                | RNF-10         |
| Mantenibilidad             | Nueva convocatoria 2027-II → sin cambiar código                                  | Configuración como datos y copia de convocatoria                                                        | RNF-07         |
| Mantenibilidad             | Contratar RENIEC real → sin tocar el dominio                                     | Puerto `IdentityProvider` con adaptador nuevo                                                           | RNF-07         |
| Seguridad (privacidad)     | Pregunta al chatbot con DNI → el proveedor no lo recibe                          | Enmascarado antes de enviar; herramientas internas autorizadas                                          | RNF-11         |
| Mantenibilidad (pruebas)   | Simular el 08/11 para probar el recargo                                          | Reloj inyectable (`shared/clock`)                                                                       | —              |

---

## 9. Correspondencia funcionalidades → contenedores y módulos

| Funcionalidad      | Web                       | API (módulos)      | Worker                 | Externos                |
| ------------------ | ------------------------- | ------------------ | ---------------------- | ----------------------- |
| 001 Portal público | public                    | M01, M12           | —                      | —                       |
| 002 Cuentas        | public, postulante        | M02, M11           | correo de verificación | RENIEC (sim.), SES      |
| 003 Ordinario      | postulante                | M03, M04, M05      | ficha, eventos         | —                       |
| 004 Exonerados     | postulante, admin         | M03, M05           | eventos                | —                       |
| 005 Pagos          | postulante, admin         | M04                | outbox                 | Pasarela (sim.)         |
| 006 Examen y aulas | public, admin             | M06                | publicación programada | —                       |
| 007 Resultados     | public, postulante, admin | M07                | publicación programada | archivo de calificación |
| 008 Panel          | admin                     | M01, M10, M11, M12 | —                      | —                       |
| 009 Chatbot        | todas                     | M08                | —                      | OpenRouter              |
| 010 Notificaciones | postulante, admin         | M09                | envíos, recordatorios  | SES                     |
