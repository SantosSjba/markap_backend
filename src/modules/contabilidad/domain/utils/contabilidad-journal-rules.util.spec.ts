import {
  journalReversalViolation,
  resolveReversalDate,
  reversalDateViolation,
} from './contabilidad-journal-rules.util';

const posted = {
  status: 'POSTED',
  entryKind: 'NORMAL',
  reversalOfId: null,
  linkedSources: [] as string[],
};

describe('Reglas de reversión de asientos', () => {
  it('permite revertir un asiento manual contabilizado', () => {
    expect(journalReversalViolation(posted, 'MANUAL')).toBeNull();
  });

  it('no revierte borradores ni asientos ya reversados', () => {
    expect(
      journalReversalViolation({ ...posted, status: 'DRAFT' }, 'MANUAL'),
    ).toBe('Solo se pueden revertir asientos contabilizados.');
    expect(
      journalReversalViolation({ ...posted, status: 'REVERSED' }, 'DOCUMENT'),
    ).toBe('El asiento ya fue revertido.');
  });

  it('nunca revierte una reversión', () => {
    expect(
      journalReversalViolation(
        { ...posted, entryKind: 'REVERSION', reversalOfId: 'orig' },
        'MANUAL',
      ),
    ).toBe('No se puede revertir un asiento de reversión.');
    expect(
      journalReversalViolation({ ...posted, reversalOfId: 'orig' }, 'DOCUMENT'),
    ).toBe('No se puede revertir un asiento de reversión.');
  });

  it('rechaza la reversión manual de asientos de documentos y explica el camino', () => {
    expect(
      journalReversalViolation(
        { ...posted, linkedSources: ['SALES_INVOICE'] },
        'MANUAL',
      ),
    ).toBe(
      'Este asiento fue generado por comprobante de venta. Para revertirlo, anule el documento de origen: la anulación revierte el asiento y actualiza el registro.',
    );
    expect(
      journalReversalViolation(
        { ...posted, linkedSources: ['SALES_INVOICE'] },
        'DOCUMENT',
      ),
    ).toBeNull();
  });

  it('los asientos de cierre y apertura solo se deshacen reabriendo el periodo', () => {
    for (const entryKind of ['CIERRE', 'APERTURA', 'DESTINO']) {
      expect(journalReversalViolation({ ...posted, entryKind }, 'MANUAL')).toBe(
        'Los asientos de cierre y apertura se deshacen reabriendo el periodo, no revirtiéndolos.',
      );
      expect(
        journalReversalViolation({ ...posted, entryKind }, 'CLOSING'),
      ).toBeNull();
    }
  });

  it('fecha de reversión: la pedida, la original si su periodo está abierto o la de hoy', () => {
    const base = { originalDate: '2026-10-15', today: '2026-12-01' };
    expect(
      resolveReversalDate({
        ...base,
        requestedDate: '2026-11-30',
        originalPeriodOpen: false,
      }),
    ).toBe('2026-11-30');
    expect(resolveReversalDate({ ...base, originalPeriodOpen: true })).toBe(
      '2026-10-15',
    );
    expect(resolveReversalDate({ ...base, originalPeriodOpen: false })).toBe(
      '2026-12-01',
    );
    expect(reversalDateViolation('2026-10-14', '2026-10-15')).toBe(
      'La fecha de la reversión no puede ser anterior a la del asiento original.',
    );
    expect(reversalDateViolation('2026-10-15', '2026-10-15')).toBeNull();
  });
});
