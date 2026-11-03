import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Una cuenta asignada a un pago debe ser de la misma aplicación, estar activa, no
 * eliminada y en la moneda del pago (caja/efectivo admite cualquiera). Si no cambia
 * respecto de la registrada, no se vuelve a validar.
 */
export async function assertUsableCompanyAccount(
  db: Prisma.TransactionClient,
  applicationId: string,
  accountId: unknown,
  options: { currency: string; currentAccountId?: string | null },
): Promise<void> {
  if (typeof accountId !== 'string' || accountId === options.currentAccountId)
    return;
  const account = await db.companyAccount.findFirst({
    where: { id: accountId, applicationId, isActive: true, deletedAt: null },
    select: { kind: true, currency: true },
  });
  if (!account)
    throw new BadRequestException(
      'La cuenta seleccionada no existe, está inactiva o no pertenece a esta aplicación.',
    );
  if (account.kind !== 'CASH' && account.currency !== options.currency)
    throw new BadRequestException(
      `La cuenta seleccionada es en ${account.currency} y el pago es en ${options.currency}.`,
    );
}
