export const CONTABILIDAD_TREASURY_REPOSITORY = Symbol(
  'ContabilidadTreasuryRepository',
);

export interface ContabilidadCashBoxDto {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  code: string;
  name: string;
  isActive: boolean;
  balance: string;
  /**
   * Saldo contable (libro mayor) de la cuenta asociada, en soles, con asientos registrados
   * y revertidos. Puede diferir del saldo de tesorería por asientos manuales sobre la cuenta.
   */
  ledgerBalance?: string;
  /** Saldo contable − saldo de tesorería en soles. */
  ledgerDifference?: string;
  /** La cuenta contable la usan varias cajas/cuentas: el saldo contable es de toda la cuenta. */
  ledgerAccountShared?: boolean;
}

export interface ContabilidadBankAccountDto {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  code: string;
  bankName: string;
  accountNumber: string;
  cci: string | null;
  currency: string;
  isActive: boolean;
  /** Saldo en la moneda de la cuenta. */
  balance: string;
  /** Saldo en soles (al TC de cada movimiento). */
  balancePen: string;
  /**
   * Saldo contable (libro mayor) de la cuenta asociada, en soles, con asientos registrados
   * y revertidos. Puede diferir del saldo de tesorería por asientos manuales sobre la cuenta.
   */
  ledgerBalance?: string;
  /** Saldo contable − saldo de tesorería en soles. */
  ledgerDifference?: string;
  /** La cuenta contable la usan varias cajas/cuentas: el saldo contable es de toda la cuenta. */
  ledgerAccountShared?: boolean;
}

export interface ContabilidadTreasuryMovementDto {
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
  offsetAccountId: string | null;
  offsetAccountCode: string | null;
  offsetAccountName: string | null;
  transferGroupId: string | null;
  currencyCode: string;
  foreignAmount: string | null;
  exchangeRate: string | null;
  /** Importe en soles. */
  amount: string;
  /** Diferencia de cambio en soles (transferencias entre monedas): + ganancia, − pérdida. */
  fxDifference: string;
  movementDate: string;
  description: string;
  /** MANUAL, TRANSFER, SALES_COLLECTION, PURCHASE_PAYMENT, DETRACCION, PERCEPTION. */
  originType: string;
  /** ACTIVE o CANCELLED. */
  status: string;
  journalEntryId: string | null;
  reconciliationId: string | null;
  reconciledAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ContabilidadBankReconciliationDto {
  id: string;
  bankAccountId: string;
  bankCode: string;
  bankName: string;
  periodId: string;
  /** Último día del periodo: corte del saldo en libros. */
  periodEndDate: string;
  /** Moneda de la cuenta (el extracto y los saldos están en esta moneda). */
  currency: string;
  statementBalance: string;
  /** Saldo en libros al cierre del periodo. */
  bookBalance: string;
  /** LEDGER: libro mayor de la cuenta contable; SUBLEDGER: movimientos de la cuenta bancaria. */
  bookBalanceSource: 'LEDGER' | 'SUBLEDGER';
  /** Partidas en tránsito: registradas en libros y no marcadas en el extracto. */
  pendingIn: string;
  pendingOut: string;
  /** Saldo en libros − ingresos en tránsito + egresos en tránsito. */
  adjustedBookBalance: string;
  /** Extracto − saldo ajustado. Debe ser 0 para cerrar sin justificación. */
  difference: string;
  reconciledCount: number;
  pendingCount: number;
  notes: string | null;
  status: string;
  justification: string | null;
  closedDifference: string | null;
  closedBy: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListTreasuryMovementsFilters {
  periodId?: string;
  cashBoxId?: string;
  bankAccountId?: string;
  movementType?: string;
  sourceType?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  unreconciledOnly?: boolean;
  /** Por defecto se listan también los anulados (con su estado). */
  status?: string;
  originType?: string;
}

export interface CreateCashBoxInput {
  code: string;
  name: string;
  accountId: string;
}

export interface UpdateCashBoxInput {
  code?: string;
  name?: string;
  accountId?: string;
  isActive?: boolean;
}

export interface CreateBankAccountInput {
  code: string;
  bankName: string;
  accountNumber: string;
  cci?: string | null;
  currency?: string;
  accountId: string;
}

export interface UpdateBankAccountInput {
  code?: string;
  bankName?: string;
  accountNumber?: string;
  cci?: string | null;
  currency?: string;
  accountId?: string;
  isActive?: boolean;
}

/** Línea de contrapartida cuando el movimiento no es un simple cargo/abono a una cuenta. */
export interface TreasuryOffsetLineInput {
  accountId: string;
  debit?: number;
  credit?: number;
  foreignCurrency?: string | null;
  foreignAmount?: number | null;
  exchangeRate?: number | null;
  auxiliaryRuc?: string | null;
  auxiliaryDoc?: string | null;
  description?: string | null;
}

export interface CreateTreasuryMovementInput {
  periodId: string;
  movementType: 'IN' | 'OUT';
  sourceType: 'CASH' | 'BANK';
  cashBoxId?: string | null;
  bankAccountId?: string | null;
  offsetAccountId: string;
  /** Importe en la moneda de la caja/cuenta bancaria. */
  amount: number | string;
  /** @deprecated Igual a `amount` en cuentas en moneda extranjera. */
  foreignAmount?: number | string | null;
  /** TC manual (3 decimales); si falta se usa el publicado (compra si ingresa, venta si sale). */
  exchangeRate?: number | string | null;
  movementDate: string;
  description: string;
  /** Uso interno (cobros, pagos, tributos): contrapartidas explícitas que deben cuadrar con la caja/banco. */
  offsetLines?: TreasuryOffsetLineInput[];
  /** Uso interno: origen del movimiento (por defecto MANUAL). */
  originType?: string;
  /** Uso interno: documento de origen del asiento. */
  journalSourceType?: string | null;
  journalSourceId?: string | null;
  auxiliaryRuc?: string | null;
  auxiliaryDoc?: string | null;
}

export interface CreateTreasuryTransferInput {
  periodId: string;
  fromType: 'CASH' | 'BANK';
  fromCashBoxId?: string | null;
  fromBankAccountId?: string | null;
  toType: 'CASH' | 'BANK';
  toCashBoxId?: string | null;
  toBankAccountId?: string | null;
  /** Importe que sale, en la moneda del origen. */
  amount: number | string;
  /** Importe que llega, en la moneda del destino (obligatorio si las monedas son distintas). */
  toAmount?: number | string | null;
  /** TC manual del origen / destino (si falta, el publicado: compra). */
  fromExchangeRate?: number | string | null;
  toExchangeRate?: number | string | null;
  movementDate: string;
  description: string;
}

export interface CancelTreasuryDocumentInput {
  reason?: string | null;
  /** Fecha del asiento de reversión (por defecto la del documento si su periodo está abierto). */
  reversalDate?: string | null;
}

export interface CloseReconciliationInput {
  /** Obligatoria si la diferencia no es 0 (mínimo 10 caracteres). */
  justification?: string | null;
}

export interface UpsertReconciliationInput {
  bankAccountId: string;
  periodId: string;
  statementBalance: number | string;
  notes?: string | null;
}

export interface ContabilidadTreasuryRepository {
  ensureDefaults(applicationId: string): Promise<void>;
  listCashBoxes(applicationId: string): Promise<ContabilidadCashBoxDto[]>;
  findCashBoxById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadCashBoxDto | null>;
  createCashBox(
    applicationId: string,
    input: CreateCashBoxInput,
  ): Promise<ContabilidadCashBoxDto>;
  updateCashBox(
    applicationId: string,
    id: string,
    input: UpdateCashBoxInput,
  ): Promise<ContabilidadCashBoxDto>;
  listBankAccounts(
    applicationId: string,
  ): Promise<ContabilidadBankAccountDto[]>;
  findBankAccountById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadBankAccountDto | null>;
  createBankAccount(
    applicationId: string,
    input: CreateBankAccountInput,
  ): Promise<ContabilidadBankAccountDto>;
  updateBankAccount(
    applicationId: string,
    id: string,
    input: UpdateBankAccountInput,
  ): Promise<ContabilidadBankAccountDto>;
  listMovements(
    applicationId: string,
    filters: ListTreasuryMovementsFilters,
  ): Promise<ContabilidadTreasuryMovementDto[]>;
  findMovementById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadTreasuryMovementDto | null>;
  createMovementWithJournal(
    applicationId: string,
    input: CreateTreasuryMovementInput,
    createdBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto>;
  createTransferWithJournal(
    applicationId: string,
    input: CreateTreasuryTransferInput,
    createdBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto[]>;
  getReconciliation(
    applicationId: string,
    bankAccountId: string,
    periodId: string,
  ): Promise<ContabilidadBankReconciliationDto | null>;
  upsertReconciliation(
    applicationId: string,
    input: UpsertReconciliationInput,
  ): Promise<ContabilidadBankReconciliationDto>;
  toggleMovementReconciled(
    applicationId: string,
    reconciliationId: string,
    movementId: string,
    reconciled: boolean,
  ): Promise<ContabilidadBankReconciliationDto>;
  closeReconciliation(
    applicationId: string,
    id: string,
    input: CloseReconciliationInput,
    closedBy?: string | null,
  ): Promise<ContabilidadBankReconciliationDto>;
  /** Anula un movimiento manual: revierte su asiento y lo marca anulado. */
  cancelMovement(
    applicationId: string,
    id: string,
    input: CancelTreasuryDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto>;
  /** Anula ambos lados de una transferencia (un solo asiento). */
  cancelTransfer(
    applicationId: string,
    transferGroupId: string,
    input: CancelTreasuryDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto[]>;
  /**
   * Uso interno (anulación de cobros, pagos y tributos): anula el movimiento
   * vinculado sin importar su origen. Debe llamarse dentro de la transacción del documento.
   */
  cancelLinkedMovement(
    applicationId: string,
    id: string,
    input: CancelTreasuryDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadTreasuryMovementDto>;
}
