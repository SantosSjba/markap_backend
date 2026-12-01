import { CONTABILIDAD_ACCOUNTS } from '../constants/contabilidad-pcge-accounts';
import {
  buildPcgeRows,
  CONTABILIDAD_PCGE_SEED,
  pcgeAccountTypeForCode,
} from '../constants/contabilidad-pcge.defaults';
import {
  accountEditViolation,
  accountLevelFromCode,
  resolveChildAccountType,
  validateChildAccountCode,
} from './contabilidad-account-rules.util';

const seedByCode = new Map(CONTABILIDAD_PCGE_SEED.map((r) => [r.code, r]));

describe('Plan de cuentas PCGE 2019', () => {
  it('usa los códigos correctos para caja, bancos, ahorros y cuentas por cobrar', () => {
    expect(seedByCode.get('1011')).toMatchObject({
      name: 'Caja',
      parentCode: '101',
      isMovement: true,
      accountType: 'ASSET',
      level: 3,
    });
    expect(seedByCode.get('1041')).toMatchObject({
      name: 'Cuentas corrientes operativas',
      parentCode: '104',
      isMovement: true,
    });
    expect(seedByCode.get('1061')?.name).toBe('Depósitos de ahorro');
    expect(seedByCode.get('1212')).toMatchObject({
      name: 'Emitidas en cartera',
      parentCode: '121',
      isMovement: true,
      accountType: 'ASSET',
    });
    expect(seedByCode.get('121')?.isMovement).toBe(false);
  });

  it('separa IGV e IPM y deja 4011 y 4017 como cuentas título', () => {
    expect(seedByCode.get('4011')?.isMovement).toBe(false);
    expect(seedByCode.get('40111')).toMatchObject({
      parentCode: '4011',
      level: 4,
      isMovement: true,
      accountType: 'LIABILITY',
    });
    expect(seedByCode.get('40112')?.name).toContain('IPM');
    expect(seedByCode.get('4017')).toMatchObject({
      name: 'Impuesto a la renta',
      isMovement: false,
    });
    expect(seedByCode.get('40171')?.parentCode).toBe('4017');
  });

  it('clasifica 79 y el elemento 9 como analíticas (no ingreso ni orden) y 8x como resultado', () => {
    expect(seedByCode.get('79')?.accountType).toBe('ANALYTICAL');
    expect(seedByCode.get('791')?.accountType).toBe('ANALYTICAL');
    expect(seedByCode.get('941')?.accountType).toBe('ANALYTICAL');
    expect(seedByCode.get('89')?.accountType).toBe('RESULT');
    expect(seedByCode.get('891')?.accountType).toBe('RESULT');
    expect(seedByCode.get('881')?.accountType).toBe('EXPENSE');
    expect(seedByCode.get('676')).toMatchObject({
      accountType: 'EXPENSE',
      isMovement: true,
    });
    expect(seedByCode.get('776')).toMatchObject({
      accountType: 'INCOME',
      isMovement: true,
    });
    expect(seedByCode.get('59')?.name).toBe('RESULTADOS ACUMULADOS');
    expect(pcgeAccountTypeForCode('9511')).toBe('ANALYTICAL');
    expect(pcgeAccountTypeForCode('7011')).toBe('INCOME');
  });

  it('tiene niveles y padres coherentes con el código y ninguna cuenta de movimiento con hijas', () => {
    for (const row of CONTABILIDAD_PCGE_SEED) {
      expect(row.level).toBe(row.code.length - 1);
      if (row.parentCode) {
        expect(row.code.startsWith(row.parentCode)).toBe(true);
        expect(seedByCode.get(row.parentCode)?.isMovement).toBe(false);
        expect(row.accountType).toBe(
          seedByCode.get(row.parentCode)?.accountType,
        );
      } else {
        expect(row.code).toHaveLength(2);
      }
    }
    expect(new Set(CONTABILIDAD_PCGE_SEED.map((r) => r.code)).size).toBe(
      CONTABILIDAD_PCGE_SEED.length,
    );
  });

  it('todas las cuentas del mapa CONTABILIDAD_ACCOUNTS existen; las de asiento son de movimiento', () => {
    for (const [key, code] of Object.entries(CONTABILIDAD_ACCOUNTS)) {
      const row = seedByCode.get(code);
      expect({ key, exists: !!row }).toEqual({ key, exists: true });
      if (key !== 'INCOME_TAX')
        expect({ key, movement: row?.isMovement }).toEqual({
          key,
          movement: true,
        });
    }
  });

  it('construye jerarquía desde pares código/nombre', () => {
    const rows = buildPcgeRows([
      ['10', 'EFECTIVO'],
      ['104', 'Cuentas corrientes'],
      ['1041', 'Operativas'],
      ['1042', 'Fines específicos'],
    ]);
    expect(
      rows.map((r) => [
        r.code,
        r.parentCode ?? null,
        r.level,
        r.isMovement,
        r.sortOrder,
      ]),
    ).toEqual([
      ['10', null, 1, false, 0],
      ['104', '10', 2, false, 0],
      ['1041', '104', 3, true, 0],
      ['1042', '104', 3, true, 1],
    ]);
  });
});

describe('Validaciones de edición de cuentas', () => {
  it('exige código = padre + un dígito', () => {
    expect(validateChildAccountCode('10411', '1041')).toBeNull();
    expect(validateChildAccountCode('104111', '1041')).toBe(
      'El código debe ser el de la cuenta padre (1041) más un dígito.',
    );
    expect(validateChildAccountCode('1051', '1041')).toBe(
      'El código debe ser el de la cuenta padre (1041) más un dígito.',
    );
    expect(validateChildAccountCode('10A1', '10')).toBe(
      'El código solo puede contener dígitos.',
    );
    expect(validateChildAccountCode('123456789', '12345678')).toBe(
      'El código admite como máximo 8 dígitos.',
    );
  });

  it('deriva el nivel del código', () => {
    expect(accountLevelFromCode('10')).toBe(1);
    expect(accountLevelFromCode('104')).toBe(2);
    expect(accountLevelFromCode('1041')).toBe(3);
    expect(accountLevelFromCode('40111')).toBe(4);
  });

  it('hereda el tipo de la cuenta padre', () => {
    expect(resolveChildAccountType('ASSET')).toEqual({ accountType: 'ASSET' });
    expect(resolveChildAccountType('ASSET', 'ASSET')).toEqual({
      accountType: 'ASSET',
    });
    expect(resolveChildAccountType('ASSET', 'INCOME')).toEqual({
      error:
        'El tipo de cuenta se hereda de la cuenta padre y no puede ser distinto.',
    });
  });

  it('congela código, tipo y movimiento cuando la cuenta tiene asientos', () => {
    const used = {
      code: '1212',
      accountType: 'ASSET',
      isMovement: true,
      hasMovements: true,
    };
    expect(accountEditViolation(used, { accountType: 'LIABILITY' })).toBe(
      'No puede cambiar el tipo de una cuenta con movimientos.',
    );
    expect(accountEditViolation(used, { isMovement: false })).toBe(
      'No puede cambiar la condición de cuenta de movimiento de una cuenta con movimientos.',
    );
    expect(accountEditViolation(used, { code: '1213' })).toBe(
      'No puede cambiar el código de una cuenta con movimientos.',
    );
    expect(
      accountEditViolation(used, { accountType: 'ASSET', isMovement: true }),
    ).toBeNull();
    expect(
      accountEditViolation(
        { ...used, hasMovements: false },
        { accountType: 'LIABILITY' },
      ),
    ).toBeNull();
  });
});
