# Reestructuración Arquitectura (HITO) — Diseño

> **Fecha:** 2026-11-21
> **Alcance:** módulo `arquitectura` (frontend + backend). Interiorismo, Producción y Contabilidad no se tocan.
> **Modelo a replicar:** Interiorismo reestructurado — [2026-10-27-interiorismo-reestructuracion-design.md](2026-10-27-interiorismo-reestructuracion-design.md) y su plan.
> **Descartado:** [2026-11-21-arquitectura-motor-compartido-design.md](2026-11-21-arquitectura-motor-compartido-design.md) (motor compartido). Solo se usan sus hallazgos §4, §5.5 y §5.6.

---

## 1. Intención

HITO Arquitectura trabaja igual que Interiorismo: cliente → proyecto → presupuesto por partidas → compras/contrataciones → liquidación → ejecución → reportes. Hoy Arquitectura es la copia de Interiorismo de julio y quedó atrás.

El usuario quiere **rehacer Arquitectura sobre lo ya trabajado** en Alquileres, Ventas e Interiorismo: misma lógica, mismas pantallas, mismos componentes de UI — pero **independiente**. Cada app tiene sus tablas, su código de negocio y su configuración, para atender cambios de cada cliente por separado. Literalmente: se copia la lógica y las pantallas actuales de Interiorismo dentro de Arquitectura, renombradas, y desde ahí evolucionan solas.

## 2. Objetivos, no-objetivos, anti-objetivos

**Objetivos**
1. Arquitectura tiene todas las funciones del Interiorismo actual (presupuesto tipo hoja en árbol, multi-moneda PEN/USD/EUR, códigos descriptivos, ficha con pestañas, Compras, Liquidación, Ejecución en ficha, Documentos en una vista, Cronograma, Equipo, Clientes, Catálogo y proveedores, Reportes, Dashboard, Configuración = Parametrización + Flujo del negocio).
2. Conserva su identidad (§5).
3. Los datos actuales de `arquitectura_*` (demo/prueba) migran sin pérdida: secciones y partidas pasan al árbol.

**No-objetivos**
- Compartir código de negocio con Interiorismo (ni import cruzado entre `modules/arquitectura` y `modules/interiorismo`, ni un motor común).
- Funciones que Interiorismo no tenga (honorarios por m², licencias municipales, etc.).
- Cambiar Interiorismo, Producción, Contabilidad, Ventas o Alquileres.

**Anti-objetivos (fracaso aunque "funcione")**
- Que Arquitectura importe algo de `modules/interiorismo` (front o back) → un cambio para una clienta rompe a la otra.
- Que se rompa o cambie Interiorismo.
- Que se borren las tablas viejas sin haber copiado sus datos.
- Que otra sesión pierda trabajo por ediciones nuestras en archivos compartidos.

## 3. Enfoques

| | Enfoque | Resultado |
|---|---|---|
| **A** | **Copiar el Interiorismo actual dentro de Arquitectura** (back y front), renombrar `Interior…` → `Arquitectura…`, aplicar las diferencias de §5 | **Elegido por el usuario.** Rápido, idéntico en funciones; después cada app diverge libremente |
| B | Actualizar el código de julio fase por fase siguiendo el plan de Interiorismo | Descartado: más lento y termina distinto a Interiorismo sin motivo |
| C | Motor compartido entre ambas apps | Descartado por el usuario (ver documento descartado) |

## 4. Reglas de la copia

- **Fuente:** `markap_backend/src/modules/interiorismo/**`, `markap_backend/prisma/models/interiorismo-*.prisma`, `markap_frontend/src/modules/interiorismo/**` tal como están hoy.
- **Renombres:** clases/tipos `Interior*`/`Interiorismo*` → `Arquitectura*`; archivos `interior-*`/`interiorismo-*` → `arquitectura-*`; rutas HTTP `/interiorismo-*` → `/arquitectura-*` (se conservan las rutas HTTP que ya existen en Arquitectura); nombres de ruta front `interiorismo-*` → `arquitectura-*`; slug `'interiorismo'` → `'arquitectura'`; query keys con `arquitectura`.
- **Se reutiliza sin copiar** lo que ya es compartido: `markap_frontend/src/shared/**` (`Form*`, `FormModal`, `BaseButton`, `BaseTabs`, `DataTable`, `PageHeader`, `StatsCard compact`, `MonthlyBarChart`, `QuickActionsBar`, `useCurrencyCatalog`, `money.ts`, `descriptive-code.ts`, `calendar-grid`, componentes de calendario, ubigeo, `FileDropzone`, `useOpenStoredFile`, `useExcelExport`) y en backend `src/shared/**` (`withUniqueSuffix`, utilidades de fecha Perú, GenArchivo, guards). Esos ya los usa cualquier app.
- **Se copia** todo lo de negocio: calculadora de presupuesto y liquidación (con sus tests), parser/adaptador de Excel, render HTML/PDF, reportes, lógica de hoja (`useBudgetSheet`, navegación/indentado), dominio de Gantt, utilidades de código de proyecto, etc.
- **Tablas:** se mantienen `arquitectura_*` (tablas y modelos Prisma propios); las que Interiorismo agregó se crean con prefijo `arquitectura_` (§6).
- Antes de reemplazar, respaldo completo del módulo actual (back, front, prismas, seeds) en `backups/arquitectura-2026-11-21/`.

## 5. Diferencias propias de Arquitectura

| Dato | Interiorismo | Arquitectura |
|---|---|---|
| Nombre / menú | Interiorismo | Arquitectura (HITO) |
| Tipos de proyecto | `REMODELING, INTERIOR_DESIGN, IMPLEMENTATION, FURNITURE` | `RESIDENTIAL, COMMERCIAL, INSTITUTIONAL, MIXED_USE, URBAN` (Residencial, Comercial, Institucional, Uso mixto, Urbano) |
| Tipos de documento | `CONTRATO, PDF, RENDERIZADO, PLANO, FACTURA, ACTA` | `CONTRATO, PLANO, RENDER, MEMORIA_DESCRIPTIVA, FACTURA, ACTA` |
| Etapas (mismos códigos `DESIGN, QUOTE, APPROVED, IN_PROGRESS, FINISHED` + `CANCELLED`) | Diseño / Cotización / Aprobado / Ejecución / Finalizado | Anteproyecto / Cotización / Aprobación / Obra / Finalizado |
| Calendario | Calendario | **Cronograma** (menú, título y ruta `/arquitectura/cronograma`) |
| Código de proyecto | `PROYECTO-<año>-<TIPO>-<DISTRITO>-<APELLIDO>` | Igual formato; `<TIPO>` sale de una abreviatura fija por tipo (ver nota). Único por app (sufijo `-2`, `-3`) |
| PDF / Excel | "Markap Homes · Interiorismo" | "Markap Homes · Arquitectura" |

*Nota (llamada mía):* con la regla de Interiorismo (primera palabra de la etiqueta) "Uso mixto" daría `USO`. Arquitectura define en sus constantes una **abreviatura por tipo**: `RESIDENCIAL, COMERCIAL, INSTITUCIONAL, MIXTO, URBANO`.

## 6. Modelo de datos (backend)

Igual que Interiorismo, con prefijo `Arquitectura`/`arquitectura_`:

- `ArquitecturaProject`: + `legacyCode`, `districtId` (FK `districts`, `SET NULL`), `exchangeRate`, `defaultOverheadPct`; `currency ∈ PEN|USD|EUR`. Relación con `District` (requiere una línea en `geography.prisma`, autorizada).
- **Presupuesto** (reemplaza `ArquitecturaProjectSection` / `ArquitecturaProjectLineItem` / abonos):
  - `ArquitecturaBudget` (`arquitectura_project_budgets`): versión, activo, número, fecha, plazo, ejecuta, estado, moneda, TC, modo margen, % utilidad/GG, modo IGV, % IGV, términos, columnas visibles.
  - `ArquitecturaBudgetRow` (`arquitectura_project_budget_rows`): árbol `parentId`, `kind GROUP|ITEM|NOTE`, código manual opcional, descripción, unidad, metrado, P.U., costo directo, costo real, override de utilidad, IGV, proveedor (`ArquitecturaMaterialSupplier`), estado, nota.
  - `ArquitecturaBudgetRowSupplierPayment` (`arquitectura_budget_row_supplier_payments`): abonos ilimitados.
- `ArquitecturaProjectPayment`: + `currency`, `exchangeRate`.
- Nuevos: `ArquitecturaProjectActivity` (Actividad de la ficha), `ArquitecturaProjectMaterial` si Interiorismo aún lo usa (el constructor lo verifica; si está muerto no se copia).
- Ejecución (hitos CRUD), materiales (`currency`, `description` en catálogo; `currency` en compras), documentos, calendario, config y numeración: igual que Interiorismo.
- Unicidades por app como hoy (`@@unique[applicationId, code]`, etc.).

**Fórmulas:** las de Interiorismo (§4.3 de su diseño), copiadas en `src/modules/arquitectura/domain/budget/` con sus tests (incluidos los fixtures Markap Spaces / PRIZE copiados como `arquitectura-budget-excel.json`, para asegurar que la copia calcula igual).

### 6.1 Migración

- Una migración Prisma nueva `2026112112xxxx_arquitectura_restructure` (SQL a mano, como `20261027140000_interior_budget_tree`): agrega columnas, crea tablas nuevas, **copia** secciones → `GROUP`, partidas → `ITEM` (`budgetedCost`→`directCost`, `actualPurchaseCost`→`actualCost`), abonos → abonos, **conservando ids**; un presupuesto v1 activo por proyecto con `marginMode = PER_LINE`; moneda de cobros = la del proyecto; luego elimina las tablas viejas.
- `GenArchivo` no cambia: los adjuntos de partidas guardan el id de la fila, que se conserva.
- Script `prisma:migrate:arquitectura-project-codes` (copia del de Interiorismo): recodifica `ARQ-PRY-xxxx` → código descriptivo, guarda el anterior en `legacyCode`. Idempotente.
- Se revisa `prisma/scripts/apply-prod-safe-migrations.ts` y los SQL manuales `arquitectura-phase*`: el plan define si hace falta un SQL manual aditivo nuevo para producción (Arquitectura no está en producción, así que basta con dejar el camino aditivo coherente).
- La base local (127.0.0.1:55433) hoy está apagada. **Antes de correr `prisma migrate` contra ella se avisa al usuario.**
- Seeds `demo-arquitectura-*` se reescriben al modelo nuevo (copiando los de Interiorismo cuando corresponda), con montos en PEN y alguno en USD.

### 6.2 API

Controladores, use cases y repositorios **propios de Arquitectura** (copiados y renombrados; ninguno importa ni llama a Interiorismo), con las mismas funciones que Interiorismo bajo `/arquitectura-*`: proyectos (+ `stats`, actividades, resumen y cobros por cliente), presupuesto tipo hoja (cabecera, filas, bulk, move, abonos, versiones, import/export Excel, PDF), finanzas, ejecución (+ hitos), materiales, proveedores (+ stats), documentos (+ stats, `docType` opcional), calendario, reportes, config. `@RequiresApplication('arquitectura')`.
Contrato `test/contracts/http-routes.json` se actualiza **solo en las entradas `arquitectura`**.

## 7. Frontend

Copia de `modules/interiorismo` con estos cambios:

- **Menú:** Dashboard · Clientes (Listado / Nuevo) · Catálogo y proveedores (Materiales y productos / Proveedores) · Equipo · Proyectos (Listado / Nuevo) · **Cronograma** · Documentos · Reportes · Configuración.
- **Se elimina** el hub «Presupuestos» y «En ejecución». Redirecciones: `/arquitectura/presupuestos*` → proyectos `?status=QUOTE` (o la ficha `?tab=presupuesto` si trae `:projectId`); `/arquitectura/proyectos/en-ejecucion` y `/arquitectura/ejecucion` → proyectos `?status=IN_PROGRESS`; `/arquitectura/ejecucion/:id` → ficha `?tab=ejecucion`; `/arquitectura/documentos/<tipo>` → `/arquitectura/documentos?type=`.
- **Proyectos:** listado compacto con KPIs, formulario único `ArquitecturaProyectoForm` (cliente con alta en modal, ubigeo, condiciones económicas, preview de código), ficha con `PageHeader` + KPIs + `BaseTabs` (`?tab=`): Resumen · Presupuesto · Compras · Liquidación · Ejecución · Documentos · Actividad.
- **Presupuesto:** editor tipo hoja (`BudgetSheet` y compañía, copiados), importar/exportar Excel, PDF, versiones, «Desde catálogo».
- **Clientes, Equipo, Catálogo y proveedores, Documentos, Cronograma, Reportes, Dashboard, Configuración:** idénticos a Interiorismo con etiquetas de Arquitectura.
- **Tests front:** copias de `budget-sheet.test.ts`, `budget-catalog.test.ts`, `project-code.test.ts` como `tests/arquitectura-*.test.ts`, registradas en `tests/run.mjs`; `tests/contracts/routes.json` se actualiza solo en entradas `arquitectura`.

## 8. Archivos fuera del módulo (autorizados por el usuario 2026-11-21)

Solo líneas de Arquitectura:
1. `markap_frontend/src/app/providers/repositories.ts` — registrar los repositorios nuevos (Equipo, etc.) y quitar Presupuestos.
2. `markap_backend/src/shared/infrastructure/database/prisma/helpers/project-budget-query.helper.ts` — solo lo usa Arquitectura; se reemplaza por un helper dentro del módulo y se quita la parte de Arquitectura (o el archivo, si queda vacío).
3. `markap_backend/prisma/models/geography.prisma` — una relación `arquitecturaProjects` en `District`.

Además, por necesidad técnica y con el mismo criterio (solo entradas de Arquitectura, editando con un script que no toque lo demás): `markap_frontend/tests/run.mjs`, `markap_frontend/tests/contracts/routes.json`, `markap_backend/test/contracts/http-routes.json`, `markap_backend/package.json` (script de códigos), y la carpeta de migración nueva. Cualquier otro archivo compartido → preguntar antes.

## 9. Fases (cada una: typecheck + tests del módulo; sin commit)

1. Respaldo + backend copiado (modelos, migración SQL, dominio con tests, use cases, controladores) — build y tests del módulo en verde.
2. Frontend copiado (features, rutas, menú, redirects, registros en `repositories.ts`) — `pnpm verify` en verde (salvo fallas ajenas de otras sesiones).
3. Diferencias de Arquitectura (§5) y seeds.
4. Con la base levantada (avisando antes): migración, script de códigos, seeds, recorrido en navegador de todas las pantallas.

## 10. Riesgos

- **Copia con restos de Interiorismo** (textos, slugs, query keys): búsqueda final de `interior` en el módulo; test de arquitectura del front ya prohíbe imports cruzados entre módulos (se verifica).
- **Concurrencia con otras sesiones** en archivos de contrato y `repositories.ts`: ediciones mínimas, leídas justo antes de escribir.
- **Base apagada:** la verificación en navegador y la migración esperan al usuario.

## 11. Llamadas tomadas tras la revisión (mías, corregibles)

1. **Producción / esquema de migraciones:** al planificar se comprobó que `apply-prod-safe-migrations.ts` está desactualizado (su carpeta `prisma/migrations/manual/` ya no existe; los SQL `arquitectura-phase*` tampoco). El esquema vigente son las migraciones Prisma normales (baseline `20261024000000`), y así migró Interiorismo (`20261027140000_interior_budget_tree`: copia datos y elimina tablas viejas). Arquitectura hace lo mismo con una migración Prisma propia que **copia antes de borrar**. Como Arquitectura solo tiene datos de prueba, no hace falta un camino aditivo aparte. `apply-prod-safe-migrations.ts` no se toca.
2. **Versión de Interiorismo a copiar:** el estado actual de la carpeta. Las otras sesiones trabajan en Producción y Contabilidad, no en Interiorismo.
3. **Rutas HTTP viejas de Arquitectura** (`/arquitectura-…/budget/sections*`, `budget/line-items*`, `budget-summaries`, `POST budget/supplier-payments`): se eliminan porque las tablas de secciones/partidas desaparecen. En su lugar, el **controlador propio de Arquitectura** expone rutas nuevas para la hoja en árbol (`/arquitectura-…/budget/rows*`, etc.), atendidas por use cases, repositorios y tablas de Arquitectura. Interiorismo no participa en ninguna petición de Arquitectura: solo se tomó su código como punto de partida para escribir el de Arquitectura. El único consumidor es el frontend de Arquitectura, que se reescribe a la vez.
4. **Otros archivos compartidos que nombran Arquitectura** (`module-config-requests.dto.ts`, `prisma-business-reference.adapter.ts`, `invalidateModuleQueries.ts`, `app/router/index.ts`, conteos en `application-prisma.repository.ts`): **no se tocan**. La copia conserva los nombres y rutas de archivo que usan: `ArquitecturaProjectStageInput` en `domain/repositories/arquitectura-config.repository.ts`, los modelos `arquitecturaProject`, `arquitecturaCatalogMaterial`, `arquitecturaMaterialSupplier`, `arquitecturaSupplierCatalogLink`, y el export `arquitecturaRoutes` en `presentation/router/index.ts`. Si alguno no se puede conservar, se pregunta al usuario.

## 12. Queda a criterio del constructor

Orden fino de tareas, nombres internos que no sean visibles, si la copia se hace con script de renombrado o a mano, y descartar piezas muertas de Interiorismo que no tenga sentido copiar (avisándolo en el resumen).
