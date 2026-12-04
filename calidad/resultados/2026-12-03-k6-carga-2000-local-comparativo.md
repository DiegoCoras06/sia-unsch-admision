# Carga progresiva hasta 2 000 usuarios con PostgreSQL local

**Fecha** · 3 de diciembre de 2026, hora de Lima.

**Resultado** · Ambas pasadas completaron los siete escalones y aprobaron los umbrales de k6.

## Entorno y alcance

- k6 2.4.0, Node.js 24.20.0 y PostgreSQL 16.14 embebido en el mismo equipo Windows.
- API de prueba en `127.0.0.1:3101` y base `sia` en `127.0.0.1:5433`, con un pool de cinco conexiones y logs en nivel `warn`.
- Se inició una instancia nueva de la API por variante, sin los temporizadores del worker. Antes de cada pasada se comprobó la conexión a PostgreSQL y un HTTP 200 en las cuatro rutas.
- Las peticiones fueron de solo lectura: `/calls/current`, `/calls/2027-I/options`, `/calls/2027-I/submodalities` y `/announcements`. La medición se hizo directamente contra la API local.
- Se usó el mismo [escenario de k6](../k6/carga-2000.js) para ambas variantes: 30 segundos de subida y 60 segundos de meseta por escalón, con una bajada final a cero.

| Orden | Variante                | TTL catálogo | TTL contenidos | Peticiones | p95 global | Código de salida |
| ----: | ----------------------- | -----------: | -------------: | ---------: | ---------: | ---------------: |
|     1 | Sin caché de contenidos |         0 ms |           0 ms |  1 276 112 |     922 ms |                0 |
|     2 | Con caché de contenidos |   300 000 ms |      60 000 ms |  1 757 180 |     341 ms |                0 |

_Single-flight_ estuvo activo en ambas variantes. Con los TTL en cero, las solicitudes idénticas simultáneas pueden compartir una consulta en curso. Cuando esa consulta termina, la API descarta el resultado y la siguiente lectura vuelve a PostgreSQL.

## Resultados por escalón

El p95 indica el tiempo dentro del cual respondió el 95 % de las peticiones. El escenario exige **p95 menor de 3 000 ms** y **menos de 1 % de errores** por meseta y en el total.

| Usuarios virtuales | p95 sin caché | Errores sin caché | p95 con caché | Errores con caché | Meta en ambas |
| -----------------: | ------------: | ----------------: | ------------: | ----------------: | :-----------: |
|                 50 |         33 ms |            0,00 % |          5 ms |            0,00 % |    Cumple     |
|                100 |         34 ms |            0,00 % |         10 ms |            0,00 % |    Cumple     |
|                250 |         81 ms |            0,00 % |         12 ms |            0,00 % |    Cumple     |
|                500 |        235 ms |            0,00 % |         17 ms |            0,00 % |    Cumple     |
|              1 000 |        488 ms |            0,00 % |         42 ms |            0,00 % |    Cumple     |
|              1 500 |        772 ms |            0,00 % |         76 ms |            0,00 % |    Cumple     |
|              2 000 |        975 ms |            0,00 % |        440 ms |            0,00 % |    Cumple     |

A 2 000 usuarios, la caché redujo el p95 en **535 ms (54,9 %)**. Durante la subida a ese escalón en la segunda pasada, k6 registró rechazos transitorios de conexión. El porcentaje global se mostró como **0,00 %** al redondear a dos decimales y quedó por debajo del umbral. Una comprobación posterior devolvió HTTP 200 con la base disponible.

## Archivos de evidencia

- [Salida k6 sin caché de contenidos](2026-12-03-k6-carga-2000-local-sin-cache-contenidos.txt).
- [Salida k6 con caché de contenidos](2026-12-03-k6-carga-2000-local-con-cache-contenidos.txt).

Estos resultados corresponden a cuatro endpoints de lectura con la API, k6 y PostgreSQL en el mismo equipo. El escenario con RDS se documenta por separado en las [evidencias del 26 de noviembre](2026-11-26-k6-sin-cache.md).
