export const CONTABILIDAD_PLE_REPOSITORY = Symbol('ContabilidadPleRepository');

export interface ContabilidadPleValidationIssue {
  severity: 'error' | 'warning';
  bookCode: string;
  code: string;
  message: string;
  context?: string;
  lineNumber?: number;
  linePreview?: string;
}

export interface ContabilidadPleGeneratedFile {
  bookCode: string;
  bookName: string;
  fileName: string;
  lineCount: number;
  content: string;
  issues: ContabilidadPleValidationIssue[];
}

export interface ContabilidadPleGenerateResult {
  periodId: string;
  year: number;
  month: number;
  ruc: string;
  legalName: string;
  files: ContabilidadPleGeneratedFile[];
  errors: ContabilidadPleValidationIssue[];
  warnings: ContabilidadPleValidationIssue[];
  generatedAt: string;
  blocked: boolean;
  exportLogId?: string;
}

export interface ContabilidadPleMandatoryProfileDto {
  taxRegime: string;
  taxRegimeLabel: string;
  mandatoryBookCodes: string[];
  optionalBookCodes: string[];
  books: {
    code: string;
    name: string;
    mandatory: boolean;
    /** No disponible en PLE porque la empresa lleva RV/RC en SIRE. */
    replacedBySire: boolean;
  }[];
  sireObligated: boolean;
  /** Registros que se llevan en SIRE (140400 RVIE / 080400 RCE). */
  sireBookCodes: string[];
  previousYearIncome: string | null;
  incomeInUit: string | null;
  uit: string;
  bracket: string;
  notes: string[];
}

export interface ContabilidadPleMandatoryProfileInput {
  taxRegime: string;
  previousYearIncome: number | null;
  sireObligated: boolean;
  uit: number;
}

export type ContabilidadSireBook = 'RVIE' | 'RCE';

export interface ContabilidadSireComparisonDto {
  periodId: string;
  year: number;
  month: number;
  book: ContabilidadSireBook;
  fileName: string | null;
  proposalCount: number;
  appCount: number;
  matchedCount: number;
  onlyInProposal: ContabilidadSireDifferenceDto[];
  onlyInApp: ContabilidadSireDifferenceDto[];
  amountMismatches: ContabilidadSireDifferenceDto[];
  totals: {
    proposal: { taxableBase: string; igv: string; total: string };
    app: { taxableBase: string; igv: string; total: string };
  };
}

export interface ContabilidadSireDifferenceDto {
  key: string;
  docType: string;
  series: string;
  number: string;
  counterpartyDoc: string;
  counterpartyName: string;
  field?: string;
  proposal?: string;
  app?: string;
  difference?: string;
}

export interface ContabilidadPleExportLogDto {
  id: string;
  periodId: string;
  year: number;
  month: number;
  userId: string | null;
  bookCodes: string[];
  fileCount: number;
  zipHash: string;
  errorCount: number;
  warningCount: number;
  status: string;
  createdAt: string;
}

export interface ContabilidadLibroMayorLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  entryDate: string;
  entryNumber: number;
  description: string;
  debit: string;
  credit: string;
  runningBalance: string;
}

export interface ContabilidadLibroMayorAccountSummaryDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  /** Saldo al cierre del periodo anterior (+ deudor / − acreedor). */
  openingBalance: string;
  totalDebit: string;
  totalCredit: string;
  /** Debe − haber del periodo. */
  periodMovement: string;
  /** Saldo final = saldo anterior + movimiento del periodo. */
  balance: string;
  lines: ContabilidadLibroMayorLineDto[];
}

export type ContabilidadRegisterKind = 'SALES' | 'PURCHASES';

export interface ContabilidadRegisterRowDto {
  id: string;
  kind: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  issueDate: string;
  dueDate: string | null;
  /** Tabla 10 SUNAT (01 factura, 03 boleta, 07 NC, 08 ND…). */
  sunatDocumentCode: string;
  documentTypeLabel: string;
  series: string;
  number: string;
  fullNumber: string;
  counterpartyDocType: string;
  counterpartyDoc: string;
  counterpartyName: string;
  currencyCode: string;
  exchangeRate: string | null;
  /** Montos en soles con signo: NC negativas. */
  taxableBase: string;
  /** IGV + IPM (tributo 1000). */
  igvAmount: string;
  ipmAmount: string;
  totalAmount: string;
  hasIgvCredit: boolean;
  status: string;
  statusLabel: string;
  /** Comprobante que modifica la nota (campos 27–30 del 14.1). */
  reference: {
    sunatDocumentCode: string;
    documentTypeLabel: string;
    issueDate: string;
    series: string;
    number: string;
    fullNumber: string;
  } | null;
  detraction: { date: string; number: string } | null;
}

export interface ContabilidadRegisterDto {
  periodId: string;
  year: number;
  month: number;
  kind: ContabilidadRegisterKind;
  rows: ContabilidadRegisterRowDto[];
  totals: {
    count: number;
    cancelled: number;
    taxableBase: string;
    igvAmount: string;
    /** Compras: IGV con derecho a crédito fiscal. */
    igvWithCredit: string;
    totalAmount: string;
  };
}

export interface ContabilidadPleRepository {
  listBooks(): {
    books: {
      code: string;
      name: string;
      description: string;
      sunatStructure: string;
    }[];
  };

  getMandatoryProfile(
    applicationId: string,
    input: ContabilidadPleMandatoryProfileInput,
  ): ContabilidadPleMandatoryProfileDto;

  generateBook(
    applicationId: string,
    periodId: string,
    bookCode: string,
    company: { ruc: string; legalName: string },
  ): Promise<ContabilidadPleGeneratedFile>;

  generateBooks(
    applicationId: string,
    periodId: string,
    bookCodes: string[],
    company: { ruc: string; legalName: string },
    options?: { userId?: string | null; persistLog?: boolean },
  ): Promise<ContabilidadPleGenerateResult>;

  /** Archivo SIRE de reemplazo (CC 02) o ajuste (CC 03) del RVIE / RCE. */
  generateSireFile(
    applicationId: string,
    periodId: string,
    book: ContabilidadSireBook,
    opportunity: '02' | '03',
    company: { ruc: string; legalName: string },
    options?: { correlative?: number; userId?: string | null },
  ): Promise<ContabilidadPleGeneratedFile>;

  /** Compara la propuesta SUNAT (TXT o ZIP) con los registros del periodo. */
  compareSireProposal(
    applicationId: string,
    periodId: string,
    book: ContabilidadSireBook,
    upload: Buffer,
  ): Promise<ContabilidadSireComparisonDto>;

  buildZipBuffer(
    files: ContabilidadPleGeneratedFile[],
  ): Promise<{ buffer: Buffer; hash: string }>;

  listExportLogs(
    applicationId: string,
    periodId?: string,
    limit?: number,
  ): Promise<ContabilidadPleExportLogDto[]>;

  getLibroMayor(
    applicationId: string,
    periodId: string,
    accountId?: string,
  ): Promise<ContabilidadLibroMayorAccountSummaryDto[]>;

  getRegister(
    applicationId: string,
    periodId: string,
    kind: ContabilidadRegisterKind,
  ): Promise<ContabilidadRegisterDto>;
}
