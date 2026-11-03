import {
  NO_ACCOUNT_LABEL,
  companyAccountLabel,
  sumByCompanyAccount,
} from './company-account.catalog';

describe('companyAccountLabel', () => {
  it('muestra el alias con la entidad y los últimos 4 dígitos', () => {
    expect(
      companyAccountLabel({
        institutionCode: 'BBVA',
        institutionName: null,
        accountNumber: '0011-0123-0200456789',
        alias: 'Cuenta soles',
      }),
    ).toBe('Cuenta soles (BBVA Perú ···6789)');
  });

  it('usa el nombre escrito cuando la entidad es «otro» y omite números en caja', () => {
    expect(
      companyAccountLabel({
        institutionCode: 'OTHER_WALLET',
        institutionName: 'Lukita',
        accountNumber: '987654321',
        alias: null,
      }),
    ).toBe('Lukita ···4321');
    expect(
      companyAccountLabel({
        institutionCode: 'CASH',
        institutionName: null,
        accountNumber: null,
        alias: null,
      }),
    ).toBe('Caja / efectivo');
  });
});

describe('sumByCompanyAccount', () => {
  const bcp = {
    id: 'a',
    kind: 'BANK_ACCOUNT',
    label: 'BCP ···1111',
    currency: 'PEN',
  };
  it('agrupa por cuenta y moneda sin mezclar monedas; sin cuenta va al final', () => {
    expect(
      sumByCompanyAccount([
        { account: bcp, currency: 'PEN', amount: 100.1 },
        { account: null, currency: 'PEN', amount: 500 },
        { account: bcp, currency: 'PEN', amount: 50.2 },
        { account: bcp, currency: 'USD', amount: 30 },
      ]),
    ).toEqual([
      {
        accountId: 'a',
        label: 'BCP ···1111',
        currency: 'PEN',
        count: 2,
        amount: 150.3,
      },
      {
        accountId: null,
        label: NO_ACCOUNT_LABEL,
        currency: 'PEN',
        count: 1,
        amount: 500,
      },
      {
        accountId: 'a',
        label: 'BCP ···1111',
        currency: 'USD',
        count: 1,
        amount: 30,
      },
    ]);
  });
});
