import type { ClientRepository } from '../../../../crm/domain/repositories/client.repository';
import type { ProduccionQuotationDetail } from '../../../domain/repositories/produccion-sales.repository';
import type { ProduccionQuotationsSupport } from './produccion-quotations.support';
import { RenderProduccionQuotationHtmlUseCase } from './render-produccion-quotation-html.use-case';

function detail(
  over: Partial<ProduccionQuotationDetail> = {},
): ProduccionQuotationDetail {
  return {
    id: 'q1',
    code: 'COT-2026-QUISPE-0001-V2',
    legacyCode: null,
    status: 'SENT',
    isExpired: false,
    clientId: 'c1',
    clientName: 'Juan Quispe',
    validUntil: '2026-12-08T00:00:00.000Z',
    sentAt: '2026-11-23T15:00:00.000Z',
    acceptedAt: null,
    rejectedAt: null,
    rejectionReason: null,
    notes: null,
    currency: 'USD',
    baseCurrency: 'PEN',
    exchangeRate: 3.75,
    discountAmount: 50,
    igvEnabled: true,
    igvPercent: 18,
    depositPercent: 40,
    leadTimeDays: 25,
    deliveryTerms: 'Entrega en obra, Lima Metropolitana',
    version: 2,
    parentQuotationId: 'q0',
    parentQuotationCode: 'COT-2026-QUISPE-0001',
    orderId: null,
    orderCode: null,
    lines: [
      {
        id: 'l1',
        kind: 'CUSTOM',
        furnitureId: 'f1',
        furnitureCode: 'MED-2026-QUISPE-0001',
        furnitureName: 'Ropero',
        furnitureIsCustom: true,
        description: 'Ropero a medida <roble>',
        dimensionsText: '240×60×220 cm',
        quantity: 1,
        unitPrice: 1000,
        discountPercent: 10,
        utilityPercent: 30,
        notes: null,
        sortOrder: 0,
        estimatedUnitCost: 431.27,
        estMaterialsUnitCost: 300,
        estLaborUnitCost: 100,
        estExtrasUnitCost: 31.27,
        isEstimateFrozen: false,
        estimateBackfilled: false,
        suggestedUnitPrice: 149.5,
        lineSubtotal: 900,
        lineTotal: 900,
      },
    ],
    totals: {
      grossSubtotal: 900,
      subtotal: 850,
      igv: 153,
      total: 1003,
      suggestedDeposit: 401.2,
    },
    totalAmount: 1003,
    estimatedMargin: 2756.23,
    createdAt: '2026-11-23T15:00:00.000Z',
    updatedAt: '2026-11-23T15:00:00.000Z',
    ...over,
  };
}

function render(d: ProduccionQuotationDetail) {
  const support = {
    detailById: () => Promise.resolve(d),
  } as unknown as ProduccionQuotationsSupport;
  const clients = {
    findById: () =>
      Promise.resolve({ fullName: 'Juan Quispe', documentNumber: '44556677' }),
  } as unknown as ClientRepository;
  return new RenderProduccionQuotationHtmlUseCase(support, clients).execute(
    'q1',
  );
}

describe('RenderProduccionQuotationHtmlUseCase', () => {
  it('incluye moneda, medidas, descuentos, IGV, adelanto, vigencia, plazo y condiciones sin costos', async () => {
    const html = await render(detail());
    expect(html).toContain('Markap Homes · Producción');
    expect(html).toContain('US$');
    expect(html).toContain('Ropero a medida &lt;roble&gt;');
    expect(html).toContain('240×60×220 cm');
    expect(html).toContain('10 %');
    expect(html).toContain('Descuento');
    expect(html).toContain('IGV (18 %)');
    expect(html).toContain('US$ 1,003.00');
    expect(html).toContain('Adelanto sugerido (40 %)');
    expect(html).toContain('US$ 401.20');
    expect(html).toContain('25 días');
    expect(html).toContain('Entrega en obra, Lima Metropolitana');
    expect(html).toContain('Vigencia');
    expect(html).not.toMatch(/431\.27|2,756\.23|149\.50|Costo|Margen|Utilidad/);
  });

  it('sin IGV indica que los precios no lo incluyen y formatea soles', async () => {
    const html = await render(
      detail({
        currency: 'PEN',
        igvEnabled: false,
        totals: {
          grossSubtotal: 900,
          subtotal: 900,
          igv: 0,
          total: 900,
          suggestedDeposit: 450,
        },
        discountAmount: 0,
      }),
    );
    expect(html).toContain('Precios no incluyen IGV');
    expect(html).toContain('S/ 900.00');
    expect(html).not.toContain('IGV (18 %)');
  });
});
