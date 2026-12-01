import { buildProduccionCode, codePartyFromName } from './produccion-code.util';

describe('produccion-code.util', () => {
  it('construye códigos', () => {
    expect(
      buildProduccionCode({
        prefix: 'PED',
        year: 2026,
        party: 'Quispe',
        seq: 7,
      }),
    ).toBe('PED-2026-QUISPE-0007');
    expect(
      buildProduccionCode({
        prefix: 'COT',
        year: 2026,
        party: 'Quispe',
        seq: 12,
        suffix: 'V2',
      }),
    ).toBe('COT-2026-QUISPE-0012-V2');
    expect(
      buildProduccionCode({ prefix: 'MUE', party: 'Comedor', seq: 4 }),
    ).toBe('MUE-COMEDOR-0004');
    expect(
      buildProduccionCode({ prefix: 'OT', year: null, party: '', seq: 12345 }),
    ).toBe('OT-12345');
  });
  it('normaliza y limita la parte a 12 caracteres', () => {
    expect(
      buildProduccionCode({
        prefix: 'PED',
        year: 2026,
        party: 'Peña-Núñez Hnos. SAC',
        seq: 1,
      }),
    ).toBe('PED-2026-PENANUNEZHNO-0001');
  });
  it('codePartyFromName', () => {
    expect(codePartyFromName('Maderera San José S.A.C.', true)).toBe(
      'MADERERA',
    );
    expect(codePartyFromName('La Casa del Mueble SAC', true)).toBe('CASA');
    expect(codePartyFromName('Ana Pérez Quispe', false)).toBe('PEREZ');
    expect(codePartyFromName('Juan Carlos Pérez Quispe', false)).toBe('PEREZ');
    expect(codePartyFromName('Pérez Quispe', false)).toBe('QUISPE');
    expect(codePartyFromName('Quispe', false)).toBe('QUISPE');
    expect(codePartyFromName('  ', false)).toBe('SN');
    expect(codePartyFromName('', true)).toBe('SN');
    expect(codePartyFromName('!!! ---', false)).toBe('SN');
    expect(codePartyFromName('123', true)).toBe('N123');
    expect(codePartyFromName('Ana 1234567890123', false)).toBe('N12345678901');
  });
});

describe('legal tokens', () => {
  it('omite SCRL/SAS/LTDA/SACA', () => {
    expect(codePartyFromName('SAS Maderas', true)).toBe('MADERAS');
    expect(codePartyFromName('Ltda Muebles', true)).toBe('MUEBLES');
  });
});
