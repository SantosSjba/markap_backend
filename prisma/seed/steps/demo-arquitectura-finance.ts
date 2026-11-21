import { Prisma } from '@prisma/client';
import {
  ARQUITECTURA_APPLICATION_SLUG,
  ARQUITECTURA_DEMO_PROJECT_CODES,
  seedPrueba,
} from '../data';
import { ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES } from '../data/sample-arquitectura';
import type { SeedDb } from '../types';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
const logger = createScriptLogger('Script:demo-arquitectura-finance');

/**
 * Programación de cobranzas y pagos demo (proyecto residencial).
 */
export async function seedArquitecturaFinance(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
): Promise<void> {
  const arquitecturaAppId = appIdBySlug[ARQUITECTURA_APPLICATION_SLUG];
  if (!arquitecturaAppId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  arquitectura app not found — skipping finance seed',
    );
    return;
  }

  const proj = await prisma.arquitecturaProject.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      OR: [
        { code: ARQUITECTURA_DEMO_PROJECT_CODES.residential },
        { legacyCode: ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES.residential },
        { code: ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES.residential },
      ],
      deletedAt: null,
    },
  });
  if (!proj) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  Proyecto demo residencial no encontrado — omitiendo finanzas',
    );
    return;
  }

  const nSch = await prisma.arquitecturaFinanceIncomeSchedule.count({
    where: { projectId: proj.id },
  });
  if (nSch > 0) {
    logger.info(
      { event: 'seed.progress' },
      '\n💰 Finanzas arquitectura demo ya existe — omitiendo',
    );
    return;
  }

  logger.info(
    { event: 'seed.progress' },
    '\n💰 Sembrando finanzas arquitectura (adelantos, cuotas, pagos)…',
  );

  const adv = await prisma.arquitecturaFinanceIncomeSchedule.create({
    data: {
      projectId: proj.id,
      kind: 'ADVANCE',
      dueDate: new Date('2026-02-25'),
      amount: new Prisma.Decimal('45000'),
      concept: seedPrueba('Adelanto 15% — firma de contrato'),
      sortOrder: 0,
      status: 'PENDING',
    },
  });

  const q1 = await prisma.arquitecturaFinanceIncomeSchedule.create({
    data: {
      projectId: proj.id,
      kind: 'INSTALLMENT',
      dueDate: new Date('2026-04-15'),
      amount: new Prisma.Decimal('62000'),
      concept: seedPrueba('Cuota 1 — inicio de obra'),
      sortOrder: 1,
      status: 'PENDING',
    },
  });

  await prisma.arquitecturaFinanceIncomeSchedule.create({
    data: {
      projectId: proj.id,
      kind: 'INSTALLMENT',
      dueDate: new Date('2026-06-15'),
      amount: new Prisma.Decimal('75000'),
      concept: seedPrueba('Cuota 2 — estructura primer nivel'),
      sortOrder: 2,
      status: 'PENDING',
    },
  });

  await prisma.arquitecturaProjectPayment.create({
    data: {
      projectId: proj.id,
      paidAt: new Date('2026-02-20T10:00:00.000Z'),
      amount: new Prisma.Decimal('45000'),
      concept: seedPrueba('Transferencia — adelanto 15%'),
      paymentType: 'ABONO',
      currency: 'PEN',
      status: 'PAID',
      scheduleItemId: adv.id,
    },
  });

  await prisma.arquitecturaFinanceIncomeSchedule.update({
    where: { id: adv.id },
    data: { status: 'PAID' },
  });

  await prisma.arquitecturaProjectPayment.create({
    data: {
      projectId: proj.id,
      paidAt: new Date('2026-04-10T09:30:00.000Z'),
      amount: new Prisma.Decimal('62000'),
      concept: seedPrueba('Transferencia — cuota 1'),
      paymentType: 'ABONO',
      currency: 'PEN',
      status: 'PAID',
      scheduleItemId: q1.id,
    },
  });

  await prisma.arquitecturaFinanceIncomeSchedule.update({
    where: { id: q1.id },
    data: { status: 'PAID' },
  });

  await prisma.arquitecturaProjectPayment.create({
    data: {
      projectId: proj.id,
      paidAt: new Date('2026-04-28T14:00:00.000Z'),
      amount: new Prisma.Decimal('8500'),
      concept: seedPrueba('Factura extra — variación ventanal'),
      paymentType: 'OTHER',
      currency: 'PEN',
      status: 'PAID',
      scheduleItemId: null,
    },
  });

  logger.info(
    { event: 'seed.progress' },
    '   ✅ Finanzas arquitectura demo lista',
  );
}
