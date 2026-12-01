import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type {
  FinancialExportData as ExportData,
  FinancialExportHeader,
  FinancialExportType,
  InventoryExportData,
  InventoryExportType,
} from '../../application/ports/financial-export.port';
import type {
  BalanceSheetDto,
  BalanceSheetGroupDto,
  BalanceSheetSectionDto,
  CashFlowStatementDto,
  FinancialAnalysisDto,
  IncomeStatementDto,
} from '../../domain/repositories/contabilidad-financial.repository';
import type {
  InventoryFormat131Dto,
  InventoryValuedBalanceDto,
} from '../../domain/repositories/contabilidad-inventory.repository';
import type { TrialBalanceDto } from '../../domain/repositories/contabilidad-reports.repository';

type PdfDoc = InstanceType<typeof PDFDocument>;

const MONEY_FMT = '#,##0.00;[Red]-#,##0.00';
const QTY_FMT = '#,##0.0000';

export function exportTitle(
  type: FinancialExportType | InventoryExportType,
): string {
  switch (type) {
    case 'balance-sheet':
      return 'Estado de Situación Financiera';
    case 'income-statement':
      return 'Estado de Resultados';
    case 'trial-balance':
      return 'Balance de Comprobación';
    case 'cash-flow':
      return 'Estado de Flujo de Efectivo';
    case 'financial-analysis':
      return 'Indicadores Financieros';
    case 'format-13-1':
      return 'Registro de Inventario Permanente Valorizado (Formato 13.1)';
    case 'valued-balance':
      return 'Inventario Valorizado';
  }
}

/** Convierte importes de los DTO ("1234.50") en números para celdas de Excel. */
function num(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

type Cell = string | number | null;

class SheetWriter {
  constructor(
    readonly sheet: ExcelJS.Worksheet,
    private readonly numericFormats: Record<number, string> = {},
  ) {}

  header(title: string, h: FinancialExportHeader) {
    const r1 = this.sheet.addRow([h.legalName]);
    r1.font = { bold: true, size: 14 };
    this.sheet.addRow([`RUC: ${h.ruc}`]);
    const r3 = this.sheet.addRow([title]);
    r3.font = { bold: true, size: 12 };
    this.sheet.addRow([
      `Periodo: ${h.periodLabel}${h.priorLabel ? ` · Comparado con: ${h.priorLabel}` : ''}`,
    ]);
    if (h.subtitle) this.sheet.addRow([h.subtitle]);
    this.sheet.addRow(['Expresado en soles (S/)']);
    this.sheet.addRow([]);
  }

  columns(labels: string[]) {
    const row = this.sheet.addRow(labels);
    row.font = { bold: true };
    row.eachCell((c) => {
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE5E7EB' },
      };
    });
  }

  row(cells: Cell[], opts: { bold?: boolean; indent?: number } = {}) {
    const row = this.sheet.addRow(cells);
    if (opts.bold) row.font = { bold: true };
    if (opts.indent) row.getCell(1).alignment = { indent: opts.indent };
    cells.forEach((value, i) => {
      if (typeof value === 'number') {
        row.getCell(i + 1).numFmt = this.numericFormats[i + 1] ?? MONEY_FMT;
      }
    });
    return row;
  }

  blank() {
    this.sheet.addRow([]);
  }

  widths(widths: number[]) {
    widths.forEach((w, i) => {
      this.sheet.getColumn(i + 1).width = w;
    });
  }
}

function writeBalanceSheet(w: SheetWriter, bs: BalanceSheetDto) {
  const withPrior = bs.selection.prior != null;
  w.columns(withPrior ? ['Rubro', 'Monto', 'Anterior'] : ['Rubro', 'Monto']);
  const amounts = (a: string, p?: string | null): Cell[] =>
    withPrior ? [num(a), num(p ?? null)] : [num(a)];
  const lines = (section: BalanceSheetSectionDto, indent = 1) => {
    for (const l of section.lines) {
      w.row(
        [
          `${l.accountCode === '—' ? '' : `${l.accountCode} `}${l.accountName}`,
          ...amounts(l.amount, l.priorAmount),
        ],
        { indent },
      );
    }
  };
  const group = (title: string, g: BalanceSheetGroupDto, kind: string) => {
    w.row([title], { bold: true });
    w.row([`${kind} corriente`], { bold: true, indent: 1 });
    lines(g.current, 2);
    w.row(
      [
        `Total ${kind.toLowerCase()} corriente`,
        ...amounts(g.current.total, g.current.priorTotal),
      ],
      { bold: true, indent: 1 },
    );
    w.row([`${kind} no corriente`], { bold: true, indent: 1 });
    lines(g.nonCurrent, 2);
    w.row(
      [
        `Total ${kind.toLowerCase()} no corriente`,
        ...amounts(g.nonCurrent.total, g.nonCurrent.priorTotal),
      ],
      { bold: true, indent: 1 },
    );
    w.row([`TOTAL ${title}`, ...amounts(g.total, g.priorTotal)], {
      bold: true,
    });
    w.blank();
  };
  group('ACTIVO', bs.assets, 'Activo');
  group('PASIVO', bs.liabilities, 'Pasivo');
  w.row(['PATRIMONIO'], { bold: true });
  lines(bs.equity);
  w.row(
    ['TOTAL PATRIMONIO', ...amounts(bs.equity.total, bs.equity.priorTotal)],
    {
      bold: true,
    },
  );
  w.blank();
  w.row(
    [
      'TOTAL PASIVO Y PATRIMONIO',
      ...amounts(
        bs.totalLiabilitiesAndEquity,
        bs.priorTotalLiabilitiesAndEquity,
      ),
    ],
    { bold: true },
  );
  if (!bs.isBalanced) w.row(['Diferencia sin cuadrar', num(bs.difference)]);
  w.widths([60, 18, 18]);
}

function writeIncomeStatement(w: SheetWriter, is: IncomeStatementDto) {
  const withPrior = is.selection.prior != null;
  w.columns(withPrior ? ['Rubro', 'Monto', 'Anterior'] : ['Rubro', 'Monto']);
  for (const r of is.rows) {
    const bold = r.kind !== 'line';
    w.row(
      [r.label, num(r.amount), ...(withPrior ? [num(r.priorAmount)] : [])],
      { bold },
    );
    for (const a of r.accounts) {
      w.row(
        [
          `${a.accountCode} ${a.accountName}`,
          num(a.amount),
          ...(withPrior ? [num(a.priorAmount)] : []),
        ],
        { indent: 2 },
      );
    }
  }
  w.widths([60, 18, 18]);
}

function writeCashFlow(w: SheetWriter, cf: CashFlowStatementDto) {
  const withPrior = cf.selection.prior != null;
  w.columns(
    withPrior ? ['Concepto', 'Monto', 'Anterior'] : ['Concepto', 'Monto'],
  );
  const extra = (p: string | null) => (withPrior ? [num(p)] : []);
  for (const s of cf.sections) {
    w.row([s.label.toUpperCase()], { bold: true });
    for (const l of s.lines) {
      w.row([l.label, num(l.amount), ...extra(l.priorAmount)], { indent: 1 });
    }
    w.row(
      [
        `Flujo neto de ${s.label.toLowerCase()}`,
        num(s.total),
        ...extra(s.priorTotal),
      ],
      {
        bold: true,
      },
    );
    w.blank();
  }
  w.row(
    [
      'Aumento (disminución) neto de efectivo',
      num(cf.netCashChange),
      ...extra(cf.priorNetCashChange),
    ],
    { bold: true },
  );
  w.row([
    'Efectivo al inicio',
    num(cf.openingCash),
    ...extra(cf.priorOpeningCash),
  ]);
  w.row(
    ['Efectivo al final', num(cf.closingCash), ...extra(cf.priorClosingCash)],
    {
      bold: true,
    },
  );
  w.widths([60, 18, 18]);
}

function writeTrialBalance(w: SheetWriter, tb: TrialBalanceDto) {
  w.columns([
    'Código',
    'Cuenta',
    'Tipo',
    'Saldo inicial',
    'Debe',
    'Haber',
    'Saldo final',
  ]);
  for (const l of tb.lines) {
    w.row([
      l.accountCode,
      l.accountName,
      l.accountTypeLabel,
      num(l.openingBalance),
      num(l.totalDebit),
      num(l.totalCredit),
      num(l.balance),
    ]);
  }
  w.row(
    ['Totales', '', '', null, num(tb.totalDebit), num(tb.totalCredit), null],
    {
      bold: true,
    },
  );
  if (tb.isAnalytical) {
    w.blank();
    w.row([
      'Reporte analítico por centro de costo: solo incluye las líneas con ese centro, por eso debe y haber no tienen por qué coincidir.',
    ]);
  }
  w.widths([12, 48, 22, 16, 16, 16, 16]);
}

function writeAnalysis(w: SheetWriter, fa: FinancialAnalysisDto) {
  const units: Record<string, string> = {
    ratio: 'veces',
    percent: '%',
    times: 'veces',
    days: 'días',
  };
  w.columns(['Indicador', 'Valor', 'Anterior', 'Unidad', 'Fórmula']);
  for (const r of fa.ratios) {
    w.row([r.label, num(r.value), num(r.priorValue), units[r.unit], r.formula]);
  }
  w.widths([36, 14, 14, 10, 80]);
}

export async function buildFinancialStatementExcel(
  type: FinancialExportType,
  data: ExportData,
  header: FinancialExportHeader,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Reporte');
  const w = new SheetWriter(sheet);
  w.header(exportTitle(type), header);
  if (type === 'balance-sheet') writeBalanceSheet(w, data as BalanceSheetDto);
  else if (type === 'income-statement')
    writeIncomeStatement(w, data as IncomeStatementDto);
  else if (type === 'cash-flow') writeCashFlow(w, data as CashFlowStatementDto);
  else if (type === 'financial-analysis')
    writeAnalysis(w, data as FinancialAnalysisDto);
  else writeTrialBalance(w, data as TrialBalanceDto);
  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function buildInventoryExcel(
  type: InventoryExportType,
  data: InventoryExportData,
  header: FinancialExportHeader,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(
    type === 'format-13-1' ? '13.1' : 'Valorizado',
  );
  if (type === 'format-13-1') {
    const d = data as InventoryFormat131Dto;
    // Columnas: cantidades (4 decimales) y costos unitarios (4 decimales).
    const w = new SheetWriter(sheet, {
      13: QTY_FMT,
      14: QTY_FMT,
      16: QTY_FMT,
      17: QTY_FMT,
      19: QTY_FMT,
      20: QTY_FMT,
    });
    w.header(exportTitle(type), header);
    w.columns([
      'Correlativo',
      'Código',
      'Descripción',
      'Tipo existencia (T5)',
      'Unidad (T6)',
      'Método',
      'Fecha',
      'Tipo doc. (T10)',
      'Serie',
      'Número',
      'Tipo operación (T12)',
      'Operación',
      'Cant. entrada',
      'C.U. entrada',
      'Costo entrada',
      'Cant. salida',
      'C.U. salida',
      'Costo salida',
      'Cant. saldo',
      'C.U. saldo',
      'Costo saldo',
    ]);
    for (const l of d.lines) {
      w.row(
        [
          l.correlative,
          l.itemCode,
          l.itemDescription,
          l.stockType,
          l.unitCode,
          l.valuationMethod === '2' ? 'PEPS' : 'Promedio',
          l.documentDate.split('-').reverse().join('/'),
          l.documentType,
          l.documentSeries,
          l.documentNumber,
          l.operationType,
          l.operationTypeLabel,
          num(l.qtyIn),
          num(l.unitCostIn),
          num(l.totalCostIn),
          num(l.qtyOut),
          num(l.unitCostOut),
          num(l.totalCostOut),
          num(l.qtyBalance),
          num(l.unitCostBalance),
          num(l.totalCostBalance),
        ],
        { bold: l.isOpening },
      );
    }
    w.blank();
    w.row(
      [
        'Totales del periodo',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        null,
        null,
        num(d.totals.totalCostIn),
        null,
        null,
        num(d.totals.totalCostOut),
        null,
        null,
        num(d.totals.closingValue),
      ],
      { bold: true },
    );
    w.widths([
      11, 12, 36, 10, 8, 10, 11, 8, 8, 12, 8, 26, 12, 12, 14, 12, 12, 14, 12,
      12, 14,
    ]);
  } else {
    const d = data as InventoryValuedBalanceDto;
    const w = new SheetWriter(sheet, { 6: QTY_FMT, 7: QTY_FMT });
    w.header(exportTitle(type), header);
    w.columns([
      'Código',
      'Descripción',
      'Cuenta',
      'Unidad',
      'Método',
      'Cantidad',
      'Costo unitario',
      'Valor',
    ]);
    for (const l of d.lines) {
      w.row([
        l.itemCode,
        l.description,
        `${l.accountCode} ${l.accountName}`,
        l.unit,
        l.costMethodLabel,
        num(l.quantityOnHand),
        num(l.avgUnitCost),
        num(l.valuedBalance),
      ]);
    }
    w.row(['Total', '', '', '', '', null, null, num(d.totalValue)], {
      bold: true,
    });
    w.blank();
    w.columns(['Cuenta', 'Nombre', 'Kárdex', 'Contabilidad', 'Diferencia']);
    for (const a of d.byAccount) {
      w.row([
        a.accountCode,
        a.accountName,
        num(a.inventoryValue),
        num(a.ledgerBalance),
        num(a.difference),
      ]);
    }
    w.widths([14, 40, 36, 10, 24, 14, 14, 16]);
  }
  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

function ensurePdfSpace(doc: PdfDoc, minBottom = 60) {
  if (doc.y > doc.page.height - minBottom) doc.addPage();
}

function writePdfHeader(
  doc: PdfDoc,
  header: FinancialExportHeader,
  type: FinancialExportType,
) {
  doc
    .fontSize(16)
    .font('Helvetica-Bold')
    .text(header.legalName, { align: 'center' });
  doc
    .fontSize(10)
    .font('Helvetica')
    .text(`RUC: ${header.ruc}`, { align: 'center' });
  doc.moveDown(0.5);
  doc
    .fontSize(13)
    .font('Helvetica-Bold')
    .text(exportTitle(type), { align: 'center' });
  doc
    .fontSize(10)
    .font('Helvetica')
    .text(
      `${header.periodLabel}${header.priorLabel ? ` · Comparado con: ${header.priorLabel}` : ''}`,
      { align: 'center' },
    );
  if (header.subtitle)
    doc.fontSize(9).text(header.subtitle, { align: 'center' });
  doc.fontSize(8).text('Expresado en soles (S/)', { align: 'center' });
  doc.moveDown(1);
}

function writePdfRow(
  doc: PdfDoc,
  label: string,
  amount: string | null,
  prior: string | null | undefined,
  opts: { bold?: boolean; indent?: number } = {},
) {
  ensurePdfSpace(doc);
  doc.fontSize(9).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica');
  const x = 50 + (opts.indent ?? 0) * 10;
  const y = doc.y;
  doc.text(label, x, y, { width: 300 - (x - 50) });
  const after = doc.y;
  if (amount != null) doc.text(amount, 360, y, { width: 80, align: 'right' });
  if (prior !== undefined)
    doc.text(prior ?? '—', 450, y, { width: 80, align: 'right' });
  doc.y = Math.max(after, doc.y);
  doc.moveDown(0.15);
}

function pdfBalanceGroup(
  doc: PdfDoc,
  title: string,
  g: BalanceSheetGroupDto,
  withPrior: boolean,
) {
  const p = (v: string | null | undefined) =>
    withPrior ? (v ?? null) : undefined;
  writePdfRow(doc, title, null, undefined, { bold: true });
  for (const [label, s] of [
    ['Corriente', g.current],
    ['No corriente', g.nonCurrent],
  ] as const) {
    writePdfRow(doc, label, null, undefined, { bold: true, indent: 1 });
    for (const l of s.lines)
      writePdfRow(
        doc,
        `${l.accountCode} ${l.accountName}`,
        l.amount,
        p(l.priorAmount),
        {
          indent: 2,
        },
      );
    writePdfRow(doc, `Total ${label.toLowerCase()}`, s.total, p(s.priorTotal), {
      bold: true,
      indent: 1,
    });
  }
  writePdfRow(doc, `TOTAL ${title}`, g.total, p(g.priorTotal), { bold: true });
  doc.moveDown(0.5);
}

export function buildFinancialStatementPdf(
  type: FinancialExportType,
  data: ExportData,
  header: FinancialExportHeader,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    writePdfHeader(doc, header, type);
    const withPrior = header.priorLabel != null;
    const p = (v: string | null | undefined) =>
      withPrior ? (v ?? null) : undefined;

    if (type === 'balance-sheet') {
      const bs = data as BalanceSheetDto;
      pdfBalanceGroup(doc, 'ACTIVO', bs.assets, withPrior);
      pdfBalanceGroup(doc, 'PASIVO', bs.liabilities, withPrior);
      writePdfRow(doc, 'PATRIMONIO', null, undefined, { bold: true });
      for (const l of bs.equity.lines)
        writePdfRow(doc, l.accountName, l.amount, p(l.priorAmount), {
          indent: 1,
        });
      writePdfRow(
        doc,
        'TOTAL PATRIMONIO',
        bs.equity.total,
        p(bs.equity.priorTotal),
        {
          bold: true,
        },
      );
      doc.moveDown(0.5);
      writePdfRow(
        doc,
        'TOTAL PASIVO Y PATRIMONIO',
        bs.totalLiabilitiesAndEquity,
        p(bs.priorTotalLiabilitiesAndEquity),
        { bold: true },
      );
    } else if (type === 'income-statement') {
      const is = data as IncomeStatementDto;
      for (const r of is.rows)
        writePdfRow(doc, r.label, r.amount, p(r.priorAmount), {
          bold: r.kind !== 'line',
          indent: r.kind === 'line' ? 1 : 0,
        });
    } else if (type === 'cash-flow') {
      const cf = data as CashFlowStatementDto;
      for (const s of cf.sections) {
        writePdfRow(doc, s.label, null, undefined, { bold: true });
        for (const l of s.lines)
          writePdfRow(doc, l.label, l.amount, p(l.priorAmount), { indent: 1 });
        writePdfRow(
          doc,
          `Flujo neto de ${s.label.toLowerCase()}`,
          s.total,
          p(s.priorTotal),
          {
            bold: true,
          },
        );
        doc.moveDown(0.4);
      }
      writePdfRow(
        doc,
        'Aumento (disminución) neto de efectivo',
        cf.netCashChange,
        p(cf.priorNetCashChange),
        {
          bold: true,
        },
      );
      writePdfRow(
        doc,
        'Efectivo al inicio',
        cf.openingCash,
        p(cf.priorOpeningCash),
      );
      writePdfRow(
        doc,
        'Efectivo al final',
        cf.closingCash,
        p(cf.priorClosingCash),
        {
          bold: true,
        },
      );
    } else if (type === 'financial-analysis') {
      const fa = data as FinancialAnalysisDto;
      for (const r of fa.ratios)
        writePdfRow(
          doc,
          `${r.label} (${r.formula})`,
          r.value ?? '—',
          p(r.priorValue),
        );
    } else {
      const tb = data as TrialBalanceDto;
      doc.fontSize(8).font('Helvetica-Bold');
      const cols = [50, 95, 255, 325, 395, 465];
      const head = [
        'Código',
        'Cuenta',
        'S. inicial',
        'Debe',
        'Haber',
        'S. final',
      ];
      const y0 = doc.y;
      head.forEach((h, i) =>
        doc.text(h, cols[i], y0, {
          width: i === 1 ? 155 : 65,
          align: i > 1 ? 'right' : 'left',
        }),
      );
      doc.moveDown(0.4);
      doc.font('Helvetica');
      for (const l of tb.lines) {
        ensurePdfSpace(doc);
        const y = doc.y;
        const vals = [
          l.accountCode,
          l.accountName,
          l.openingBalance,
          l.totalDebit,
          l.totalCredit,
          l.balance,
        ];
        vals.forEach((v, i) =>
          doc.text(v, cols[i], y, {
            width: i === 1 ? 155 : 65,
            align: i > 1 ? 'right' : 'left',
            lineBreak: false,
          }),
        );
        doc.moveDown(0.5);
      }
      ensurePdfSpace(doc);
      doc.font('Helvetica-Bold');
      const y = doc.y;
      doc.text('Totales', cols[0], y);
      doc.text(tb.totalDebit, cols[3], y, { width: 65, align: 'right' });
      doc.text(tb.totalCredit, cols[4], y, { width: 65, align: 'right' });
      if (tb.isAnalytical) {
        doc.moveDown(1).font('Helvetica').fontSize(8);
        doc.text(
          'Reporte analítico por centro de costo: debe y haber no tienen por qué coincidir.',
          50,
        );
      }
    }

    doc.end();
  });
}
