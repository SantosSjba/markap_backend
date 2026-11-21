import {
  ARQUITECTURA_APPLICATION_SLUG,
  ARQUITECTURA_DEMO_PROJECT_CODES,
  SAMPLE_ARQUITECTURA_CORPORATE_CLIENT,
  SAMPLE_ARQUITECTURA_RESIDENTIAL_CLIENT,
  seedPrueba,
} from '../data';
import { ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES } from '../data/sample-arquitectura';
import type { SeedDb } from '../types';
import { seedArquitecturaDemoProjectBudgets } from './demo-arquitectura-project-budget-seed';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
const logger = createScriptLogger('Script:demo-arquitectura-projects');

type AdminUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
};

/**
 * Proyectos demo Arquitectura con presupuesto en árbol, documentos, cobros con moneda,
 * actividad e hitos. Uno en soles (residencial) y uno en dólares (institucional).
 */
export async function seedArquitecturaProjects(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
  adminUser: AdminUser,
): Promise<void> {
  const arquitecturaAppId = appIdBySlug[ARQUITECTURA_APPLICATION_SLUG];
  if (!arquitecturaAppId) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  arquitectura app not found — skipping seed arquitectura projects',
    );
    return;
  }

  const residential = await prisma.client.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      clientType: 'RESIDENTIAL',
      documentNumber: SAMPLE_ARQUITECTURA_RESIDENTIAL_CLIENT.documentNumber,
      deletedAt: null,
    },
  });
  const corporate = await prisma.client.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      clientType: 'CORPORATE',
      documentNumber: SAMPLE_ARQUITECTURA_CORPORATE_CLIENT.documentNumber,
      deletedAt: null,
    },
  });

  if (!residential || !corporate) {
    logger.info(
      { event: 'seed.progress' },
      '\n⚠️  Arquitectura clients missing — run seed arquitectura clients first',
    );
    return;
  }

  logger.info(
    { event: 'seed.progress' },
    '\n📐 Creating Arquitectura sample agents & projects...',
  );

  let internalAgent = await prisma.agent.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      type: 'INTERNAL',
      userId: adminUser.id,
    },
  });
  if (!internalAgent) {
    internalAgent = await prisma.agent.create({
      data: {
        applicationId: arquitecturaAppId,
        type: 'INTERNAL',
        userId: adminUser.id,
        fullName: `${adminUser.firstName} ${adminUser.lastName}`,
        email: adminUser.email,
        isActive: true,
      },
    });
    logger.info(
      { event: 'seed.progress' },
      '   ✅ Agente interno arquitectura',
    );
  }

  const designerName = seedPrueba('Valeria Soto Paredes');
  let designer = await prisma.agent.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      type: 'EXTERNAL',
      fullName: designerName,
    },
  });
  if (!designer) {
    designer = await prisma.agent.create({
      data: {
        applicationId: arquitecturaAppId,
        type: 'EXTERNAL',
        fullName: designerName,
        email: 'valeria.soto@estudio-arq-demo.ejemplo.com',
        phone: '987223311',
        isActive: true,
        roles: ['DESIGNER'],
      },
    });
    logger.info({ event: 'seed.progress' }, '   ✅ Diseñadora exterior');
  }

  const architectJrName = seedPrueba('Diego Ríos Montalvo');
  let architectJr = await prisma.agent.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      type: 'EXTERNAL',
      fullName: architectJrName,
    },
  });
  if (!architectJr) {
    architectJr = await prisma.agent.create({
      data: {
        applicationId: arquitecturaAppId,
        type: 'EXTERNAL',
        fullName: architectJrName,
        email: 'diego.rios@arq-jr-demo.ejemplo.com',
        phone: '987334422',
        isActive: true,
        roles: ['ARCHITECT_JR'],
      },
    });
    logger.info({ event: 'seed.progress' }, '   ✅ Arquitecto Jr exterior');
  }

  const architectSrName = seedPrueba('Elena Vargas Quispe');
  let architectSr = await prisma.agent.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      type: 'EXTERNAL',
      fullName: architectSrName,
    },
  });
  if (!architectSr) {
    architectSr = await prisma.agent.create({
      data: {
        applicationId: arquitecturaAppId,
        type: 'EXTERNAL',
        fullName: architectSrName,
        email: 'elena.vargas@arq-sr-demo.ejemplo.com',
        phone: '987445533',
        isActive: true,
        roles: ['ARCHITECT_SR'],
      },
    });
    logger.info({ event: 'seed.progress' }, '   ✅ Arquitecto Sr exterior');
  }

  const supervisorName = seedPrueba('Miguel Ángel Cruz Vega');
  let supervisor = await prisma.agent.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      type: 'EXTERNAL',
      fullName: supervisorName,
    },
  });
  if (!supervisor) {
    supervisor = await prisma.agent.create({
      data: {
        applicationId: arquitecturaAppId,
        type: 'EXTERNAL',
        fullName: supervisorName,
        email: 'miguel.cruz@obra-demo.ejemplo.com',
        phone: '987556644',
        isActive: true,
        roles: ['SUPERVISOR'],
      },
    });
    logger.info(
      { event: 'seed.progress' },
      '   ✅ Supervisor de obra exterior',
    );
  }

  const commercialName = seedPrueba('Andrea Flores Méndez');
  let commercial = await prisma.agent.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      type: 'EXTERNAL',
      fullName: commercialName,
    },
  });
  if (!commercial) {
    commercial = await prisma.agent.create({
      data: {
        applicationId: arquitecturaAppId,
        type: 'EXTERNAL',
        fullName: commercialName,
        email: 'andrea.flores@comercial-arq-demo.ejemplo.com',
        phone: '987667755',
        isActive: true,
        roles: ['COMMERCIAL'],
      },
    });
    logger.info({ event: 'seed.progress' }, '   ✅ Asesora comercial exterior');
  }

  const findDistrictId = async (name: string): Promise<string | null> => {
    const district = await prisma.district.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    return district?.id ?? null;
  };

  const codeResidential = ARQUITECTURA_DEMO_PROJECT_CODES.residential;
  let projResidential = await prisma.arquitecturaProject.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      OR: [
        { code: codeResidential },
        { legacyCode: ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES.residential },
        { code: ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES.residential },
      ],
      deletedAt: null,
    },
  });

  if (!projResidential) {
    projResidential = await prisma.arquitecturaProject.create({
      data: {
        applicationId: arquitecturaAppId,
        code: codeResidential,
        name: seedPrueba('Vivienda unifamiliar — La Molina'),
        clientId: residential.id,
        projectType: 'RESIDENTIAL',
        status: 'IN_PROGRESS',
        addressLine: 'Calle Los Sauces 245, Urb. La Molina Vieja',
        city: 'Lima',
        districtId: await findDistrictId('La Molina'),
        currency: 'PEN',
        interventionLevel: 'II',
        executionTimeNote: '120 DÍAS HÁBILES',
        areaSqm: 220,
        levelsCount: 2,
        environmentsNote:
          'Sala, comedor, cocina, 3 dormitorios, 2.5 baños, terraza y cochera.',
        startDate: new Date('2026-02-15'),
        estimatedEndDate: new Date('2026-10-30'),
        designerAgentId: designer.id,
        architectJrAgentId: architectJr.id,
        architectSrAgentId: architectSr.id,
        supervisorAgentId: supervisor.id,
        commercialAgentId: commercial.id,
        estimatedBudget: 385000,
        projectedCost: 328000,
        expectedMargin: 14.8,
        progressPct: 38,
        documents: {
          create: [
            {
              docType: 'PLANO',
              title: seedPrueba('Planta arquitectónica — revisión C'),
              fileUrl: null,
            },
            {
              docType: 'MEMORIA_DESCRIPTIVA',
              title: seedPrueba('Memoria descriptiva estructural'),
              fileUrl: null,
            },
          ],
        },
        payments: {
          create: [
            {
              paidAt: new Date('2026-02-20'),
              amount: 45000,
              concept: seedPrueba('Anticipo anteproyecto y expediente'),
              paymentType: 'ABONO',
              currency: 'PEN',
              status: 'PAID',
            },
            {
              paidAt: new Date('2026-04-10'),
              amount: 62000,
              concept: seedPrueba('Cuota inicio de obra'),
              paymentType: 'ABONO',
              currency: 'PEN',
              status: 'PAID',
            },
          ],
        },
        activities: {
          create: [
            {
              activityType: 'NOTE',
              title: seedPrueba('Reunión de arranque con el cliente'),
              description: seedPrueba(
                'Se acordó el programa de ambientes y el nivel de intervención.',
              ),
              occurredAt: new Date('2026-02-16T10:00:00Z'),
            },
            {
              activityType: 'STATUS_CHANGE',
              title: seedPrueba('Estado: Aprobación → Obra'),
              description: seedPrueba('Licencia de edificación aprobada.'),
              occurredAt: new Date('2026-03-10T15:30:00Z'),
            },
          ],
        },
        milestones: {
          create: [
            {
              title: seedPrueba('Excavación y cimentación'),
              plannedDate: new Date('2026-03-15'),
              completedAt: new Date('2026-03-18'),
            },
            {
              title: seedPrueba('Estructura primer nivel'),
              plannedDate: new Date('2026-06-01'),
              completedAt: null,
            },
          ],
        },
      },
    });
    logger.info(
      { event: 'seed.progress' },
      `   ✅ Proyecto "${projResidential.name}"`,
    );
  } else {
    logger.info(
      { event: 'seed.progress' },
      '   ✓ Proyecto residencial demo ya existe',
    );
  }

  const codeCommercial = ARQUITECTURA_DEMO_PROJECT_CODES.commercial;
  let projCommercial = await prisma.arquitecturaProject.findFirst({
    where: {
      applicationId: arquitecturaAppId,
      OR: [
        { code: codeCommercial },
        { legacyCode: ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES.commercial },
        { code: ARQUITECTURA_DEMO_PROJECT_LEGACY_CODES.commercial },
      ],
      deletedAt: null,
    },
  });

  if (!projCommercial) {
    projCommercial = await prisma.arquitecturaProject.create({
      data: {
        applicationId: arquitecturaAppId,
        code: codeCommercial,
        name: seedPrueba('Ampliación ambulatorio — San Isidro'),
        clientId: corporate.id,
        projectType: 'INSTITUTIONAL',
        status: 'QUOTE',
        addressLine: 'Av. República de Panamá 3520',
        city: 'Lima',
        districtId: await findDistrictId('San Isidro'),
        currency: 'USD',
        exchangeRate: 3.75,
        interventionLevel: 'I',
        areaSqm: 480,
        levelsCount: 1,
        environmentsNote:
          '6 consultorios, sala de espera, recepción y baños accesibles.',
        startDate: new Date('2026-07-01'),
        estimatedEndDate: new Date('2026-12-15'),
        designerAgentId: designer.id,
        architectJrAgentId: architectJr.id,
        architectSrAgentId: architectSr.id,
        supervisorAgentId: internalAgent.id,
        commercialAgentId: commercial.id,
        estimatedBudget: 140000,
        projectedCost: 119500,
        expectedMargin: 14.6,
        progressPct: 12,
        documents: {
          create: [
            {
              docType: 'CONTRATO',
              title: seedPrueba('Borrador contrato de servicios profesionales'),
              fileUrl: null,
            },
          ],
        },
        payments: {
          create: [
            {
              paidAt: new Date('2026-06-05'),
              amount: 9500,
              concept: seedPrueba('Honorarios fase anteproyecto'),
              paymentType: 'ABONO',
              currency: 'USD',
              exchangeRate: 3.72,
              status: 'PAID',
            },
          ],
        },
        activities: {
          create: [
            {
              activityType: 'MEETING',
              title: seedPrueba('Presentación de anteproyecto a gerencia'),
              description: seedPrueba(
                'Se revisó la distribución de consultorios y el flujo de pacientes.',
              ),
              occurredAt: new Date('2026-06-12T14:00:00Z'),
            },
          ],
        },
        milestones: {
          create: [
            {
              title: seedPrueba('Entrega cotización definitiva'),
              plannedDate: new Date('2026-07-10'),
              completedAt: null,
            },
          ],
        },
      },
    });
    logger.info(
      { event: 'seed.progress' },
      `   ✅ Proyecto "${projCommercial.name}"`,
    );
  } else {
    logger.info(
      { event: 'seed.progress' },
      '   ✓ Proyecto institucional demo ya existe',
    );
  }

  await seedArquitecturaDemoProjectBudgets(
    prisma,
    projResidential!.id,
    projCommercial!.id,
  );

  const projectCount = await prisma.arquitecturaProject.count({
    where: { applicationId: arquitecturaAppId },
  });
  await prisma.arquitecturaNumberingSeries.updateMany({
    where: {
      applicationId: arquitecturaAppId,
      seriesKey: 'ARQUITECTURA_PROJECT',
    },
    data: { lastNumber: projectCount },
  });
}
