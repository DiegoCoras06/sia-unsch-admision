# Preparación de Culqi sandbox en AWS

## Componentes y alcance

El módulo de pagos ya incorpora `CulqiGateway`, el puerto `PaymentGateway`, el flujo de Checkout en Angular y la reserva de cada intento antes de crear el cargo. La demo AWS usa actualmente la pasarela simulada. La Lambda principal permanece en subredes privadas para acceder a PostgreSQL y los endpoints privados disponibles corresponden a S3 y SQS.

La opción propuesta conserva el formulario y las rutas de pago. Se añade una Lambda de pagos fuera de la VPC que reutiliza el adaptador Culqi y lee un secreto exclusivo de integración. La Lambda principal invoca esa función por un endpoint de interfaz del servicio Lambda en una zona de disponibilidad. La función externa carece de acceso a PostgreSQL y de una ruta pública. La autorización del postulante, la validación de montos, la reserva del intento, la conciliación y los cambios de estado permanecen en el monolito. [Invocación de Lambda desde una VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-endpoints.html)

El rol de la API solo podrá invocar la función de pagos y el rol de pagos solo podrá leer el secreto asignado y escribir en su propio grupo de logs. El endpoint limitará la invocación a ese rol y esa función. El modo AWS rechazará llaves y tokens de producción y expondrá al checkout únicamente la llave pública `pk_test_`. La llave `sk_test_` se cargará de forma enmascarada cuando se apruebe la fase. [Llaves de integración de Culqi](https://docs.culqi.com/es/documentacion/pagos-online/llaves)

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

La preparación concluye con este diseño. La creación del endpoint, el secreto y la función queda pendiente de autorización adicional.
