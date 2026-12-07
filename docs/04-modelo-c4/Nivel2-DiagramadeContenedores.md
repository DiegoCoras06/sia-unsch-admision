# Nivel 2 · Diagrama de Contenedores

> **Proyecto:** Sistema Integral de Gestión del Proceso de Admisión – UNSCH  
> **Modelo:** C4 · Nivel 2 de 4 · **Versión:** 1.0

---

## 1. Objetivo

Descomponer el **Sistema Integral de Gestión del Proceso de Admisión – UNSCH**, presentado en el nivel 1, para identificar los **contenedores** que lo conforman, las tecnologías utilizadas y los mecanismos de comunicación entre ellos.

Este nivel muestra la estructura tecnológica del sistema, incluyendo la aplicación web, el backend, los almacenes de datos y los servicios externos necesarios para gestionar el proceso de admisión universitaria.

| **Aspecto**           | **Descripción**                                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Pregunta que responde | ¿De qué aplicaciones y almacenes de datos se compone el sistema y qué tecnologías utiliza?                                                |
| Audiencia             | Arquitectos de software, desarrolladores, docentes y responsables de operaciones.                                                         |
| Qué es un contenedor  | Una aplicación o almacén de datos que se ejecuta o administra de manera independiente. No necesariamente representa un contenedor Docker. |
| Arquitectura          | Monolito Modular por Capas con Clean Architecture.                                                                                        |
| Nivel anterior        | `Nivel1-Diagrama-de-Contexto-del-Sistema.md`                                                                                              |
| Siguiente nivel       | `Nivel3-Diagrama-de-Componentes.md`                                                                                                       |

---

## 2. Diagrama

### Diagrama de contenedores del Sistema Integral de Gestión del Proceso de Admisión – UNSCH

```mermaid
flowchart LR
    N["Navegador<br/>Postulante o personal"]
    C["CloudFront"]
    G["API Gateway HTTP"]
    ID["Lambda de identidad<br/>Invitación de un uso"]
    subgraph SISTEMA["SIA-UNSCH"]
        F[("Angular<br/>S3 privado con OAC")]
        API["Api en Lambda<br/>Express y Clean Architecture"]
        W["Worker en Lambda<br/>Publica y procesa eventos"]
        DB[("RDS PostgreSQL<br/>Base sia_unsch_demo")]
        B[("S3 de documentos<br/>Prefijo de demo")]
        Q["SQS y DLQ<br/>Colas aisladas de demo"]
        P["Lambda Culqi"]
        E["Lambda SES"]
        I["Lambda OpenRouter"]
    end
    N --> C
    C --> F
    C --> G
    G --> API
    G --> ID
    API --> DB
    W --> DB
    API --> B
    W --> B
    W --> Q
    Q --> W
    API --> P
    API --> I
    W --> E
    ID --> A["ApiPeru.dev"]
    P --> CU["Culqi sandbox"]
    E --> SE["Simulador SES"]
    I --> OP["OpenRouter"]
```

La vista corresponde a la demo operativa en AWS del 7 de diciembre de 2026. El detalle de red, los límites y los flujos aparecen en [Despliegue y secuencias](despliegue-y-secuencias-aws.md).

**Descripción:** El sistema utiliza una aplicación web que se comunica mediante HTTPS con un backend REST implementado como Monolito Modular. El backend se ejecuta en AWS Lambda y utiliza PostgreSQL y Amazon S3 para gestionar la información y los procesos de admisión. Las tareas asíncronas se guardan en una bandeja de eventos dentro de PostgreSQL, se envían a Amazon SQS y las procesa un segundo Lambda (worker).

**Nota:** Amazon CloudFront y API Gateway se muestran como servicios de entrada y distribución. La aplicación web estática se almacenará en Amazon S3 y será entregada al navegador mediante CloudFront. Los servicios de infraestructura se detallan aquí para contextualizar el despliegue; no representan módulos internos del backend.

---

## 3. Contenedores

| **Contenedor**                 | **Tecnología**                                                       | **Responsabilidad**                                                                                                                               | **Datos que maneja**                                                                                   |
| ------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Aplicación Web**             | SPA, tecnología frontend por definir, Amazon S3 y CloudFront         | Proporcionar interfaces para postulantes, personal de admisión y administradores. Se ejecuta en el navegador.                                     | Estado temporal de formularios, sesiones y datos de consulta.                                          |
| **Backend API REST**           | Node.js + TypeScript + Express, AWS Lambda                           | Exponer los endpoints REST, ejecutar las reglas de negocio, gestionar los 12 módulos funcionales e integrar servicios externos.                   | Procesa datos de postulantes, inscripciones, pagos, expedientes, exámenes y resultados.                |
| **Base de Datos**              | Amazon RDS PostgreSQL                                                | Almacenar de forma persistente la información del proceso de admisión.                                                                            | Usuarios, convocatorias, postulantes, inscripciones, pagos, expedientes, aulas, exámenes y resultados. |
| **Almacenamiento de Archivos** | Amazon S3                                                            | Guardar documentos digitales, expedientes y archivos generados por el sistema.                                                                    | Documentos de inscripción, comprobantes autorizados, fichas y archivos PDF.                            |
| **Cola de Mensajes**           | Amazon SQS                                                           | Transportar los ID de los eventos hasta el worker, con reintentos y cola de errores.                                                              | Solo identificadores: sin datos personales.                                                            |
| **Worker de tareas** | Lambda, Amazon SQS y reglas de EventBridge | Despacha eventos de outbox, recibe mensajes SQS y ejecuta efectos secundarios autorizados. | Eventos y correos de la demostración. |

### Servicios de infraestructura complementarios

| **Servicio**              | **Tecnología**                                           | **Responsabilidad**                                                                        |
| ------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Distribución Web**      | Amazon CloudFront                                        | Distribuir el frontend mediante HTTPS.                                                     |
| **Entrada de API**        | Amazon API Gateway                                       | Recibir solicitudes REST y dirigirlas al backend AWS Lambda.                               |
| **Gestión de conexiones** | Prisma, una conexión por entorno Lambda | Acota la presión entre Api, Worker y PostgreSQL. |
| **Gestión de secretos** | Configuración cifrada de Lambda y Secrets Manager | Secrets Manager conserva secretos dedicados de ApiPeruDev, Culqi y OpenRouter. |
| **Monitoreo** | CloudWatch y endpoints de salud | Registra la ejecución de la demo y verifica disponibilidad. |
| **DNS** | Nombre predeterminado de CloudFront | Publica la demo en HTTPS con un nombre gestionado. |
| **Certificados** | TLS administrado por CloudFront | Protege el tráfico HTTPS del portal. |

---

## 4. Relaciones

| **Origen**           | **Destino**             | **Descripción**                                                    | **Protocolo**          |
| -------------------- | ----------------------- | ------------------------------------------------------------------ | ---------------------- |
| Postulante           | Aplicación Web          | Realiza inscripciones, consulta pagos, exámenes y resultados.      | HTTPS                  |
| Personal de Admisión | Aplicación Web          | Gestiona convocatorias, inscripciones y procesos administrativos.  | HTTPS                  |
| Administrador        | Aplicación Web          | Administra usuarios, roles y configuración.                        | HTTPS                  |
| Personal Autorizado  | Aplicación Web          | Realiza evaluaciones, conciliaciones y gestión de resultados.      | HTTPS                  |
| Aplicación Web       | API Gateway             | Envía solicitudes a los servicios del backend.                     | HTTPS / JSON           |
| API Gateway          | Backend API REST        | Invoca la aplicación desplegada en AWS Lambda.                     | Integración AWS Lambda |
| Backend API REST     | PostgreSQL              | Consulta y registra información institucional.                     | PostgreSQL / TLS       |
| Backend API REST     | Amazon S3               | Guarda y recupera documentos autorizados.                          | AWS SDK / HTTPS        |
| Backend API REST     | Bandeja de eventos      | Guarda eventos en la misma transacción que el cambio de estado.    | SQL / TLS              |
| Worker de tareas | Amazon SQS | Publica los identificadores pendientes de la outbox desde el Worker. | AWS SDK / HTTPS |
| Amazon SQS           | Worker de tareas        | Entrega los mensajes; los que fallan se reintentan.                | Integración AWS Lambda |
| Worker de tareas     | PostgreSQL y Amazon SES | Despacha eventos y envía correos pendientes.                       | SQL / TLS y AWS SDK    |
| Lambda de vista previa | ApiPeru.dev | Consulta el DNI autorizado una vez por invitación. | HTTPS / API |
| Backend API REST     | Pasarela de Pagos       | Solicita operaciones de pago y procesa confirmaciones verificadas. | HTTPS / REST           |
| Backend API REST     | OpenRouter API          | Envía consultas del chatbot y recibe respuestas.                   | HTTPS / REST           |
| Backend API REST     | Servicio de Correo      | Solicita el envío de confirmaciones y avisos.                      | API segura             |

---

## 5. Decisiones arquitectónicas reflejadas

| **Decisión**                                     | **Alternativa descartada**                                 | **Motivo**                                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Un único backend basado en Monolito Modular**  | Microservicios independientes                              | Reduce la complejidad de desarrollo, integración y mantenimiento para el equipo del proyecto.                                      |
| **Clean Architecture dentro de los módulos**     | Código organizado únicamente por controladores y servicios | Permite separar reglas de negocio, casos de uso e infraestructura.                                                                 |
| **Frontend separado del backend**                | Aplicación monolítica con páginas generadas en el servidor | Facilita el desarrollo y despliegue independiente de la interfaz web.                                                              |
| **AWS Lambda para ejecutar el backend**          | Servidor dedicado administrado permanentemente             | Permite un despliegue administrado y escalamiento según la demanda.                                                                |
| **API Gateway como entrada REST**                | Exponer directamente el backend                            | Centraliza el acceso a los endpoints y permite aplicar controles de seguridad.                                                     |
| **PostgreSQL como base de datos principal**      | Base de datos NoSQL como almacenamiento principal          | Los procesos de inscripción, pagos y resultados requieren relaciones e integridad transaccional.                                   |
| **Caché selectiva** | Caché distribuida externa | TTL, SWR, single-flight y CDN para lecturas públicas verificadas. |
| **Amazon S3 para documentos**                    | Guardar archivos directamente en PostgreSQL                | Facilita el almacenamiento y la gestión de archivos digitales.                                                                     |
| **Outbox con Amazon SQS para tareas asíncronas** | Publicar directamente en SQS                               | El evento se guarda en la misma transacción que el cambio, así no se pierde si SQS falla; SQS aporta reintentos y cola de errores. |
| **Integraciones externas desde el backend**      | Invocar servicios externos directamente desde el navegador | Evita exponer credenciales y centraliza la validación de respuestas.                                                               |

---

## 6. Seguridad entre contenedores

| **Comunicación**                    | **Medida de seguridad**                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Navegador → Aplicación Web          | Tráfico cifrado mediante HTTPS y certificados TLS.                                                      |
| Aplicación Web → API Gateway        | HTTPS, autenticación y autorización para operaciones protegidas.                                        |
| API Gateway → Backend AWS Lambda    | Permisos de invocación controlados mediante políticas de AWS.                                           |
| Backend → PostgreSQL                | Conexiones cifradas mediante TLS, credenciales protegidas y acceso restringido desde la red autorizada. |
| Backend → Amazon S3                 | Permisos mínimos mediante IAM, cifrado de objetos y acceso privado a documentos.                        |
| Worker → Amazon SQS | Endpoint privado, permisos acotados, cifrado y mensajes con el identificador del evento. |
| Worker → PostgreSQL                 | Mismas credenciales protegidas y red privada que el backend.                                            |
| Lambda de vista previa → ApiPeru.dev | Invitación de un uso, consentimiento, HTTPS y secreto de backend. |
| Backend → Pasarela de Pagos         | HTTPS, verificación de confirmaciones e idempotencia de operaciones.                                    |
| Backend → OpenRouter API            | HTTPS, protección de claves API y minimización de datos personales enviados.                            |
| Backend → Servicios de Notificación | Credenciales protegidas y uso de canales seguros.                                                       |

### Controles adicionales

- **Autenticación:** identificación segura de usuarios.
- **Autorización:** control de acceso basado en roles (RBAC).
- **Protección de credenciales.** Archivos locales ignorados, configuración cifrada de Lambda y secretos dedicados en AWS Secrets Manager.
- **Auditoría:** registro de operaciones administrativas y acciones críticas.
- **Monitoreo.** CloudWatch y endpoints de salud de la demo.
- **Respaldo:** copias de seguridad y recuperación de PostgreSQL.
- **Privacidad:** protección de los datos personales de los postulantes.
- **Validación:** comprobación de entradas antes de procesar operaciones.
- **Integridad:** restricciones y transacciones para evitar registros inconsistentes.

---

## 7. Estado de implementación (02/11/2026)

| Contenedor                             | Estado                                                                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Aplicación Web (Angular)               | ✅ Implementada; publicación S3 + CloudFront preparada en CDK y pendiente de despliegue en Sprint 3                                      |
| Backend API REST                       | ✅ Implementado (`server.ts` en local, `lambda-api.ts` para Lambda)                                                                      |
| Worker de tareas                       | ✅ Código listo (`lambda-worker.ts`); en local las tareas corren en el mismo proceso                                                     |
| Cola de Mensajes (Amazon SQS)          | ✅ Código, pruebas e IaC listos (ADR-021); las colas ya existen y se importan. ⏳ Despliegue del worker en Sprint 3 |
| Base de datos                          | ✅ Amazon RDS PostgreSQL en uso                                                                                                          |
| Almacenamiento de archivos             | ✅ Amazon S3 en uso                                                                                                                      |
| API Gateway, CloudFront, Route 53, ACM | 🟡 CloudFront, S3 y OAC preparados en IaC; API Gateway, certificado, DNS y despliegue quedan para Sprint 3                               |

Esta versión reemplaza Redis de la propuesta inicial; el motivo está en `01-analisis-del-sistema/07-decisiones-arquitectonicas.md`.
