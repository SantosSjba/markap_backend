# Contabilidad — proveedores de facturación electrónica (CPE)

La emisión de comprobantes electrónicos pasa por un **proveedor** elegido por empresa (entidad legal) en *Contabilidad → Facturación electrónica*:

| Código | Proveedor | Estado |
|---|---|---|
| `MOCK` | **Simulado**: arma el XML UBL 2.1 y responde «Simulado». No envía nada a SUNAT. Solo en ambiente de pruebas. | Integrado |
| `NUBEFACT` | Nubefact (PSE/OSE). Recibe el comprobante en JSON (API v1), lo firma y lo envía a SUNAT/OSE. | Integrado |
| `BIZLINKS`, `SUNAT` | Reservados. Se rechazan al guardar hasta que exista su adaptador. | Pendiente |

## Configuración (administrador)

- **Proveedor** y **ambiente** (pruebas / producción). El simulador nunca puede usarse en producción (se valida al guardar, al probar la conexión y al emitir).
- **RUTA** y **TOKEN** de Nubefact: se copian desde el panel de Nubefact, opción *API (Integración)*. Cada ambiente tiene su propio par; al cambiar de ambiente o de proveedor hay que ingresar el TOKEN nuevo.
- El token se guarda cifrado (AES-256-GCM, clave `CONTABILIDAD_SECRETS_KEY`); nunca se devuelve ni se registra en logs. `secretReentryRequired` indica que debe volver a ingresarse.
- **Envío automático**: si `autoEmitOnCreate` es true, al registrar una venta se envía al proveedor; un error de envío no deshace el registro (la respuesta de `POST contabilidad-sales/invoices` trae `electronicEmission`).
- **Cuenta de detracciones** (Banco de la Nación): se informa en el XML UBL; Nubefact usa la cuenta configurada en su propio panel.
- `POST contabilidad-cpe/provider-config/test` (ADMIN) prueba la conexión con una consulta inofensiva (comprobante inexistente `F999-99999999`): «no existe» = credenciales válidas; token/RUTA incorrectos = error. Acepta en el cuerpo los datos del formulario aún sin guardar (`providerCode`, `apiBaseUrl`, `apiToken`, `useSandbox`; sin token usa el guardado).

## Estados

`SIMULATED` (simulado) · `SENT` (pendiente de respuesta de SUNAT/OSE) · `ACCEPTED` · `OBSERVED` (aceptado con observaciones) · `REJECTED`. Los envíos pendientes se actualizan con `POST contabilidad-cpe/documents/:logId/refresh-status` («Consultar estado»), que también marca como dadas de baja las facturas/boletas de una anulación aceptada.

El registro guarda además `providerCode`, enlaces del proveedor (`pdfUrl`, `xmlUrl`, `cdrUrl`), cadena del QR y hash.

Con Nubefact las boletas se envían una por una al emitirlas (Nubefact arma el resumen diario): el endpoint de resumen diario responde con un mensaje explicativo. Las bajas de facturas **y boletas** se envían con `generar_anulacion` (una llamada por comprobante).

## Cómo agregar un proveedor

1. Crear el adaptador en `src/modules/contabilidad/infrastructure/cpe/<proveedor>/` implementando `ContabilidadCpeProvider` (`application/ports/contabilidad-cpe-provider.port.ts`):
   - `code`: el mismo valor que en `CONTABILIDAD_CPE_PROVIDER` (`domain/constants/contabilidad-cpe.defaults.ts`; agregar también su etiqueta).
   - `capabilities`: si necesita credenciales, si usa resumen diario, si anula boletas y si admite consulta de estado.
   - `send(input)`: recibe el XML UBL sin firmar (`input.xml`, para proveedores SOAP/XML) y el comprobante estructurado (`input.document`, para APIs JSON), o `input.voided` en las bajas. Devuelve `CpeProviderSendOutput` con `isSimulated: false`.
   - `queryStatus(input)` y `testConnection(input)` opcionales.
   - Usar `CpeHttpTransport` (`infrastructure/cpe/cpe-http.transport.ts`) para poder probar sin red; timeout y reintentos idempotentes; mensajes en español; **nunca** registrar el token.
2. Registrarlo en `contabilidad.module.ts`: agregar la clase a `providers` y a la fábrica del token `CONTABILIDAD_CPE_PROVIDERS`.
3. Pruebas Jest con transporte simulado (mapeo de solicitud y respuesta, prueba de conexión).
4. En el frontend, agregar la opción en `CPE_PROVIDER_OPTIONS` (`features/facturacion-electronica/domain/cpe.types.ts`) con la ayuda de dónde obtener las credenciales. La pantalla solo muestra los proveedores que el backend declara integrados (`providers` en `GET provider-config`).

### Proveedor SOAP (billService de SUNAT u OSE)

Un OSE que expone el `billService` de SUNAT (`sendBill`, `sendSummary`, `getStatus`) usaría `input.xml`: firmarlo con el certificado digital (XMLDSig en `ext:UBLExtensions`), comprimirlo en ZIP con el nombre `input.fileName`, enviarlo con WS-Security (usuario SOL secundario) y leer el CDR (`ApplicationResponse`). `sendSummary` devuelve un ticket que se consulta con `getStatus` (`queryStatus`). No está implementado: requiere manejo del certificado (.pfx) y firma.
