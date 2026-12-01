import { round2 } from '../utils/round';

/** Motivo con el que se rechazan las versiones hermanas al aceptar otra (Task 5.1). */
export const SUPERSEDED_REASON_PREFIX = 'Reemplazada por';

export function isSupersededRejection(
  reason: string | null | undefined,
): boolean {
  return !!reason?.trim().startsWith(SUPERSEDED_REASON_PREFIX);
}

/**
 * Tasa de aceptación = aceptadas / (aceptadas + rechazadas), en %.
 * Las rechazadas que llegan aquí ya excluyen las reemplazadas por otra versión.
 */
export function acceptanceRate(
  accepted: number,
  rejected: number,
): number | null {
  const decided = accepted + rejected;
  return decided > 0 ? round2((accepted / decided) * 100) : null;
}
