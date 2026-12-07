# Preparación de Culqi sandbox en AWS

## Componentes y alcance

El módulo de pagos incorpora `CulqiGateway`, el puerto `PaymentGateway`, el flujo de Checkout en Angular y la reserva de cada intento antes de crear el cargo. Antes de esta fase, la demo AWS usaba la pasarela simulada. La Lambda principal permanece en subredes privadas para acceder a PostgreSQL. El despliegue incorporó el endpoint privado de Lambda que también aprovechan SES y OpenRouter.

El despliegue conserva el formulario y las rutas de pago. Una Lambda de pagos fuera de la VPC reutiliza el adaptador Culqi y lee un secreto exclusivo de integración. La Lambda principal invoca esa función por un endpoint de interfaz del servicio Lambda en una zona de disponibilidad. La función externa carece de acceso a PostgreSQL y de una ruta pública. La autorización del postulante, la validación de montos, la reserva del intento, la conciliación y los cambios de estado permanecen en el monolito. [Invocación de Lambda desde una VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-endpoints.html)

```mermaid
flowchart LR
    Form[Inscripción y reinscripción Angular] -->|Token de Checkout| API[API HTTP y Lambda del monolito]
    API -->|Reserva y liquidación| DB[(sia_unsch_demo)]
    API -->|Invocación firmada| PrivateLink[Endpoint privado Lambda]
    PrivateLink --> Payments[Lambda Culqi sandbox]
    Payments -->|Credenciales| Secret[Secrets Manager]
    Payments -->|Cargo de prueba por HTTPS| Culqi[Culqi]
    DB -->|Transactional Outbox| Worker[Worker y SQS existentes]
```

El rol de la API solo podrá invocar la función de pagos y el rol de pagos solo podrá leer el secreto asignado y escribir en su propio grupo de logs. El endpoint limitará la invocación a ese rol y esa función. El modo AWS rechazará llaves y tokens de producción y expondrá al checkout únicamente la llave pública `pk_test_`. La llave `sk_test_` se cargará de forma enmascarada cuando se apruebe la fase. [Llaves de integración de Culqi](https://docs.culqi.com/es/documentacion/pagos-online/llaves)

Culqi devuelve el resultado del cargo directamente al servidor por HTTPS autenticado. El flujo no consume webhooks externos. Solo se confirma un cargo aprobado con el monto de la orden y moneda `PEN`. PostgreSQL serializa la reserva por orden antes de llamar al proveedor. Una respuesta indeterminada bloquea otro cargo para la misma orden, incluso después de vencer el intento. Tesorería debe contrastarlo con los movimientos de Culqi antes de volver a intentar un cobro. La función de pagos usa `review@culqi.com`, la dirección de pruebas documentada por Culqi. [API de cargos](https://apidocs.culqi.com/) · [Tarjetas de prueba](https://docs.culqi.com/es/documentacion/pagos-online/tarjetas-de-prueba)

## Costo incremental estimado

| Componente nuevo | Una hora | Siete días |
| --- | ---: | ---: |
| Endpoint de interfaz Lambda en una zona | US$0,01 | US$1,68 |
| Un secreto de Culqi | Menos de US$0,001 | US$0,09 |
| Lambda, consultas al secreto, logs y tráfico de pruebas | Menos de US$0,01 con volumen académico | Menos de US$0,01 con volumen académico |

Estimar **US$1,78 por siete días**, antes de créditos y sin incluir los recursos ya activos. El endpoint se cobra mientras esté aprovisionado. Conviene mantenerlo solo durante la prueba si la demostración requiere una única sesión. Si posteriormente se aprueba recuperar SES y OpenRouter, evaluar compartir el mismo endpoint con permisos independientes por función. [Tarifas de PrivateLink](https://aws.amazon.com/privatelink/pricing/) · [Tarifas de Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [Tarifas de Lambda](https://aws.amazon.com/lambda/pricing/)

## Validación prevista

1. Comprobar las credenciales del panel de integración y activar el adaptador únicamente en el entorno aislado `sia_unsch_demo`. Durante la activación inicial, usar invitación o una ventana controlada para evitar afectar los recorridos públicos que utilizan pagos simulados.
2. Desde Angular, crear una orden sintética, abrir Culqi Checkout y usar exclusivamente tarjetas de prueba. Comprobar aprobación, rechazo y consulta posterior de la ficha. [Tarjetas de prueba de Culqi](https://docs.culqi.com/es/documentacion/pagos-online/tarjetas-de-prueba)
3. Probar el segundo envío del mismo intento, una respuesta indeterminada y la recuperación del estado. Verificar que el monolito aplique cada transición una sola vez y que un cargo aprobado coincida con monto y moneda de la orden.
4. Repetir Jest, CDK, E2E y el recorrido en AWS. Guardar estados y códigos de prueba, sin datos de tarjeta ni credenciales.

## Permisos y despliegue

Un operador con permisos de administración IAM puede aplicar los JSON puntuales desde la raíz del repositorio. Configurar `$iamProfile` con el perfil que administra IAM. El perfil `sia-unsch-deploy` se utiliza después para operar el despliegue.

```powershell
aws iam put-role-policy --role-name SIAUNSCHDeploymentRole --policy-name SIAUNSCHDemoCulqiOperator --policy-document file://infra/iam/SIAUNSCHDemoCulqiOperator.json --profile $iamProfile
aws iam put-role-policy --role-name cdk-hnb659fds-cfn-exec-role-601068118284-us-east-2 --policy-name SIAUNSCHDemoCulqiInfrastructure --policy-document file://infra/iam/SIAUNSCHDemoCulqiInfrastructure.json --profile $iamProfile
aws iam create-policy-version --policy-arn arn:aws:iam::601068118284:policy/SIAUNSCHRuntimeBoundary --policy-document file://infra/iam/SIAUNSCHRuntimeBoundary.json --set-as-default --profile $iamProfile
```

Usar `node .\infra\demo\culqi-sandbox-operator.mjs verify` para comprobar las llaves de prueba locales mediante un `GET` sin cargos. `node .\infra\demo\culqi-sandbox-operator.mjs prepare-secret` repite la comprobación y almacena el par en el secreto dedicado. Solo salen a consola el código HTTP y el ARN del secreto. Las llaves se leen desde el archivo `.env.rds` existente sin cargarlas al historial, plantillas ni logs.

1. Compilar los paquetes y mantener todos los contextos de la demo, incluidos los de ApiPeruDev. Usar `enableCulqiSandbox=true` con `culqiSandboxSecretArn`, `culqiVpcId`, `culqiEndpointSubnetId` y `culqiApiSecurityGroupId` obtenidos del inventario. Ejecutar `cdk synth` y `cdk diff --method=template` antes del despliegue. Confirmar un solo endpoint de interfaz, en una subred, y ausencia de reemplazos.
2. Preservar `IdentityPreviewOrigin=https://d1rbkzu153dwg3.cloudfront.net`. Comprobar en el diff que `ApiFunction` solo cambie su paquete de código. El despliegue de la infraestructura Culqi mantiene `PAYMENTS_PROVIDER` fuera de sus cambios en la Lambda principal.
3. Comparar la configuración principal anterior y posterior en memoria. Confirmar salud `200` con PostgreSQL aislado antes de activar el adaptador. `node .\infra\demo\set-culqi-sandbox.mjs enable` modifica únicamente las variables de Culqi, verifica las rutas de salud y restaura la configuración previa si fallan. `node .\infra\demo\set-culqi-sandbox.mjs disable` vuelve al simulador. Las órdenes ya pagadas se conservan.
4. Tras la prueba, retirar los permisos de escritura del secreto del rol operador. Para cerrar costes, verificar que no queden transacciones en vuelo y coordinar el retiro de los recursos nuevos de Culqi al terminar los siete días.

## Prueba desde el navegador

1. Abrir la [inscripción pública](https://d1rbkzu153dwg3.cloudfront.net/inscripcion) en una ventana privada. Crear una orden con una identidad del catálogo sintético, o abrir una inscripción pendiente en [Mi inscripción](https://d1rbkzu153dwg3.cloudfront.net/mi-inscripcion) con su DNI y código.
2. Elegir **Pagar ahora**. Comprobar que el portal muestra **Ambiente de pruebas de Culqi**. Usar `review@culqi.com` y una tarjeta de la tabla oficial de sandbox. La tarjeta `insufficient_funds` debe dejar la orden pendiente. Con un intento nuevo, usar una tarjeta de **Venta exitosa**. [Tarjetas de prueba](https://docs.culqi.com/es/documentacion/pagos-online/tarjetas-de-prueba)
3. Verificar el comprobante después del cargo aprobado. Volver a **Mi inscripción** cuando la orden esté actualizada y descargar la ficha PDF. Desde [Reinscripción al Ordinario](https://d1rbkzu153dwg3.cloudfront.net/reinscripcion), el flujo usa la misma pasarela y el monto debe ser S/ 180,00 para un exonerado elegible.

## Evidencia de prevalidación

Las llaves locales de prueba pasaron `GET /v2/charges?limit=1` con `HTTP 200` y sin un cargo. El inventario AWS confirmó un endpoint de interfaz SQS y un endpoint S3, sin endpoint Lambda reutilizable. Tras aplicar las políticas acotadas se guardaron las credenciales en el secreto dedicado. La inscripción sintética de prueba se creó desde Angular sin utilizar la identidad reservada para la exposición.

## Validación en AWS del 7 de diciembre de 2026

| Comprobación | Resultado observado |
| --- | --- |
| `cdk synth` y `cdk diff --method=template` | Un endpoint Lambda en una zona. Se añadieron la función externa, su rol, la política asociada, un grupo de seguridad y el grupo de logs. La API principal recibió código nuevo y la autorización acotada para invocar Culqi. La plantilla mantuvo la configuración de la función principal. |
| Pila Api y configuración | `UPDATE_COMPLETE`. La configuración de la Lambda principal coincidió antes y después de CloudFormation. El operador activó después solo el adaptador sandbox. Salud y opciones de inscripción devolvieron `200`. El Worker confirmó conexión TLS a `sia_unsch_demo`. |
| Inscripción ordinaria de S/ 250,00 | Se creó desde Angular. Culqi Checkout aprobó la tarjeta de prueba y el reenvío respondió `409`. El panel de admisión y la consulta en Angular mostraron `APTA`. La orden y la ficha devolvieron PDF válidos con `200`. La ficha se descargó desde el botón del formulario. |
| Reinscripción de S/ 180,00 | El primer intento se rechazó con una tarjeta oficial de prueba y la orden permaneció pendiente. Un nuevo intento con tarjeta de aprobación quedó `AUTORIZADO`. El reenvío devolvió `409`, Angular mostró `APTA`, la orden y la ficha devolvieron PDF válidos con `200` y la ficha se descargó desde el formulario. |
| Confirmación del proveedor | La aplicación confirmó desde la respuesta autenticada del cargo. Una solicitud de prueba al webhook no configurado devolvió `404`. |
| ApiPeruDev | Se repitió la consulta autorizada en Angular. El segundo uso de la misma invitación devolvió `403`. El catálogo sintético y la captura manual siguieron disponibles. |
| Pruebas y CI | 358 pruebas de Jest en 50 suites, con 92,37 % de cobertura de líneas y 79,40 % de ramas. 17 pruebas de CDK. Backend, Frontend y E2E aprobados en GitHub Actions. [CI de `56866e5`](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/47753653947) · [CI de `6570954`](https://github.com/DiegoCoras06/sia-unsch-admision/actions/runs/47755316316) |

Durante la validación, las consultas de estado del recibo y del verificador alcanzaron el límite de uso horario. Se amplió el intervalo en Angular para cubrir el ciclo del Worker con un máximo de seis consultas. Las reglas de limitación de la API permanecen vigentes. CloudFormation publicó el ajuste en la distribución existente y el portal sirvió el nuevo build con `200`.

El endpoint quedó disponible en una sola zona con DNS privado general desactivado. Se creó el **7 de diciembre a las 00:07, hora de Lima**. Para mantener siete días de operación, la ventana presupuestada termina el **14 de diciembre a las 00:07**. El endpoint sigue facturando por hora mientras esté aprovisionado. Pasar al simulador detiene las nuevas invocaciones de Culqi, pero no retira PrivateLink.

Al cerrar las pruebas, el DNI sintético `99900048` seguía disponible para inscripción ordinaria y el caso `99900037` con código `27000058` seguía habilitado para una reinscripción de S/ 180,00. Esos casos se reservaron para la exposición.

## Fases posteriores propuestas

**Amazon SES.** Reutilizar `SesEmailSender`, el Worker y Transactional Outbox. Usar una función de transporte con permiso de envío limitado al remitente autorizado y reutilizar el endpoint Lambda mientras siga disponible. Verificar en Ohio el remitente y el destinatario de la demostración. Probar primero con el simulador de buzón de SES y después con el destinatario autorizado para activación y notificaciones. El costo incremental estimado es de **hasta US$0,02** para 100 envíos sin adjuntos, incluido el procesamiento marginal en Lambda y asumiendo que el endpoint permanece activo. [Sandbox de SES](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) · [Tarifas](https://aws.amazon.com/ses/pricing/)

**OpenRouter.** Reutilizar `LlmProvider`, el adaptador existente y la respuesta por reglas al alcanzar el límite. Mantener las herramientas y consultas a PostgreSQL en el monolito. Enviar a la función de transporte solo información pública del portal y preguntas sintéticas. Usar un secreto independiente y una llave con tope de **US$0,50** de consumo en OpenRouter. Estimar **hasta US$0,60 adicionales durante siete días** con el endpoint ya activo, incluidos aproximadamente US$0,10 de AWS. La estimación presupone saldo existente en OpenRouter. [Límites por llave](https://openrouter.ai/docs/api_reference/limits) · [Tarifas de Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/)

Ambos presupuestos requieren autorización independiente. Si el endpoint de Culqi ya se retiró, recalcular el costo de conectividad antes de crear recursos para otra fase.
