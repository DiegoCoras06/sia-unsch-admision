# Matriz de los 16 criterios de evaluación

| N.º | Criterio                          | Estado verificable | Evidencia                               | Acción restante                          |
| --: | --------------------------------- | :----------------: | --------------------------------------- | ---------------------------------------- |
|   1 | Problema y requerimientos         |         ✅         | análisis, trazabilidad y reglas         | Ninguna                                  |
|   2 | Análisis y diseño                 |         ✅         | diseño interno, datos y diagramas       | Ninguna                                  |
|   3 | Arquitectura de bajo y alto nivel |         ✅         | C4, 24 ADR y pruebas de límites         | Ninguna                                  |
|   4 | Desarrollo SDD                    |         ✅         | Diez SDD y [trazabilidad](matriz-trazabilidad.md) | Presentar los criterios de los recorridos |
|   5 | Unitarias e integración           |         ✅         | 362/362 y 92,23 % de líneas             | Conservar la investigación de concurrencia |
|   6 | E2E                               |         ✅         | CI, Angular en AWS y nueve roles con MFA | Usar casos reservados en la exposición |
|   7 | Interfaz y UX                     |         ✅         | responsive, axe, Lighthouse y rediseños | SUS con usuarios reales, recomendable    |
|   8 | Escalabilidad frontend/backend    |      ✅ local      | Carga diferida, caché y k6 hasta 2 000 VU | Capacidad productiva por medir |
|   9 | Escalabilidad de base de datos    |      ✅ local      | Concurrencia Jest, pool acotado y PostgreSQL | En RDS se validaron aislamiento y TLS |
|  10 | Dominio, DNS y CDN                |         ✅         | [HTTPS de CloudFront](https://d1rbkzu153dwg3.cloudfront.net/), S3 privado y OAC | El dominio gestionado cubre la demo |
|  11 | Caché                             |         ✅         | TTL, SWR, single-flight, invalidación y CDN selectiva | Mantener exclusión de datos privados |
|  12 | CI/CD                             |         🟡         | CI aprobado y despliegue autorizado con CDK | Despliegue automático con OIDC por implementar |
|  13 | Carga k6                          |      ✅ local      | 2 000 VU, p95 de meseta 975 ms sin caché y 440 ms con caché | Ensayo AWS sujeto a presupuesto y autorización |
|  14 | Código y base en GitHub           |         ✅         | Prisma, migraciones y semillas          | Nunca subir dump real ni credenciales    |
|  15 | Informe final                     |         ✅         | [Informe y evidencias](informe-final.md) | Completar datos de portada |
|  16 | Presentación y dominio            |    ✅ preparado    | guion, demo y defensa                   | Ensayar y exponer                        |

## Estado global

El portal HTTPS está desplegado y es demostrable dentro de la ventana académica. La capacidad de 2 000 VU corresponde al escenario local documentado. Si la rúbrica exige entrega continua automática, el criterio de CI/CD permanece parcial. El informe registra el alcance de las pruebas AWS y las limitaciones para producción. [Evidencias AWS](../../calidad/resultados/aws-demo-2026-12/README.md)
