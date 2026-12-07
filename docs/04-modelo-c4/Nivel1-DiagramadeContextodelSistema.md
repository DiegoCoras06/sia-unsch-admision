# Nivel 1 · Diagrama de Contexto del Sistema

> **Proyecto:** Sistema Integral de Gestión del Proceso de Admisión – UNSCH  
> **Modelo:** C4 · Nivel 1 de 4 · **Versión:** 1.0

---

## 1. Objetivo

Mostrar el **Sistema Integral de Gestión del Proceso de Admisión – UNSCH como una sola caja**, identificando a los usuarios que interactúan con él y los sistemas externos con los que se comunica.

Este diagrama representa la vista general del sistema, sin mostrar su arquitectura interna, componentes tecnológicos ni infraestructura.

| **Aspecto**           | **Descripción**                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| Pregunta que responde | ¿Qué es el sistema de admisión, quiénes lo utilizan y con qué sistemas externos se integra?                     |
| Audiencia             | Personal de admisión, autoridades universitarias, docentes, equipo de desarrollo y responsables de operaciones. |
| Qué **no** muestra    | Tecnologías, servidores, bases de datos, AWS Lambda, módulos internos ni detalles de implementación.            |
| Siguiente nivel       | `Nivel2-Diagrama-de-Contenedores.md`                                                                            |

---

## 2. Diagrama

### Diagrama de contexto del Sistema Integral de Gestión del Proceso de Admisión – UNSCH

```mermaid
flowchart LR
    P["Postulante<br/>Inscripción, pagos y resultados"]
    S["Personal autorizado<br/>Nueve roles con MFA"]
    A["SIA-UNSCH<br/>Sistema académico de admisión"]
    I["ApiPeru.dev<br/>Vista previa con invitación"]
    C["Culqi sandbox<br/>Pagos de prueba"]
    E["Simulador de Amazon SES<br/>Activación y avisos sintéticos"]
    O["OpenRouter<br/>Preguntas públicas admitidas"]
    P -->|Usa el portal HTTPS| A
    S -->|Gestiona y audita el proceso| A
    A --> I
    A --> C
    A --> E
    A --> O
```

La vista corresponde a la demo operativa en AWS del 7 de diciembre de 2026. El detalle de red, los límites y los flujos aparecen en [Despliegue y secuencias](despliegue-y-secuencias-aws.md).

**Descripción:** El Sistema Integral de Gestión del Proceso de Admisión – UNSCH centraliza los procesos de admisión universitaria y permite la interacción de postulantes y personal autorizado con servicios externos de validación de identidad, pagos, inteligencia artificial y notificaciones.

---

## 3. Personas (usuarios)

| **Persona**                   | **Descripción**                                                                    | **Qué hace en el sistema**                                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Postulante**                | Persona que desea ingresar a la Universidad Nacional de San Cristóbal de Huamanga. | Registra sus datos, selecciona modalidad y programa de estudios, adjunta documentos, realiza pagos, consulta su inscripción, ubicación de examen y resultados. |
| **Personal de Admisión**      | Responsable de administrar los procesos de admisión universitaria.                 | Gestiona convocatorias, postulantes, inscripciones y seguimiento de los procesos.                                                                              |
| **Administrador**             | Responsable de la administración y configuración del sistema.                      | Gestiona usuarios, roles, permisos, modalidades, programas, vacantes y parámetros del sistema.                                                                 |
| **Evaluador Documental**      | Personal encargado de revisar los documentos presentados por los postulantes.      | Evalúa expedientes, aprueba documentos y registra observaciones.                                                                                               |
| **Responsable de Tesorería**  | Personal encargado de supervisar los pagos de inscripción.                         | Consulta, verifica y concilia los pagos realizados por los postulantes.                                                                                        |
| **Coordinador de Exámenes**   | Responsable de organizar las evaluaciones de admisión.                             | Programa exámenes, administra sedes y aulas, y asigna ambientes a los postulantes.                                                                             |
| **Responsable de Resultados** | Personal autorizado para gestionar las calificaciones.                             | Registra, valida y publica los resultados oficiales de admisión.                                                                                               |
| **Personal de Soporte**       | Personal encargado de brindar asistencia a los usuarios.                           | Atiende consultas, incidencias y solicitudes derivadas del chatbot inteligente.                                                                                |

---

## 4. Sistemas

| **Sistema**                                                     | **Tipo**                 | **Responsabilidad**                                                                                                                                                         | **Quién lo construye o administra**                                                       |
| --------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Sistema Integral de Gestión del Proceso de Admisión – UNSCH** | Sistema en alcance       | Gestionar convocatorias, postulantes, inscripciones ordinarias y de exonerados, pagos, expedientes, exámenes, resultados, reportes y atención mediante chatbot inteligente. | Equipo de desarrollo del proyecto.                                                        |
| **ApiPeru.dev** | Sistema externo | Vista previa de datos de identidad del titular con invitación y consentimiento. | Proveedor de la API. |
| **Pasarela de Pagos**                                           | Sistema externo          | Procesar pagos de inscripción y proporcionar información sobre su estado.                                                                                                   | Culqi (tarjeta y Yape), en ambiente de pruebas.                                           |
| **OpenRouter API**                                              | Sistema externo          | Proporcionar acceso a modelos de inteligencia artificial para responder consultas del chatbot.                                                                              | OpenRouter.                                                                               |
| **Servicio de correo** | Sistema externo | Validar transporte de activaciones y avisos sintéticos. | Simulador de Amazon SES en us-east-2. |

---

## 5. Relaciones

| **Origen**                | **Destino**               | **Descripción**                                                               | **Protocolo**                                |
| ------------------------- | ------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------- |
| Postulante                | Sistema de Admisión UNSCH | Registra datos, realiza inscripciones, consulta pagos, exámenes y resultados. | —                                            |
| Personal de Admisión      | Sistema de Admisión UNSCH | Administra convocatorias, postulantes e inscripciones.                        | —                                            |
| Administrador             | Sistema de Admisión UNSCH | Gestiona usuarios, roles, permisos y configuración.                           | —                                            |
| Evaluador Documental      | Sistema de Admisión UNSCH | Revisa, aprueba u observa expedientes.                                        | —                                            |
| Responsable de Tesorería  | Sistema de Admisión UNSCH | Verifica y concilia pagos.                                                    | —                                            |
| Coordinador de Exámenes   | Sistema de Admisión UNSCH | Programa evaluaciones y asigna sedes y aulas.                                 | —                                            |
| Responsable de Resultados | Sistema de Admisión UNSCH | Procesa, valida y publica resultados.                                         | —                                            |
| Personal de Soporte       | Sistema de Admisión UNSCH | Atiende consultas e incidencias.                                              | —                                            |
| Sistema de Admisión UNSCH | ApiPeru.dev | Realiza una consulta autorizada de vista previa. | HTTPS / API |
| Sistema de Admisión UNSCH | Pasarela de Pagos         | Solicita operaciones de pago y verifica confirmaciones.                       | HTTPS / REST                                 |
| Sistema de Admisión UNSCH | OpenRouter API            | Envía consultas autorizadas y recibe respuestas de inteligencia artificial.   | HTTPS / REST                                 |
| Sistema de Admisión UNSCH | Servicio de Correo        | Solicita el envío de confirmaciones y notificaciones.                         | HTTPS / API o protocolo seguro del proveedor |

> El nivel 2 detalla la comunicación y los servicios AWS.

---

## 6. Decisiones y supuestos

| **#** | **Decisión o supuesto**                                                                             | **Motivo**                                                                             |
| ----- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1     | El Sistema de Admisión UNSCH centralizará los procesos de admisión ordinaria y de exonerados.       | Facilitar la gestión institucional y evitar procesos aislados.                         |
| 2     | Los postulantes utilizarán una plataforma web para realizar sus inscripciones.                      | Permitir el acceso desde computadoras y dispositivos móviles.                          |
| 3     | La validación de identidad se realizará mediante RENIEC, siempre que exista autorización de acceso. | Mejorar la verificación de los datos personales.                                       |
| 4     | Los pagos se procesarán mediante una pasarela externa.                                              | Evitar que el sistema procese directamente información sensible de tarjetas bancarias. |
| 5     | El chatbot utilizará OpenRouter API.                                                                | Proporcionar orientación automatizada y seguimiento de procesos de admisión.           |
| 6     | Los servicios externos se integrarán mediante interfaces y adaptadores.                             | Reducir el acoplamiento y facilitar el cambio de proveedores.                          |
| 7     | El sistema contará con autenticación y autorización basada en roles.                                | Restringir el acceso a información y operaciones administrativas.                      |
| 8     | Las comunicaciones entre el sistema y los servicios externos utilizarán HTTPS cuando corresponda.   | Proteger la información transmitida.                                                   |
| 9     | Los resultados oficiales solo podrán publicarse después de su validación y autorización.            | Garantizar la integridad y confiabilidad del proceso.                                  |
| 10    | Los sistemas externos no forman parte del desarrollo del proyecto.                                  | Son administrados por terceros y se utilizarán mediante integraciones autorizadas.     |

---

## 7. Pendientes por definir

| **Tema**                      | **Detalle**                                                                                                            | **Resolución (02/11/2026)**                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Acceso a RENIEC**           | Confirmar los requisitos institucionales, credenciales y servicios disponibles para validar el DNI de los postulantes. | ✅ apiperu.dev con token; simulador para desarrollo                                                     |
| **Proveedor de pagos**        | Seleccionar la pasarela de pagos y definir los métodos de pago, confirmaciones y conciliación.                         | ✅ Culqi para tarjeta y Yape (ADR-024), en ambiente de pruebas                                          |
| **Servicio de correo**        | Definir el proveedor encargado de enviar confirmaciones y notificaciones.                                              | ✅ Amazon SES                                                                                           |
| **Modelo de IA**              | Seleccionar el modelo disponible mediante OpenRouter API y establecer sus límites de uso.                              | ✅ Modelo configurable (`OPENROUTER_MODEL`), presupuesto diario y modo básico sin clave (ADR-017)       |
| **Política de privacidad**    | Definir qué información puede enviarse al chatbot y a los servicios externos.                                          | ✅ Datos mínimos con pase firmado; consentimiento en la inscripción y anonimización por retención       |
| **Roles y permisos**          | Validar con el área de admisión las responsabilidades de cada usuario administrativo.                                  | ✅ 9 roles definidos en el panel (ADR-018); pendiente la validación formal con la Dirección de Admisión |
| **Reglas de admisión**        | Confirmar los requisitos, modalidades, vacantes y procedimientos oficiales de cada convocatoria.                       | ✅ Configurables como datos en el panel (catálogo del concurso)                                         |
| **Publicación de resultados** | Definir los responsables y procedimientos de aprobación de resultados oficiales.                                       | ✅ Aprobación de otra persona y publicación a la hora autorizada                                        |
