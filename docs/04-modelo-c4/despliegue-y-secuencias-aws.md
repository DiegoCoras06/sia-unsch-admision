# Despliegue y secuencias de la demostración AWS

## Despliegue en Ohio

```mermaid
flowchart LR
    USUARIO["Postulante o personal<br/>Navegador"]
    CDN["CloudFront<br/>HTTPS y caché de lecturas públicas"]
    SPA[("S3 privado<br/>Angular con OAC")]
    HTTP["API Gateway HTTP"]
    PAPELES[("S3 privado existente<br/>Prefijo sia-unsch-demo/")]
    COLA["SQS de demostración"]
    DLQ["DLQ de demostración"]
    REGLAS["Reglas de EventBridge<br/>Procesamiento del Worker"]
    SECRETOS["Secrets Manager<br/>Secretos dedicados"]
    subgraph RED["VPC de la demostración"]
        API["Lambda Api<br/>Express · monolito modular"]
        WORKER["Lambda Worker<br/>Outbox y efectos secundarios"]
        RDS[("RDS PostgreSQL existente<br/>sia_unsch_demo")]
        S3EP["Endpoint Gateway de S3"]
        SQSEP["Endpoint Interface de SQS"]
        LEP["Endpoint Interface de Lambda<br/>Compartido en una zona"]
    end
    subgraph EXTERNAS["Lambda fuera de la VPC de la aplicación"]
        ID["Vista previa de identidad"]
        PAGO["Transporte Culqi"]
        MAIL["Transporte SES"]
        IA["Transporte OpenRouter"]
    end
    USUARIO --> CDN
    CDN -->|OAC| SPA
    CDN -->|"/api/*"| HTTP
    HTTP --> API
    HTTP -->|Invitación y consentimiento| ID
    API -->|TLS y rol limitado| RDS
    WORKER -->|TLS y rol limitado| RDS
    API --> S3EP
    WORKER --> S3EP
    S3EP --> PAPELES
    USUARIO -->|URL prefirmada| PAPELES
    REGLAS --> WORKER
    WORKER --> SQSEP
    SQSEP --> COLA
    COLA -->|Origen de eventos Lambda| WORKER
    COLA -->|Tras cinco recepciones| DLQ
    API --> LEP
    WORKER --> LEP
    LEP --> PAGO
    LEP --> MAIL
    LEP --> IA
    ID --> SECRETOS
    PAGO --> SECRETOS
    IA --> SECRETOS
    ID --> APIPERU["ApiPeru.dev"]
    PAGO --> CULQI["Culqi sandbox"]
    MAIL --> SES["Amazon SES sandbox<br/>Simulador oficial"]
    IA --> OR["OpenRouter<br/>Tres preguntas públicas"]
```

El CDK mantiene las pilas Api, Web y Worker. El navegador usa un solo origen HTTPS. La aplicación principal y el Worker operan sobre una base lógica aislada en el RDS existente. Se conserva una conexión física de Prisma por entorno. Culqi y OpenRouter leen secretos propios. SES usa el rol de su Lambda y un remitente verificado. El prefijo de la demo restringe el acceso a documentos mediante IAM, y la consulta de identidad real exige consentimiento e invitación de un uso. [Auditoría de despliegue](../../calidad/AUDITORIA-DESPLIEGUE-AWS.md) · [Estado y fechas de la demo](../../calidad/DEMO-ACADEMICA-AWS.md)

## Secuencia de inscripción y confirmación

```mermaid
sequenceDiagram
    actor Postulante
    participant UI as Angular
    participant API as Api en Lambda
    participant DB as PostgreSQL
    participant Culqi as Culqi sandbox por Lambda
    participant W as Worker
    participant Q as SQS
    Postulante->>UI: Guarda su inscripción
    UI->>API: Envía la solicitud
    API->>DB: Valida y crea inscripción y orden
    DB-->>API: Confirma la transacción
    API-->>UI: Código y orden pendiente
    Postulante->>UI: Autoriza con tarjeta de prueba
    UI->>API: Entrega el token de pago de Culqi
    API->>DB: Reserva el intento para la orden
    API->>Culqi: Solicita el cargo de prueba
    Culqi-->>API: Resultado, moneda y monto
    API->>DB: Registra el resultado y escribe la outbox
    W->>DB: Selecciona eventos pendientes
    W->>Q: Publica el identificador del evento
    Q-->>W: Entrega el identificador
    W->>DB: Reclama y aplica el efecto idempotente
    Postulante->>UI: Consulta inscripción y ficha
    UI->>API: Consulta el estado con DNI y código
    API-->>UI: Inscripción apta y ficha PDF
```

La reserva de pago protege una misma orden frente a concurrencia. Un resultado indeterminado queda pendiente de conciliación. SQS Standard puede repetir entregas, y el Worker reconoce los eventos ya procesados. Los lotes de SQS informan fallos parciales. [Culqi sandbox](../../infra/demo/CULQI-SANDBOX.md) · [Outbox, reintentos y DLQ](../../calidad/integracion-sqs.md)

## Secuencia de activación y asistencia virtual

```mermaid
sequenceDiagram
    actor Usuario
    participant UI as Angular
    participant API as Monolito
    participant DB as PostgreSQL
    participant W as Worker y SQS
    participant S3 as Buzón S3 privado
    participant SES as Simulador SES
    participant IA as OpenRouter por Lambda
    Usuario->>UI: Solicita alta de cuenta sintética
    UI->>API: Envía el registro
    API->>DB: Crea cuenta pendiente y evento de verificación
    DB-->>W: Evento pendiente en la outbox
    W->>S3: Guarda código cifrado para el operador
    opt Identidad de prueba habilitada para SES
        W->>SES: Envía un mensaje sintético de categoría activación
    end
    Usuario->>UI: Ingresa el código
    UI->>API: Confirma el correo
    API->>DB: Activa la cuenta
    Usuario->>UI: Selecciona una pregunta pública admitida
    UI->>API: Consulta al asistente existente
    API->>DB: Obtiene hechos oficiales y reserva cuota
    alt Ventana, cuota y proveedor disponibles
        API->>IA: Envía solo los hechos públicos permitidos
        IA-->>API: Respuesta y consumo
        API-->>UI: Respuesta con fuente
    else Consulta personal, límite o fallo
        API-->>UI: Respuesta por reglas
    end
```

La prueba de SES verifica la entrega al simulador. El código de activación se recupera por el buzón privado. OpenRouter usa 20 llamadas globales por día UTC y una llave dedicada con tope acumulado de US$0,50. [Evidencia de SES](../../infra/demo/SES-SANDBOX.md) · [Evidencia de OpenRouter](../../infra/demo/OPENROUTER.md)
