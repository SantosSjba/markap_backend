import {
  PRODUCCION_DEFAULT_DOCUMENT_TYPES,
  PRODUCCION_DEFAULT_MATERIAL_CATEGORIES,
  PRODUCCION_DEFAULT_NUMBERING,
  PRODUCCION_DEFAULT_PAYMENT_METHODS,
  PRODUCCION_DEFAULT_SETTINGS,
} from './produccion-config.defaults';

describe('Producción — valores por defecto de configuración', () => {
  it('parámetros del diseño: IGV 18, desperdicio 10, utilidad 30, adelanto 50, vigencia 15, plazo 20, base PEN', () => {
    expect(PRODUCCION_DEFAULT_SETTINGS).toMatchObject({
      igvPercent: 18,
      woodWastePercent: 10,
      defaultUtilityPercent: 30,
      defaultDepositPercent: 50,
      quotationValidDays: 15,
      defaultLeadTimeDays: 20,
      baseCurrency: 'PEN',
      defaultQuoteCurrency: 'PEN',
      pricesIncludeIgv: false,
    });
  });

  it('solo los tableros aplican desperdicio por defecto', () => {
    const applying = PRODUCCION_DEFAULT_MATERIAL_CATEGORIES.filter(
      (c) => c.appliesWaste,
    ).map((c) => c.code);
    expect(applying).toEqual(['tableros']);
  });

  it('incluye tipos de documento y métodos de pago', () => {
    expect(PRODUCCION_DEFAULT_DOCUMENT_TYPES.map((t) => t.code)).toEqual([
      'plano',
      'foto_avance',
      'guia_firmada',
      'ficha_tecnica',
      'otro',
    ]);
    expect(PRODUCCION_DEFAULT_PAYMENT_METHODS.map((m) => m.code)).toEqual([
      'efectivo',
      'transferencia',
      'yape_plin',
      'tarjeta',
    ]);
  });

  it('numeración con los prefijos nuevos; MUE sin año y el resto con año', () => {
    const byPrefix = Object.fromEntries(
      PRODUCCION_DEFAULT_NUMBERING.map((n) => [n.prefix, n.includeYear]),
    );
    expect(byPrefix).toEqual({
      MUE: false,
      OT: true,
      COT: true,
      OC: true,
      PED: true,
      ENT: true,
    });
  });
});
