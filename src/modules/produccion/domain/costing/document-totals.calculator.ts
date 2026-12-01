import { round2 } from '../utils/round';

export function computeDocumentTotals(i: {
  lines: {
    quantity: number;
    unitPrice: number;
    discountPercent?: number | null;
  }[];
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
  depositPercent: number;
}): {
  grossSubtotal: number;
  subtotal: number;
  igv: number;
  total: number;
  suggestedDeposit: number;
} {
  const gross = i.lines.reduce(
    (s, l) =>
      s + l.quantity * l.unitPrice * (1 - (l.discountPercent ?? 0) / 100),
    0,
  );
  const subtotal = gross - i.discountAmount;
  const igv = i.igvEnabled ? (subtotal * i.igvPercent) / 100 : 0;
  const total = subtotal + igv;
  return {
    grossSubtotal: round2(gross),
    subtotal: round2(subtotal),
    igv: round2(igv),
    total: round2(total),
    suggestedDeposit: round2((total * i.depositPercent) / 100),
  };
}

export const DISCOUNT_EXCEEDS_SUBTOTAL_MESSAGE =
  'El descuento no puede superar el subtotal de las líneas';

/** El descuento de cabecera no puede dejar el subtotal en negativo. */
export function discountExceedsGross(
  discountAmount: number,
  lines: {
    quantity: number;
    unitPrice: number;
    discountPercent?: number | null;
  }[],
): boolean {
  const { grossSubtotal } = computeDocumentTotals({
    lines,
    discountAmount: 0,
    igvEnabled: false,
    igvPercent: 0,
    depositPercent: 0,
  });
  return round2(discountAmount) > grossSubtotal;
}
