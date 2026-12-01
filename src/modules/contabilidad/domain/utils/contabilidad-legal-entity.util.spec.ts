import { normalizeLegalEntityInput } from './contabilidad-legal-entity.util';

describe('normalizeLegalEntityInput', () => {
  it('acepta un RUC válido (módulo 11) y normaliza código y textos', () => {
    const result = normalizeLegalEntityInput(
      {
        code: ' main2 ',
        ruc: '20601234565',
        legalName: '  MARKAP DEMO S.A.C. ',
        tradeName: '  ',
        ubigeoCode: '150122',
        fiscalAddress: ' Av. Ejemplo 123 ',
      },
      'create',
    );
    expect(result).toEqual({
      value: {
        code: 'MAIN2',
        ruc: '20601234565',
        legalName: 'MARKAP DEMO S.A.C.',
        tradeName: null,
        ubigeoCode: '150122',
        fiscalAddress: 'Av. Ejemplo 123',
      },
    });
  });

  it('rechaza un RUC con dígito verificador incorrecto', () => {
    expect(
      normalizeLegalEntityInput(
        { code: 'X1', ruc: '20601234566', legalName: 'X' },
        'create',
      ),
    ).toEqual({
      error: 'RUC inválido. Verifique el número y el dígito verificador.',
    });
  });

  it('exige RUC, código y razón social al crear', () => {
    expect(normalizeLegalEntityInput({}, 'create')).toEqual({
      error: 'El RUC es obligatorio.',
    });
    expect(
      normalizeLegalEntityInput({ ruc: '20601234565', code: 'A' }, 'create'),
    ).toHaveProperty('error');
    expect(
      normalizeLegalEntityInput(
        { ruc: '20601234565', code: 'AB', legalName: ' ' },
        'create',
      ),
    ).toEqual({ error: 'La razón social es obligatoria.' });
  });

  it('valida ubigeo de 6 dígitos y permite vacío', () => {
    expect(normalizeLegalEntityInput({ ubigeoCode: '1501' }, 'update')).toEqual(
      { error: 'El ubigeo debe tener 6 dígitos.' },
    );
    expect(normalizeLegalEntityInput({ ubigeoCode: '' }, 'update')).toEqual({
      value: { ubigeoCode: '' },
    });
  });

  it('en edición solo devuelve los campos enviados', () => {
    expect(
      normalizeLegalEntityInput(
        { isActive: false, district: ' Lince ' },
        'update',
      ),
    ).toEqual({ value: { isActive: false, district: 'Lince' } });
    expect(normalizeLegalEntityInput({}, 'update')).toEqual({
      error: 'Envíe al menos un campo a actualizar.',
    });
  });

  it('no permite marcar como principal una empresa inactiva', () => {
    expect(
      normalizeLegalEntityInput({ isDefault: true, isActive: false }, 'update'),
    ).toEqual({ error: 'La empresa principal no puede quedar inactiva.' });
  });
});
