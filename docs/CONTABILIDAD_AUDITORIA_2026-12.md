# Auditoría del sistema contable — diciembre 2026

Revisión completa de `contabilidad` (backend + frontend) hecha el 01/12/2026 con 6 revisiones en paralelo: ventas/compras/tesorería, núcleo contable y cierre, tributos/CPE/libros electrónicos, reportes e inventario, normativa vigente (fuentes oficiales) y recorrido en navegador (52 pantallas, escritorio y móvil) sobre la copia local de datos reales.

> `CONTABILIDAD_PLAN.md` marca las fases 0–22 como completas. Esta auditoría muestra que varias no lo están (PLE, CPE, SOL, multimoneda, multi-RUC, PCGE). Este documento manda sobre el plan hasta que se corrijan los puntos.

## 1. Errores de cálculo que afectan los estados financieros

| # | Problema | Evidencia | Impacto |
|---|---|---|---|
| A1 | Los reportes cuentan solo asientos `POSTED`: el original revertido (`REVERSED`) se excluye pero su espejo sí entra → el efecto se resta dos veces | `contabilidad-financial-prisma.repository.ts:729`, `contabilidad-reports-prisma.repository.ts:146,439`; 38 pares en la base local | Oct-2026: ingresos 5,570 en vez de 7,250; activos 3,974 en vez de 5,825. El balance igual “cuadra” |
| A2 | Cierre **mensual** regulariza 6x/7x contra 591/592 en el mismo mes | `contabilidad-financial-prisma.repository.ts:557-672`, `closing-operations.service.ts:74,96` | El EERR del mes cerrado queda en 0; no hay cierre anual (80–89 → 59) ni asiento de apertura |
| A3 | Balance sin “resultados acumulados” de años anteriores | `netIncomeThrough` (~838) | Desde enero del año siguiente el balance no cuadra |
| A4 | Cuentas mal asignadas: CxC en **1041** (que en PCGE es bancos), bancos en **1071** (fondos restringidos); 79 como INGRESO; elemento 9 como “orden” | `contabilidad-sales.defaults.ts`, `contabilidad-pcge.defaults.ts:53-78, 883-911` | Balance, liquidez, flujo de efectivo y PLE caja/bancos cuentan cobranzas como efectivo |
| A5 | Flujo de efectivo (NIC 7) incompleto y no concilia con la variación de la clase 10; método directo inexistente | `financial-prisma.repository.ts:296, 331-417` | Variación de efectivo 3,316 vs 4,473 real |
| A6 | Ratios mal calculados (liquidez = activo total / pasivo total; KPIs con movimientos del mes en vez de saldos; periodo anterior siempre vacío) | `reports-prisma.repository.ts:52-59, 232-296` | Liquidez 23.97 en KPIs vs 5.01 en Análisis |
| A7 | Tipo de cambio redondeado a 2 decimales (SBS publica 3); siempre usa venta; sin respaldo al último publicado | `extensions-prisma.repository.ts:150-151`, `invoice-multicurrency.helper.ts:46` | S/ 200 de error por USD 100k |
| A8 | Cobros/pagos desde cuenta en USD multiplican el monto por el TC | `sales-prisma.repository.ts:747-768`, `purchases-prisma.repository.ts:764-800` | Factura S/ 4,425 → asiento S/ 16,593.75 |
| A9 | Notas de crédito/débito no afectan el saldo de la factura; NC siempre gravada | `sales-prisma.repository.ts:473-573` | 5 facturas con NC siguen con saldo completo |
| A10 | Detracción/retención no se vinculan a la factura ni rebajan el saldo | `taxes-prisma.repository.ts:325-340, 459-474`; 10 registros sin factura | Se puede pagar de más al proveedor |
| A11 | Liquidación de IGV mezcla retenciones/percepciones practicadas y sufridas; sin saldo a favor anterior | `taxes-prisma.repository.ts:185-190` | Débito 10k, crédito 8k, retenciones practicadas 1k → muestra 1k (correcto: 2k IGV + 1k PDT 626) |
| A12 | Renta 29.5% para todos los regímenes; sin UIT, sin RMT (10% hasta 15 UIT), sin RER; pagos a cuenta manuales | `income-tax.util.ts:24-30`, `extensions-prisma.repository.ts:573-637` | Cálculo incorrecto para RMT/RER |
| A13 | Diferencia de cambio inexistente (sin 676/776, sin revaluación al cierre) | grep vacío | Saldos en ME desactualizados |
| A14 | Kardex PEPS inconsistente con el valorizado; cambio de método permitido con movimientos | `inventory-prisma.repository.ts:84, 194, 395-405` | Kardex 30 vs valorizado 20 |
| A15 | Multi-RUC: estados financieros, cierre y periodo anterior filtran solo por aplicación | `financial-prisma.repository.ts:61-78, 686-702` | Con 2 RUC se mezclan balances |

## 2. Cumplimiento SUNAT

| # | Problema | Normativa vigente |
|---|---|---|
| S1 | Archivos PLE con estructura inventada (8–14 campos, línea `H|…`, sin `|` final, estado interno en vez de código SUNAT) | Formatos oficiales: 14.1 ≈ 35 campos, 8.1 ≈ 42, 5.1 ≈ 21 |
| S2 | Nombre de archivo PLE incompleto (faltan oportunidad, O, I, M, G) | `LE` + RUC + AAAA + MM + DD + libro(6) + oportunidad(2) + O I M G |
| S3 | Sin SIRE (RVIE/RCE) | Obligatorio para todos los que llevan RV/RC desde 2025 (PRICO > 2,300 UIT desde oct-2026, RS 125-2026); empresas nuevas desde la inscripción (RS 075-2026). PLE queda para diario, mayor, caja/bancos, 3.x, 13.1 |
| S4 | CPE simulado que marca “Aceptado SUNAT”; XML UBL no válido (sin firma, sin forma de pago, sin códigos de afectación); sin resumen diario, baja ni NC/ND electrónicas | UBL 2.1; plazos: facturas 3 días, boletas/resumen hasta el 7.º día; baja en 7 días. **Desde 01/01/2027 cada NC/ND modifica un solo comprobante** (RS 048-2026 / 143-2026) |
| S5 | Declaraciones SOL simuladas marcadas como aceptadas; PDT 621 sin pagos a cuenta de renta ni saldo a favor | — |
| S6 | **Clave SOL y token del proveedor CPE en base64**, no cifrados; la pantalla dice lo contrario; la máscara revela 2 caracteres | Cifrar (AES-256-GCM) y restringir a administradores |
| S7 | IGV único 18% (0% configurado vuelve a 18%) | **Ley 32387**: 2026 = 15.5% IGV + 2.5% IPM; 2027 = 15% + 3%; 2028 = 14.5% + 3.5%; 2029 = 14% + 4% (total 18%) |
| S8 | Tabla de detracciones con códigos/tasas erróneos | Arrendamiento 10%, fabricación por encargo 10%, otros servicios empresariales 12% (arquitectura/diseño), construcción 4%; umbral S/ 700 |
| S9 | Retención de renta 1.5% (no existe); percepción solo 2% | Retención IGV 3% (> S/ 700); percepción 2% / 0.5% / 1% |
| S10 | Libros obligatorios por tramo de ingresos incorrectos; 14.2 y 8.3 mal interpretados | ≤ 300 UIT: RV, RC, diario simplificado; 300–500: + mayor; 500–1,700: + inventarios y balances; > 1,700: contabilidad completa (UIT 2026 = S/ 5,500) |
| S11 | PCGE con códigos no estándar (4012 “Renta”, 4017 “Retenciones”, 4018 “Detracciones”) | PCGE 2019 vigente; **PCGE 2026 aprobado (Res. CNC 002-2026-EF/30), obligatorio desde 01/01/2028** → plan de cuentas versionable |
| S12 | Validación de documentos: RUC sin dígito verificador; boleta imposible con DNI; serie libre (B001 en factura); crédito fiscal en compras con boleta | Tabla 2 (doc. identidad), tabla 10 (tipo comprobante), series F/B/E |

## 3. Controles y datos

- C1 Dos formas de cerrar/reabrir periodos; la directa no valida nada y permite reabrir meses ya declarados.
- C2 Numeración del diario con huecos (oct-2026: 265 asientos numerados 1..302) — se asigna al crear el borrador.
- C3 Revertir manualmente el asiento de una factura no anula la factura (libro y registro descuadran).
- C4 Auditoría incompleta y fuera de la transacción (227 asientos registrados, 20 eventos).
- C5 Plan de cuentas editable sobre cuentas con movimientos (cambio de tipo, niveles inválidos, códigos basura).
- C6 Sin permisos por rol en operaciones contables.
- C7 Unicidad de compras sin proveedor; numeración de ventas manual (series configuradas nunca se usan).
- C8 GET que crea datos (periodos 2035, centros de costo).
- C9 Conciliación bancaria sin corte por periodo y cerrable con diferencia.
- C10 Sin pruebas de reglas financieras (2 specs en todo el módulo).

## 4. Experiencia de usuario (paridad con Ventas/Alquileres)

- **Bloqueante:** `/contabilidad/asientos/nuevo` lanza `TypeError: value.trim is not a function` (`features/asientos/domain/journal.utils.ts:9`) al escribir un monto; los totales no suman y muestra “Asiento cuadrado”.
- Facturas anuladas muestran saldo; botones de fila recortados a 1366px (“Asien…”); formulario de factura sin líneas ni vista previa de IGV/total; serie y número libres.
- Sin KPIs, búsqueda, exportación ni paginación en la mayoría de listados (libro diario 265 filas, mayor 559).
- 0 ayudas (`help`), 0 `ActionsDropdown`, 0 `XFormModal` en todo el módulo; pestañas sin `?tab=`; un `.vue` grande por pantalla.
- Cifras que no coinciden entre pantallas (caja 25 vs mayor 3,743; IGV 716.80 vs 4011 = 622; EERR 0 vs balance 3,180).
- Códigos crudos (`OPEN/CLOSED`, `In/Out`, `PE`, `2026-12`), fechas ISO, jerga contable en subtítulos, año repetido en la barra de contexto.
- Móvil: el formulario de asiento oculta Debe/Haber; tablas de reportes no pasan a tarjetas.

## 5. Lo que funciona (verificado)

Todos los asientos generados cuadran; borradores excluidos de reportes; bloqueos de concurrencia (numeración, cierre, cobros/pagos con `FOR UPDATE`); solo cuentas de movimiento aceptan líneas; anular factura bloqueado si tiene cobros; fechas dentro del periodo; kardex promedio coincide con la cuenta 20 en los datos locales; exportación PDF con RUC; ninguna pantalla falla al cargar ni desborda en móvil.
