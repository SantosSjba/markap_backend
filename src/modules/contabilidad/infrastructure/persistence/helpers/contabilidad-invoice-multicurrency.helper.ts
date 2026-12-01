import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { parsePenAmount } from '../../../domain/utils/contabilidad-journal-amounts';
import {
  CONTABILIDAD_RATE_NATURE,
  convertForeignToPen,
  FUNCTIONAL_CURRENCY,
  normalizeCurrencyCode,
  parseExchangeRate,
  type ContabilidadRateNature,
} from '../../../domain/utils/contabilidad-multicurrency.util';
import { resolveExchangeRate } from './contabilidad-exchange-rate.resolver';

export interface InvoiceMulticurrencyInput {
  currencyCode?: string | null;
  exchangeRate?: number | string | null;
  foreignTaxableBase?: number | string | null;
  taxableBase: number | string;
  issueDate: string;
}

export interface InvoiceMulticurrencyResult {
  currencyCode: string;
  /** TC del comprobante (3 decimales) o null si es PEN. */
  exchangeRate: number | null;
  /** Base en la moneda del comprobante (PEN: igual a la base). */
  documentTaxableBase: number;
}

type RatePrisma = Pick<PrismaService, 'contabilidadExchangeRate'>;

/**
 * TC del día para una moneda: el indicado por el usuario o el publicado (SBS)
 * a la fecha o, si no hubo publicación, el último anterior, según la naturaleza
 * (compra para ventas/cobros/activos, venta para compras/pagos/pasivos).
 */
export async function resolveDayExchangeRate(
  prisma: RatePrisma,
  applicationId: string,
  currencyCode: string,
  date: string,
  nature: ContabilidadRateNature,
  override?: number | string | null,
): Promise<number> {
  const manual = parseExchangeRate(override);
  if (Number.isFinite(manual)) return manual;
  const resolved = await resolveExchangeRate(
    prisma,
    applicationId,
    currencyCode,
    date,
    nature,
  );
  return resolved.rate;
}

/**
 * Moneda y TC de un comprobante. Ventas usan TC compra (SALE) y compras TC
 * venta (PURCHASE); sin publicación ese día se usa la última anterior.
 */
export async function resolveInvoiceCurrency(
  prisma: RatePrisma,
  applicationId: string,
  input: InvoiceMulticurrencyInput,
  nature: ContabilidadRateNature,
): Promise<InvoiceMulticurrencyResult> {
  const currencyCode = normalizeCurrencyCode(input.currencyCode);
  if (currencyCode === FUNCTIONAL_CURRENCY) {
    const base = parsePenAmount(input.taxableBase);
    if (Number.isNaN(base) || base <= 0)
      throw new Error('Base imponible no válida');
    return { currencyCode, exchangeRate: null, documentTaxableBase: base };
  }
  const foreignBase = parsePenAmount(
    input.foreignTaxableBase != null && input.foreignTaxableBase !== ''
      ? input.foreignTaxableBase
      : input.taxableBase,
  );
  if (Number.isNaN(foreignBase) || foreignBase <= 0)
    throw new Error('Base imponible en moneda extranjera no válida');
  const exchangeRate = await resolveDayExchangeRate(
    prisma,
    applicationId,
    currencyCode,
    input.issueDate,
    nature,
    input.exchangeRate,
  );
  return { currencyCode, exchangeRate, documentTaxableBase: foreignBase };
}

/**
 * Importe de un movimiento de caja/banco: `amount` está en la moneda de la
 * cuenta (una caja siempre es PEN). En moneda extranjera se convierte con el TC
 * indicado o el del día (compra si entra dinero, venta si sale).
 */
export async function resolveTreasuryPenAmount(
  prisma: Pick<
    PrismaService,
    'contabilidadExchangeRate' | 'contabilidadBankAccount'
  >,
  applicationId: string,
  input: {
    sourceType: 'CASH' | 'BANK';
    bankAccountId?: string | null;
    amount: number | string;
    foreignAmount?: number | string | null;
    exchangeRate?: number | string | null;
    movementDate: string;
    nature?: ContabilidadRateNature;
  },
): Promise<{
  currencyCode: string;
  penAmount: number;
  foreignAmount: number | null;
  exchangeRate: number | null;
}> {
  const penFromInput = parsePenAmount(input.amount);
  if (Number.isNaN(penFromInput) || penFromInput <= 0)
    throw new Error('Importe no válido.');

  if (input.sourceType !== 'BANK' || !input.bankAccountId) {
    return {
      currencyCode: FUNCTIONAL_CURRENCY,
      penAmount: penFromInput,
      foreignAmount: null,
      exchangeRate: null,
    };
  }

  const bank = await prisma.contabilidadBankAccount.findFirst({
    where: { applicationId, id: input.bankAccountId, isActive: true },
  });
  if (!bank) throw new Error('Cuenta bancaria no encontrada.');

  const currencyCode = normalizeCurrencyCode(bank.currency);
  if (currencyCode === FUNCTIONAL_CURRENCY) {
    return {
      currencyCode,
      penAmount: penFromInput,
      foreignAmount: null,
      exchangeRate: null,
    };
  }

  const foreignAmount = parsePenAmount(
    input.foreignAmount != null && input.foreignAmount !== ''
      ? input.foreignAmount
      : input.amount,
  );
  if (Number.isNaN(foreignAmount) || foreignAmount <= 0) {
    throw new Error('Importe en moneda extranjera no válido');
  }

  const exchangeRate = await resolveDayExchangeRate(
    prisma,
    applicationId,
    currencyCode,
    input.movementDate,
    input.nature ?? CONTABILIDAD_RATE_NATURE.ASSET,
    input.exchangeRate,
  );

  return {
    currencyCode,
    penAmount: convertForeignToPen(foreignAmount, exchangeRate),
    foreignAmount,
    exchangeRate,
  };
}
