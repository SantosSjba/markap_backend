/**
 * Transacciones del núcleo contable. Todo lo que corre dentro de `run` o de
 * `withLockedPeriod` comparte una sola transacción: la mutación y su registro
 * de auditoría se confirman o se descartan juntos.
 */
export abstract class PeriodTransactionPort {
  abstract withLockedPeriod<T>(id: string, work: () => Promise<T>): Promise<T>;
  abstract run<T>(work: () => Promise<T>): Promise<T>;
}
