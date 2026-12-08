# SES y cuentas del PILOTO

La activación reutiliza la identidad SES verificada en Ohio, `SiaUnsch-demo-Api-SesSandbox`, el endpoint privado de Lambda y el Worker del PILOTO. El transporte permite un destinatario aprobado y diez activaciones al día. El Worker firma el código y el servicio compartido valida su firma y vigencia. El destinatario se fija en la Lambda y su rol. Los demás avisos mantienen el comportamiento previo. El simulador de DEMO utiliza su ruta anterior.

## Cambios de permisos antes de publicar

1. En **IAM → Políticas → SIAUNSCHRuntimeBoundary → Editar**, localiza `SendOnlyToSesSimulatorFromDemoTransport`. Cambia únicamente `Condition → ForAllValues:StringEquals → ses:Recipients` a una lista que contenga `success@simulator.amazonses.com` y el correo verificado autorizado. Conserva `lambda:SourceFunctionArn` y todas las otras declaraciones. Guarda como versión predeterminada. El límite sigue asignado a `SiaUnsch-demo-Api-SesSandboxRole`.
2. Actualiza la política existente `SIAUNSCHPilotRuntimeBoundary` con [su JSON](SIAUNSCHPilotRuntimeBoundary.json) y selecciona la nueva versión predeterminada. La declaración adicional autoriza exclusivamente a `SiaUnsch-pilot-WorkerRuntime` a invocar la Lambda de SES por el endpoint previsto.
3. En **VPC → Endpoints → `vpce-00a8c513a42b39e78` → Política**, añade solo la declaración `PilotWorkerInvokesOnlySharedSes` del [archivo de adiciones](endpoint-policy-additions.json). Conserva las demás declaraciones. Para delegar esta edición al perfil de despliegue, adjunta temporalmente la política existente [SIAUNSCHPilotSharedNetworkOperator](SIAUNSCHPilotSharedNetworkOperator.json) a `SIAUNSCHDeploymentRole` y retírala al terminar.

El contexto `enablePilotSesActivation=true` prepara el cambio del Worker del PILOTO y, con `enableSesSandbox=true` en DEMO, la extensión del publicador de SES. Revisar la plantilla activa con un diff antes de aplicar. La API principal de DEMO, las colas y los demás recursos compartidos quedan fuera de esos cambios. Entregar `PilotSesRecipient` por un parámetro enmascarado. Configurar `PilotSesUntil` con el cierre autorizado y `PilotSesEndpointId` con el endpoint existente. La firma usa una referencia dinámica al secreto actual del PILOTO.

Al publicar el aviso de privacidad y abrir la convocatoria, el titular acreditado puede crear **Mi cuenta** con el destinatario verificado, abrir el correo y escribir el código en el portal. Validar que la cuenta pase a activa y registrar solo el resultado. La aceptación del mensaje por SES se comprueba por separado de su recepción en la bandeja. [Amazon SES en sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)

## Resultado en AWS

El 8 de diciembre de 2026 se verificó `SIAUNSCHRuntimeBoundary` v11, `SIAUNSCHPilotRuntimeBoundary` v2 y el permiso de operación temporal. Se añadió únicamente `PilotWorkerInvokesOnlySharedSes` al endpoint y se conservaron sus reglas anteriores. La Lambda compartida de SES y el Worker del PILOTO terminaron en `UPDATE_COMPLETE`. Se verificaron la plantilla y el identificador de la API principal de DEMO, además de las plantillas intactas de Web y Worker de DEMO y de Api y Web del PILOTO.

Una prueba controlada recorrió PostgreSQL, Transactional Outbox, SQS, Worker y SES. Se procesó en un intento. CloudWatch registró una aceptación de SES, y PostgreSQL registró un correo enviado y la redacción del código. El evento queda identificado por la correlación `pilot-ses-delivery-4373e6d`. El titular confirmó la recepción del mensaje en su bandeja el 8 de diciembre de 2026. Sigue pendiente la activación de una cuenta real desde Angular, que requiere publicar el aviso de privacidad y contar con la participación del titular.

Se verificó en IAM que `SIAUNSCHPilotSharedNetworkOperator` está desadjuntada de `SIAUNSCHDeploymentRole`. La Lambda y el Worker conservan sus permisos de ejecución y la regla vigente en el endpoint. La [matriz de validación del PILOTO](MATRIZ-VALIDACION-2026-12-08.md) registra las comprobaciones funcionales posteriores.

## Personal de pruebas

`Initialize-PilotStaff.ps1` aprovisiona los nueve roles sintéticos en `sia_unsch_piloto` mediante TLS. Genera contraseñas temporales únicas y guarda el acceso en un archivo DPAPI ignorado por Git. Vuelve a utilizar el mismo archivo al reintentar. Las cuentas exigen cambiar la contraseña temporal y registrar TOTP antes de emitir una sesión.

El 8 de diciembre de 2026 se crearon las nueve cuentas. La API publicada respondió HTTP 200 y `CHANGE_PASSWORD` a las nueve solicitudes iniciales. Las credenciales y el alta de MFA permanecen bajo control del operador.

En PowerShell del mismo usuario de Windows, abre la credencial en una ventana local y úsala en el panel del PILOTO. [Panel](https://d2253et4imncjo.cloudfront.net/admin/ingreso)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File infra/demo/Show-DemoAccess.ps1 -Piloto -Rol ADMIN
```

Roles disponibles: `ADMIN`, `ADMISION`, `TESORERIA`, `EVALUADOR`, `COORDINADOR_EXAMEN`, `RESPONSABLE_AULA`, `OPERADOR_RESULTADOS`, `SOPORTE` y `AUDITOR`. Cada cuenta conserva los permisos del rol asignado. Configura el segundo factor con tu autenticador y conserva sus códigos de recuperación en privado.
