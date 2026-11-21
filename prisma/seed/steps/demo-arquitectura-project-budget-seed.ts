import { seedPrueba } from '../data';
import type { SeedDb } from '../types';
import {
  seedArquitecturaBudget,
  type SeedBudgetGroup,
} from './arquitectura-budget-seed.helper';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
const logger = createScriptLogger(
  'Script:demo-arquitectura-project-budget-seed',
);

/** Vivienda unifamiliar (PEN): un grupo por componente de la obra. */
const RESIDENTIAL_GROUPS: SeedBudgetGroup[] = [
  {
    name: 'Estructura y cimentación',
    items: [
      {
        description: 'Excavación, zapatas y sobrecimiento — vivienda 2 niveles',
        unit: 'glb',
        quantity: 1,
        unitPrice: 28500,
        hasIgv: true,
        actualCost: 18500,
        supplierName: 'Cuadrilla albañilería',
      },
      {
        description: 'Columnas y vigas de concreto armado — planta baja',
        unit: 'glb',
        quantity: 1,
        unitPrice: 34200,
        hasIgv: true,
      },
    ],
  },
  {
    name: 'Albañilería y cubiertas',
    items: [
      {
        description: 'Muros confinados ladrillo King Kong 18',
        unit: 'm²',
        quantity: 420,
        unitPrice: 38,
        hasIgv: true,
      },
      {
        description: 'Cubierta plana impermeabilizada + parapetos',
        unit: 'glb',
        quantity: 1,
        unitPrice: 12800,
        hasIgv: true,
      },
    ],
  },
  {
    name: 'Instalaciones',
    items: [
      {
        description: 'Instalación eléctrica BT — tablero y circuitos',
        unit: 'glb',
        quantity: 1,
        unitPrice: 15600,
        hasIgv: true,
      },
    ],
  },
];

/** Ampliación institucional (USD): costos en dólares, como el proyecto. */
const INSTITUTIONAL_GROUPS: SeedBudgetGroup[] = [
  {
    name: 'Ampliación ambulatorio',
    items: [
      {
        description: 'Mampostería y tabiquería drywall — 6 consultorios',
        unit: 'm²',
        quantity: 280,
        unitPrice: 26,
        hasIgv: true,
      },
      {
        description: 'Pisos vinílico sanitario — área atención',
        unit: 'm²',
        quantity: 185,
        unitPrice: 19.5,
        hasIgv: true,
      },
    ],
  },
  {
    name: 'Accesibilidad',
    items: [
      {
        description: 'Rampa y baños accesibles según norma A.120',
        unit: 'glb',
        quantity: 1,
        unitPrice: 6800,
        hasIgv: true,
      },
    ],
  },
];

function withPrueba(groups: SeedBudgetGroup[]): SeedBudgetGroup[] {
  return groups.map((g) => ({
    name: seedPrueba(g.name),
    items: g.items.map((i) => ({
      ...i,
      description: seedPrueba(i.description),
    })),
  }));
}

export async function seedArquitecturaDemoProjectBudgets(
  prisma: SeedDb,
  residentialProjectId: string,
  commercialProjectId: string,
): Promise<void> {
  await seedArquitecturaBudget(
    prisma,
    residentialProjectId,
    withPrueba(RESIDENTIAL_GROUPS),
  );
  await seedArquitecturaBudget(
    prisma,
    commercialProjectId,
    withPrueba(INSTITUTIONAL_GROUPS),
  );
  logger.info(
    { event: 'seed.progress' },
    '   ✅ Presupuestos por proyecto demo arquitectura',
  );
}
