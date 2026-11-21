import {
  buildArquitecturaProjectCode,
  suggestClientSurname,
} from './arquitectura-project-code.util';

describe('buildArquitecturaProjectCode', () => {
  it('arma operación + año + tipo (abreviatura) + distrito + apellido', () => {
    expect(
      buildArquitecturaProjectCode(
        {
          year: 2026,
          typeCode: 'MIXED_USE',
          district: 'Cayma',
          clientSurname: 'Torres',
        },
        [],
      ),
    ).toBe('PROYECTO-2026-MIXTO-CAYMA-TORRES');
  });

  it('usa la abreviatura de cada tipo', () => {
    const code = (typeCode: string) =>
      buildArquitecturaProjectCode(
        { year: 2026, typeCode, district: 'Cayma', clientSurname: 'Torres' },
        [],
      );
    expect(code('RESIDENTIAL')).toBe('PROYECTO-2026-RESIDENCIAL-CAYMA-TORRES');
    expect(code('COMMERCIAL')).toBe('PROYECTO-2026-COMERCIAL-CAYMA-TORRES');
    expect(code('INSTITUTIONAL')).toBe(
      'PROYECTO-2026-INSTITUCIONAL-CAYMA-TORRES',
    );
    expect(code('URBAN')).toBe('PROYECTO-2026-URBANO-CAYMA-TORRES');
  });

  it('normaliza partes y omite las vacías', () => {
    expect(
      buildArquitecturaProjectCode(
        {
          year: 2026,
          typeCode: 'RESIDENTIAL',
          district: ' San-Isidro ',
          clientSurname: 'pérez',
        },
        [],
      ),
    ).toBe('PROYECTO-2026-RESIDENCIAL-SAN ISIDRO-PÉREZ');
    expect(buildArquitecturaProjectCode({ year: 2026 }, [])).toBe(
      'PROYECTO-2026',
    );
  });

  it('agrega sufijo si el código ya existe', () => {
    expect(
      buildArquitecturaProjectCode(
        {
          year: 2026,
          typeCode: 'MIXED_USE',
          district: 'Cayma',
          clientSurname: 'Torres',
        },
        ['PROYECTO-2026-MIXTO-CAYMA-TORRES'],
      ),
    ).toBe('PROYECTO-2026-MIXTO-CAYMA-TORRES-2');
  });

  it('toma el apellido paterno de personas y la primera palabra de empresas', () => {
    expect(suggestClientSurname('Ana María Torres Vega')).toBe('Torres');
    expect(suggestClientSurname('Constructora Andina SAC', '20123456789')).toBe(
      'Constructora',
    );
    expect(suggestClientSurname('Prize')).toBe('Prize');
  });
});
