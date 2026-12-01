import {
  formatDateOnly,
  parseDateOnly,
} from '../../../../../shared/domain/utils/peru-date.util';
import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_RATE_NATURE,
  normalizeCurrencyCode,
  parseExchangeRate,
  rateFor,
  rateSideFor,
  type ContabilidadRateNature,
  type ContabilidadRateSide,
} from '../../../domain/utils/contabilidad-multicurrency.util';

export interface ResolvedExchangeRate {
  currencyCode: string;
  /** Fecha pedida. */
  requestedDate: string;
  /** Fecha de la publicación usada (igual o anterior a la pedida). */
  rateDate: string;
  /** true cuando no hubo publicación en la fecha pedida y se usó la última anterior. */
  isFallback: boolean;
  buyRate: number;
  sellRate: number;
  nature: ContabilidadRateNature;
  side: ContabilidadRateSide;
  /** Tipo de cambio aplicable según la naturaleza. */
  rate: number;
}

/**
 * Tipo de cambio para una fecha: el publicado ese día o, si no hubo
 * publicación, el último anterior (criterio SBS). Activos, ventas y cobranzas
 * usan compra; pasivos, compras, pagos e IGV usan venta.
 */
export async function resolveExchangeRate(
  prisma: Pick<PrismaService, 'contabilidadExchangeRate'>,
  applicationId: string,
  currencyCode: string,
  date: string,
  nature: ContabilidadRateNature = CONTABILIDAD_RATE_NATURE.LIABILITY,
): Promise<ResolvedExchangeRate> {
  const code = normalizeCurrencyCode(currencyCode);
  const target = parseDateOnly(date);
  if (Number.isNaN(target.getTime()))
    throw new Error('Fecha del tipo de cambio no válida.');
  const row = await prisma.contabilidadExchangeRate.findFirst({
    where: { applicationId, currencyCode: code, rateDate: { lte: target } },
    orderBy: { rateDate: 'desc' },
  });
  const requestedDate = formatDateOnly(target);
  if (!row) {
    throw new Error(
      `No hay tipo de cambio registrado para ${code} al ${requestedDate.split('-').reverse().join('/')}.`,
    );
  }
  const buyRate = parseExchangeRate(Number(row.buyRate));
  const sellRate = parseExchangeRate(Number(row.sellRate));
  const rateDate = formatDateOnly(row.rateDate);
  return {
    currencyCode: code,
    requestedDate,
    rateDate,
    isFallback: rateDate !== requestedDate,
    buyRate,
    sellRate,
    nature,
    side: rateSideFor(nature),
    rate: rateFor(nature, { buyRate, sellRate }),
  };
}
