import type { SeedDb } from '../types';
import { seedProduccionConfig } from './demo-produccion-config';
import { seedProduccionClients } from './demo-produccion-clients';
import { seedProduccionFurniture } from './demo-produccion-furniture';
import { seedProduccionCosts } from './demo-produccion-costs';
import { seedProduccionInventory } from './demo-produccion-inventory';
import { seedProduccionPurchases } from './demo-produccion-purchases';
import { seedProduccionWorkOrders } from './demo-produccion-work-orders';
import { seedProduccionSales } from './demo-produccion-sales';
import { createScriptLogger } from '../../../src/shared/infrastructure/logging/script-logger';
const logger = createScriptLogger('Script:demo-produccion');

type AdminUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
};

/**
 * Datos demo del módulo Producción.
 * Orden: config → clientes → inventario → costos → catálogo (BOM vinculada) → compras → ventas → OT.
 */
export async function seedDemoProduccion(
  prisma: SeedDb,
  appIdBySlug: Record<string, string>,
  adminUser: AdminUser,
): Promise<void> {
  logger.info({ event: 'seed.progress' }, '\n🏭 Demo Producción de muebles...');
  await seedProduccionConfig(prisma, appIdBySlug);
  await seedProduccionClients(prisma, appIdBySlug, adminUser);
  await seedProduccionInventory(prisma, appIdBySlug);
  await seedProduccionCosts(prisma, appIdBySlug);
  await seedProduccionFurniture(prisma, appIdBySlug);
  await seedProduccionPurchases(prisma, appIdBySlug);
  await seedProduccionSales(prisma, appIdBySlug);
  await seedProduccionWorkOrders(prisma, appIdBySlug);
  logger.info({ event: 'seed.progress' }, '   ✅ Demo Producción completado');
}
