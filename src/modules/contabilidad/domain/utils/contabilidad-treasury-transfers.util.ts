import {
  formatPenAmount,
  roundPenAmount,
} from './contabilidad-journal-amounts';

/** Pata de una transferencia (movimiento de salida o de ingreso). */
export interface TreasuryTransferLegSource {
  id: string;
  periodId: string;
  movementType: string;
  sourceType: string;
  cashBoxId: string | null;
  cashBoxCode: string | null;
  cashBoxName: string | null;
  bankAccountId: string | null;
  bankCode: string | null;
  bankName: string | null;
  transferGroupId: string | null;
  currencyCode: string;
  foreignAmount: string | null;
  exchangeRate: string | null;
  amount: string;
  fxDifference: string;
  movementDate: string;
  description: string;
  status: string;
  journalEntryId: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ContabilidadTreasuryTransferLegDto {
  movementId: string;
  /** CASH o BANK. */
  sourceType: string;
  cashBoxId: string | null;
  bankAccountId: string | null;
  /** Nombre de la caja o cuenta bancaria. */
  label: string;
  currencyCode: string;
  /** Importe en la moneda de la caja/cuenta. */
  amount: string;
  /** Importe en soles. */
  amountPen: string;
  exchangeRate: string | null;
}

export interface ContabilidadTreasuryTransferDto {
  transferGroupId: string;
  periodId: string;
  movementDate: string;
  description: string;
  /** ACTIVE o CANCELLED. */
  status: string;
  statusLabel: string;
  from: ContabilidadTreasuryTransferLegDto;
  to: ContabilidadTreasuryTransferLegDto;
  /** Diferencia de cambio en soles: + ganancia (776), − pérdida (676). */
  fxDifference: string;
  journalEntryId: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ContabilidadTreasuryTransferTotalsDto {
  count: number;
  cancelled: number;
  /** Lo que salió de las cuentas de origen, en soles (vigentes). */
  movedPen: string;
  fxDifference: string;
}

const isInflow = (movementType: string) =>
  movementType === 'IN' || movementType === 'TRANSFER_IN';

function legOf(
  m: TreasuryTransferLegSource,
): ContabilidadTreasuryTransferLegDto {
  const label =
    m.sourceType === 'BANK'
      ? (m.bankName ?? m.bankCode ?? 'Banco')
      : (m.cashBoxName ?? m.cashBoxCode ?? 'Caja');
  return {
    movementId: m.id,
    sourceType: m.sourceType,
    cashBoxId: m.cashBoxId,
    bankAccountId: m.bankAccountId,
    label,
    currencyCode: m.currencyCode,
    amount:
      m.currencyCode !== 'PEN' && m.foreignAmount ? m.foreignAmount : m.amount,
    amountPen: m.amount,
    exchangeRate: m.exchangeRate,
  };
}

/**
 * Une la salida y el ingreso de cada transferencia por `transferGroupId`
 * (orden: fecha desc). Una transferencia está anulada si alguna pata lo está.
 */
export function groupTreasuryTransfers(
  movements: TreasuryTransferLegSource[],
): ContabilidadTreasuryTransferDto[] {
  const groups = new Map<string, TreasuryTransferLegSource[]>();
  for (const m of movements) {
    if (!m.transferGroupId) continue;
    const list = groups.get(m.transferGroupId) ?? [];
    list.push(m);
    groups.set(m.transferGroupId, list);
  }
  const transfers: ContabilidadTreasuryTransferDto[] = [];
  for (const [transferGroupId, legs] of groups) {
    const out = legs.find((l) => !isInflow(l.movementType)) ?? legs[0];
    const inn = legs.find((l) => isInflow(l.movementType)) ?? out;
    const fx = legs.reduce((s, l) => s + Number(l.fxDifference || 0), 0);
    const cancelled = legs.find((l) => l.status === 'CANCELLED');
    transfers.push({
      transferGroupId,
      periodId: out.periodId,
      movementDate: out.movementDate,
      description: out.description,
      status: cancelled ? 'CANCELLED' : 'ACTIVE',
      statusLabel: cancelled ? 'Anulada' : 'Vigente',
      from: legOf(out),
      to: legOf(inn),
      fxDifference: formatPenAmount(fx),
      journalEntryId: out.journalEntryId ?? inn.journalEntryId,
      cancelledAt: cancelled?.cancelledAt ?? null,
      cancelledBy: cancelled?.cancelledBy ?? null,
      cancelReason: legs.find((l) => l.cancelReason)?.cancelReason ?? null,
      createdAt: out.createdAt,
    });
  }
  return transfers.sort(
    (a, b) =>
      b.movementDate.localeCompare(a.movementDate) ||
      b.createdAt.localeCompare(a.createdAt),
  );
}

export function treasuryTransferTotals(
  transfers: ContabilidadTreasuryTransferDto[],
): ContabilidadTreasuryTransferTotalsDto {
  const live = transfers.filter((t) => t.status !== 'CANCELLED');
  return {
    count: live.length,
    cancelled: transfers.length - live.length,
    movedPen: formatPenAmount(
      roundPenAmount(live.reduce((s, t) => s + Number(t.from.amountPen), 0)),
    ),
    fxDifference: formatPenAmount(
      roundPenAmount(live.reduce((s, t) => s + Number(t.fxDifference), 0)),
    ),
  };
}
