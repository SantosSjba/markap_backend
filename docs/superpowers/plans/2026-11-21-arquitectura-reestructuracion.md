# Reestructuración Arquitectura (HITO) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rehacer el módulo Arquitectura (back y front) como copia independiente del Interiorismo actual, con tablas, lógica y pantallas propias y las diferencias de HITO.

**Architecture:** Un script de copia con renombrado (`Interior*`/`interiorismo` → `Arquitectura*`/`arquitectura`) genera el módulo nuevo desde Interiorismo; luego se ajustan modelos/migración, diferencias de negocio, pantallas y registros. Nada en `modules/arquitectura` importa de `modules/interiorismo` (front ni back); solo se usa `shared`.

**Tech Stack:** NestJS + Prisma 7 + Jest (back), Vue 3 + TanStack Query + Tailwind/TailAdmin, runner `tests/run.mjs` (front).

**Spec:** `markap_backend/docs/superpowers/specs/2026-11-21-arquitectura-reestructuracion-design.md`

## Global Constraints

- **Nunca** `git add` / `commit` / `push` (no hay git; el usuario versiona).
- Editar solo: `markap_frontend/src/modules/arquitectura/**`, `markap_backend/src/modules/arquitectura/**`, `markap_backend/prisma/models/arquitectura-*.prisma`, seeds/scripts con nombre `arquitectura`, docs propios, y las **líneas de Arquitectura** de: `markap_frontend/src/app/providers/repositories.ts`, `markap_backend/src/shared/infrastructure/database/prisma/helpers/project-budget-query.helper.ts`, `markap_backend/prisma/models/geography.prisma`, `markap_frontend/tests/run.mjs`, `markap_frontend/tests/contracts/routes.json`, `markap_backend/test/contracts/http-routes.json`, `markap_backend/package.json`, carpeta nueva de migración. Cualquier otro archivo → preguntar al usuario.
- Archivos compartidos que **no** se tocan y cuyos contratos se conservan: `ArquitecturaProjectStageInput` exportado desde `src/modules/arquitectura/domain/repositories/arquitectura-config.repository.ts`; modelos Prisma `ArquitecturaProject`, `ArquitecturaCatalogMaterial`, `ArquitecturaMaterialSupplier`, `ArquitecturaSupplierCatalogLink`; relaciones con nombre `ArquitecturaProject{Designer,ArchitectJr,ArchitectSr,Supervisor,Commercial}`, `ArquitecturaCalendarAgent`, `ArquitecturaProjectDocumentArchivo`, `ArquitecturaExecutionEvidenceArchivo`; export `arquitecturaRoutes` en `markap_frontend/src/modules/arquitectura/presentation/router/index.ts`; funciones exportadas de `prisma/seed/steps/demo-arquitectura-*.ts` (las importan `seed/steps/index.ts` y `seed.ts`).
- Monedas `PEN | USD | EUR`; nunca se suman monedas distintas. Textos en español (Perú), `es-PE`.
- UI: solo componentes de `shared` (TailAdmin) y colores Markap.
- Etapas: códigos `DESIGN, QUOTE, APPROVED, IN_PROGRESS, FINISHED, CANCELLED`; etiquetas Anteproyecto / Cotización / Aprobación / Obra / Finalizado / Cancelado.
- Tipos de proyecto: `RESIDENTIAL` Residencial (abrev. `RESIDENCIAL`), `COMMERCIAL` Comercial (`COMERCIAL`), `INSTITUTIONAL` Institucional (`INSTITUCIONAL`), `MIXED_USE` Uso mixto (`MIXTO`), `URBAN` Urbano (`URBANO`).
- Tipos de documento: `CONTRATO, PLANO, RENDER, MEMORIA_DESCRIPTIVA, FACTURA, ACTA` (Contrato, Plano, Render, Memoria descriptiva, Factura, Acta).
- «Cronograma» en vez de «Calendario» (menú, título, ruta `/arquitectura/cronograma`). PDF/Excel: «Markap Homes · Arquitectura».
- Si `pnpm typecheck`/tests fallan en archivos de otros módulos, es trabajo de otra sesión: se anota y no se corrige.
- Base local `127.0.0.1:55433`: **avisar al usuario antes** de `prisma migrate`/`db push`/seeds.

## Review Focus

- Restos de Interiorismo tras el renombrado (textos «interior», «diseño interior», slug `interiorismo`, query keys, rutas HTTP `/interiorismo-*`) → el test de independencia (Tasks 1.1 y 2.1) falla si quedan imports o URLs de Interiorismo; la búsqueda de textos va en Task 3.1.
- Proyecto de tipo de dos palabras (Uso mixto) → código `PROYECTO-2026-MIXTO-…` (Task 3.1, test).
- Partidas migradas con adjuntos → el id de la fila nueva = id de la partida vieja (Task 1.2, consultas de verificación).
- Documentos `RENDER` existentes → siguen siendo `RENDER` (no se aplica la normalización de Interiorismo a `RENDERIZADO`) (Task 3.1).
- Ruta vieja guardada en favoritos (`/arquitectura/presupuestos/:id`, `/arquitectura/proyectos/en-ejecucion`, `/arquitectura/documentos/planos`) → redirige al lugar nuevo (Task 2.2, contrato de rutas).

---

## Fase 0 — Respaldo y script de copia

### Task 0.1: Respaldo + copia mecánica

**Files:**
- Create: `backups/arquitectura-2026-11-21/` con copia de `markap_backend/src/modules/arquitectura`, `markap_backend/prisma/models/arquitectura-*.prisma`, `markap_backend/prisma/seed/steps/demo-arquitectura-*.ts`, `markap_backend/prisma/seed/data/sample-arquitectura.ts`, `markap_frontend/src/modules/arquitectura`, y `markap_backend/prisma/models` completo (para el diff de esquema de Task 1.2).
- Create (scratchpad, no va al repo): `copy-arquitectura.mjs`.

- [ ] **Step 1:** Respaldo con `cp -R` y verificación de conteo de archivos igual.
- [ ] **Step 2:** Script de copia. Reglas de contenido y de nombre de archivo, en este orden: `INTERIORISMO→ARQUITECTURA`, `Interiorismo→Arquitectura`, `interiorismo→arquitectura`, `INTERIOR→ARQUITECTURA`, `Interior→Arquitectura`, `interior→arquitectura`. Fuentes → destinos:
  - `markap_backend/src/modules/interiorismo/**` → `markap_backend/src/modules/arquitectura/**` (se borra el contenido previo del destino; está en el respaldo).
  - `markap_backend/prisma/models/interiorismo-*.prisma` → `arquitectura-*.prisma` (sobrescribe).
  - `markap_frontend/src/modules/interiorismo/**` → `markap_frontend/src/modules/arquitectura/**` (se borra el destino previo); la carpeta `features/calendario` pasa a `features/cronograma`.
  - `markap_backend/test/fixtures/interior-budget-excel.json` → `arquitectura-budget-excel.json`.
  - `markap_frontend/tests/{budget-sheet,budget-catalog,project-code}.test.ts` → `tests/arquitectura-{…}.test.ts`.
- [ ] **Step 3:** `grep -rniE "interior" ` en los destinos: el resultado debe ser vacío salvo textos de UI (se arreglan en Fase 3). Anotar la lista en el resumen de la tarea.

---

## Fase 1 — Backend

### Task 1.1: Modelos, relaciones compartidas y prueba de independencia

**Files:**
- Modify: `markap_backend/prisma/models/arquitectura-*.prisma` (copiados)
- Modify: `markap_backend/prisma/models/geography.prisma` (agregar `arquitecturaProjects ArquitecturaProject[]` en `District`)
- Create: `markap_backend/src/modules/arquitectura/arquitectura-independence.spec.ts`

- [ ] **Step 1: Test que falla** — `arquitectura-independence.spec.ts`: recorre `src/modules/arquitectura/**/*.ts` y `expect(offenders).toEqual([])` donde offender = archivo con `from '…interiorismo…'` o `'/interiorismo-'` o `'interiorismo'` como slug.
- [ ] **Step 2:** Ajustes de modelos: la relación del calendario con `Agent` lleva nombre `@relation("ArquitecturaCalendarAgent", …)`; los nombres de relación compartidos listados en Global Constraints deben coincidir con los de `agents.prisma`, `gen-archivo.prisma`, `clients.prisma`, `applications.prisma` (ninguno de esos archivos se edita). Comentarios de tipos de proyecto/documentos con las listas de Arquitectura.
- [ ] **Step 3:** `pnpm prisma validate` y `pnpm prisma:generate` → OK.

### Task 1.2: Migración con copia de datos

**Files:**
- Create: `markap_backend/prisma/migrations/20261121120000_arquitectura_restructure/migration.sql`

- [ ] **Step 1:** Generar el DDL sin base: `pnpm prisma migrate diff --from-schema <respaldo>/models --to-schema prisma --script` (adaptar a la sintaxis de Prisma 7 del proyecto) y quedarse solo con lo de tablas `arquitectura_*` y la FK a `districts`. Si aparecen cambios de otros módulos (trabajo de otra sesión), **no** se incluyen.
- [ ] **Step 2:** Escribir el SQL a mano siguiendo `20261027120000_…`, `20261027140000_interior_budget_tree`, `20261027160000_…`, `20261027180000_…` con tablas `arquitectura_*`: columnas nuevas de `arquitectura_projects` (`district_id`, `legacy_code`, `default_overhead_pct`, `exchange_rate`), tablas `arquitectura_project_budgets` / `_budget_rows` / `_budget_row_payments` (nombres exactos del `@@map` copiado), `arquitectura_project_activities`, `arquitectura_project_materials` si el modelo copiado lo tiene; `currency`/`exchange_rate` en cobros (relleno = moneda del proyecto); `currency` y `description` en catálogo; `currency` en compras; **copia** sección→GROUP y partida→ITEM conservando ids (`budgeted_cost`→`direct_cost`, `actual_purchase_cost`→`actual_cost`), abonos→abonos, un presupuesto v1 activo `PER_LINE` por proyecto con secciones; luego `DROP` de `arquitectura_project_sections`, `arquitectura_project_line_items`, `arquitectura_line_item_supplier_payments`. **Sin** el `UPDATE … RENDER → RENDERIZADO`.
- [ ] **Step 3:** Revisión estática: cada `INSERT … SELECT` usa columnas que existen en el baseline + migraciones previas (consultar `prisma/migrations/20261024000000_baseline/migration.sql`). La ejecución contra la base queda para Fase 4.

### Task 1.3: Dominio y tests

**Files:** `src/modules/arquitectura/domain/**` (copiado): `budget/budget-sheet.calculator(.spec).ts`, `budget/project-settlement.calculator(.spec).ts`, `reports/report-money.ts`, `utils/arquitectura-project-code.util(.spec).ts`, `constants/arquitectura-project-stages.constants.ts`.

**Interfaces:**
- Produces: `ARQUITECTURA_PROJECT_TYPES` = `[{ code: 'RESIDENTIAL', label: 'Residencial', codeAbbrev: 'RESIDENCIAL' }, …]` (const en `domain/constants/arquitectura-project-types.constants.ts`); `ARQUITECTURA_DOCUMENT_TYPES` con los 6 códigos; `buildArquitecturaProjectCode(parts: { year: number; typeCode?: string | null; district?: string | null; clientSurname?: string | null }, usedCodes: readonly string[]): string` (el `<TIPO>` sale de `codeAbbrev`).
- Conserva: `ArquitecturaProjectStageInput` en `domain/repositories/arquitectura-config.repository.ts`.

- [ ] **Step 1: Tests** (en el spec del util): `buildArquitecturaProjectCode({ year: 2026, typeCode: 'MIXED_USE', district: 'Cayma', clientSurname: 'Torres' }, []) === 'PROYECTO-2026-MIXTO-CAYMA-TORRES'`; con `usedCodes: ['PROYECTO-2026-MIXTO-CAYMA-TORRES']` → `…-TORRES-2`; `typeCode: 'RESIDENTIAL'` → `PROYECTO-2026-RESIDENCIAL-…`.
- [ ] **Step 2:** Etapas con etiquetas de Arquitectura (Global Constraints). Calculadoras sin cambios de lógica; sus specs usan `test/fixtures/arquitectura-budget-excel.json`.
- [ ] **Step 3:** `pnpm test -- src/modules/arquitectura` → todo PASS (incluye los totales Markap Spaces 38,684.40 y PRIZE 256,608.02 / 310,495.70).

### Task 1.4: Aplicación, persistencia, presentación y helper compartido

**Files:** resto de `src/modules/arquitectura/**`; Modify `src/shared/infrastructure/database/prisma/helpers/project-budget-query.helper.ts`; Modify `test/contracts/http-routes.json`.

- [ ] **Step 1:** DTOs validan `projectType` contra `ARQUITECTURA_PROJECT_TYPES` y `docType` contra `ARQUITECTURA_DOCUMENT_TYPES`; slug `'arquitectura'` en guards/use cases; controladores `/arquitectura-*`.
- [ ] **Step 2:** Render HTML/PDF y Excel: «Markap Homes · Arquitectura».
- [ ] **Step 3:** Helper compartido: quitar las funciones `getArquitecturaProjectBudgetPriceTotal` / `sumArquitecturaProjectBudgetPriceTotals` y su tipo (el módulo ya usa su `arquitectura-budget-total.helper.ts` copiado). Si el archivo queda vacío, borrarlo. Verificar con `grep -rn "project-budget-query.helper" src` que nadie más lo importa.
- [ ] **Step 4:** `arquitectura.module.ts` registra los mismos providers que `interiorismo.module.ts` con nombres de Arquitectura; `src/composition/api.module.ts` ya importa `ArquitecturaModule` (no se edita: conservar el nombre de clase y la ruta del archivo).
- [ ] **Step 5:** Contrato HTTP: regenerar solo las entradas `arquitectura` de `test/contracts/http-routes.json` (script que filtra por prefijo `/arquitectura-` y deja intactas las demás). `pnpm test -- http-contract` → PASS.
- [ ] **Step 6:** `pnpm typecheck` y `pnpm build` → sin errores en `src/modules/arquitectura` ni en el helper; `pnpm test -- arquitectura` → PASS.

### Task 1.5: Script de códigos y seeds

**Files:** Create `prisma/scripts/migrate-arquitectura-project-codes.ts` (copia del de Interiorismo), Modify `package.json` (agregar `"prisma:migrate:arquitectura-project-codes"`), rewrite `prisma/seed/steps/demo-arquitectura-*.ts` y `prisma/seed/data/sample-arquitectura.ts` conservando los nombres de funciones exportadas.

- [ ] **Step 1:** Script idempotente: recodifica proyectos cuyo código no empieza con `PROYECTO-`, guarda el anterior en `legacyCode`, usa `buildArquitecturaProjectCode`.
- [ ] **Step 2:** Seeds al modelo nuevo (presupuesto en árbol con grupos e ítems, un proyecto en USD, cobros con moneda, tipos y documentos de Arquitectura). Basarse en los seeds de Interiorismo para la forma; datos propios de Arquitectura.
- [ ] **Step 3:** `pnpm typecheck` → sin errores en seeds/scripts de Arquitectura.

---

## Fase 2 — Frontend

### Task 2.1: Módulo compilando + registros + independencia

**Files:** `markap_frontend/src/modules/arquitectura/**` (copiado); Modify `src/app/providers/repositories.ts` (solo bloque Arquitectura); Create `tests/arquitectura-independence.test.ts`; Modify `tests/run.mjs`.

- [ ] **Step 1: Test que falla** — `tests/arquitectura-independence.test.ts`: con `import.meta.glob('../src/modules/arquitectura/**/*.{ts,vue}', { query: '?raw', eager: true })` afirma que ningún archivo contiene `@modules/interiorismo`, `'/interiorismo-` ni `INTERIORISMO_APP_SLUG`. Registrar en `run.mjs` junto a los 3 tests copiados (`arquitectura-budget-sheet`, `arquitectura-budget-catalog`, `arquitectura-project-code`).
- [ ] **Step 2:** `repositories.ts`: reemplazar el bloque de imports/`provideService` de Arquitectura por los puertos copiados (incluye Equipo, Cronograma, Finanzas, Reportes, etc.; sin Presupuestos). No tocar líneas de otros módulos; leer el archivo justo antes de editar.
- [ ] **Step 3:** `config/app.constants.ts` con `ARQUITECTURA_APP_SLUG = 'arquitectura'`; repositorios HTTP con `/arquitectura-*`; query keys con `arquitectura`.
- [ ] **Step 4:** `pnpm check:architecture && pnpm typecheck && pnpm test` → sin errores propios (salvo `routes.test`, que se cierra en 2.2).

### Task 2.2: Menú, rutas y redirecciones

**Files:** `config/menu.ts`, `config/routes.constants.ts`, `presentation/router/index.ts`, routers de features; Modify `tests/contracts/routes.json` (solo entradas `/arquitectura`).

- [ ] **Step 1:** Menú: Dashboard · Clientes (Listado / Nuevo) · Catálogo y proveedores (Materiales y productos / Proveedores) · Equipo · Proyectos (Listado / Nuevo) · Cronograma · Documentos · Reportes · Configuración.
- [ ] **Step 2:** Rutas `arquitectura-*` copiadas; `calendario` → `cronograma` (nombre `arquitectura-cronograma`).
- [ ] **Step 3:** Redirects: `/arquitectura/presupuestos` y `/arquitectura/presupuestos/nuevo` → proyectos `?status=QUOTE`; `/arquitectura/presupuestos/:projectId` → ficha `?tab=presupuesto`; `/arquitectura/proyectos/en-ejecucion`, `/arquitectura/ejecucion` → proyectos `?status=IN_PROGRESS`; `/arquitectura/ejecucion/:id` → ficha `?tab=ejecucion`; `/arquitectura/documentos/:tipo` → `/arquitectura/documentos?type=<CÓDIGO>`; `/arquitectura/materiales` → catálogo. `/arquitectura/calendario` → cronograma.
- [ ] **Step 4:** Regenerar entradas `/arquitectura` de `routes.json` (script que reemplaza solo esas). `pnpm verify` → OK (o fallas ajenas anotadas).

---

## Fase 3 — Identidad de Arquitectura

### Task 3.1: Diferencias de negocio y textos

**Files:** constantes/labels del front (`proyectos/presentation/labels.ts`, `project-stages.constants.ts`, `documentos/…`, `domain/project-code.ts`), y tests copiados.

- [ ] **Step 1: Test** en `tests/arquitectura-project-code.test.ts`: `buildArquitecturaProjectCode({ year: 2026, typeCode: 'MIXED_USE', district: ' San-Isidro ', clientSurname: 'pérez' }) === 'PROYECTO-2026-MIXTO-SAN ISIDRO-PÉREZ'`; solo año → `'PROYECTO-2026'`.
- [ ] **Step 2:** Tipos de proyecto, documentos (`RENDER` como «Render»), etapas, «Cronograma», títulos y subtítulos («proyecto de arquitectura»), Flujo del negocio de Configuración, PDF/Excel; ajustar textos que el renombrado dejó raros (`grep -rni "arquitectura" | grep -i "diseño\|interior"`). Columnas del presupuesto: sin cambios.
- [ ] **Step 3:** `pnpm verify` (front) y `pnpm test -- arquitectura` + `pnpm build` (back) → OK.

---

## Fase 4 — Base de datos y navegador (requiere al usuario)

### Task 4.1: Aplicar y verificar

- [ ] **Step 1:** Pedir al usuario que levante la base y **avisar** antes de `pnpm prisma migrate deploy` (o `migrate dev` si el usuario lo prefiere).
- [ ] **Step 2:** Antes de migrar, contar `arquitectura_project_sections`, `_line_items`, `_line_item_supplier_payments` y Σ `budgeted_cost` por proyecto; después, contar GROUP/ITEM/abonos y Σ `direct_cost`: deben coincidir.
- [ ] **Step 3:** `pnpm prisma:migrate:arquitectura-project-codes`; seeds de Arquitectura solo si el usuario lo aprueba.
- [ ] **Step 4:** Navegador (`/arquitectura`): Dashboard, Clientes (alta en modal), Equipo, Catálogo/Proveedores, Proyectos (alta con preview de código, listado con filtros), ficha y sus 7 pestañas, hoja de presupuesto (crear grupo/ítem, indentar, importar Excel, exportar, PDF), Compras (abono), Liquidación (cobro USD), Ejecución (tarea, hito), Documentos (subir, filtrar por Memoria descriptiva), Cronograma, Reportes (5 pestañas, export), Configuración, y redirects de Review Focus. Interiorismo abre igual que antes.
- [ ] **Step 5:** Resumen al usuario (hecho / pendiente) y nota en la carpeta compartida de sesiones.
