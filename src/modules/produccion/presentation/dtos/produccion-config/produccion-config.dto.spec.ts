import {
  ProduccionMaterialCategoriesDto,
  ProduccionPaymentMethodsDto,
  ProduccionSettingsDto,
} from './produccion-config.dto';

describe('ProduccionSettingsDto.schema', () => {
  it('acepta todos los defaults y convierte números en texto', () => {
    const r = ProduccionSettingsDto.schema.safeParse({
      baseCurrency: 'PEN',
      defaultQuoteCurrency: 'USD',
      defaultUtilityPercent: '30',
      defaultDepositPercent: 50,
      quotationValidDays: 15,
      defaultLeadTimeDays: 20,
      igvPercent: 18,
      woodWastePercent: 10,
      pricesIncludeIgv: false,
    });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({
      defaultUtilityPercent: 30,
      defaultQuoteCurrency: 'USD',
    });
  });
  it("trata '' y null como no enviado", () => {
    const r = ProduccionSettingsDto.schema.safeParse({
      defaultUtilityPercent: '',
      defaultDepositPercent: null,
      baseCurrency: '',
      quotationValidDays: null,
      igvPercent: 18,
    });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ igvPercent: 18 });
  });
  it.each([
    { defaultUtilityPercent: 120 },
    { defaultDepositPercent: -1 },
    { quotationValidDays: 0 },
    { defaultLeadTimeDays: 2.5 },
    { baseCurrency: 'GBP' },
    { unknownField: 1 },
  ])('rechaza %j', (body) => {
    expect(ProduccionSettingsDto.schema.safeParse(body).success).toBe(false);
  });
});

describe('catálogos', () => {
  it('categoría de material acepta appliesWaste', () => {
    const r = ProduccionMaterialCategoriesDto.schema.safeParse({
      categories: [
        {
          code: 'tableros',
          label: 'Tableros',
          sortOrder: 0,
          isActive: true,
          appliesWaste: true,
        },
      ],
    });
    expect(r.success).toBe(true);
  });
  it('métodos de pago exigen código y etiqueta', () => {
    expect(
      ProduccionPaymentMethodsDto.schema.safeParse({
        paymentMethods: [
          { code: '', label: 'Efectivo', sortOrder: 0, isActive: true },
        ],
      }).success,
    ).toBe(false);
  });
});
