import {
  allocateConsumedToLines,
  buildWorkOrderMaterialLines,
  finishedStockAfterClose,
  firstFreeWorkOrderCode,
  isWorkOrderOverdue,
  materialLineLimitError,
  netConsumedByMaterial,
  planStageUpdate,
  proposeConsumption,
  stageProgress,
  workOrderCodeFromOrderCode,
} from './work-order-rules';

describe('Reglas de OT', () => {
  it('lista de materiales = BOM efectiva (con desperdicio) × cantidad, redondeo a 4', () => {
    const rows = buildWorkOrderMaterialLines([
      {
        lineKey: 'L1',
        quantity: 3,
        bom: [
          {
            materialId: 'm1',
            description: 'Tablero',
            unit: 'plancha',
            effectiveQty: 1.1,
            unitCost: 150,
          },
          {
            materialId: null,
            description: 'Jaladores',
            unit: 'und',
            effectiveQty: 0.3333,
            unitCost: 12.5,
          },
        ],
      },
    ]);
    expect(rows).toEqual([
      {
        lineKey: 'L1',
        materialId: 'm1',
        description: 'Tablero',
        unit: 'plancha',
        plannedQty: 3.3,
        estUnitCost: 150,
        sortOrder: 0,
      },
      {
        lineKey: 'L1',
        materialId: null,
        description: 'Jaladores',
        unit: 'und',
        plannedQty: 0.9999,
        estUnitCost: 12.5,
        sortOrder: 1,
      },
    ]);
  });

  it('código de OT de pedido hereda número; segunda OT lleva -B, tercera -C', async () => {
    expect(
      workOrderCodeFromOrderCode('PED-2026-QUISPE-0007', 'PED', 'OT'),
    ).toBe('OT-2026-QUISPE-0007');
    expect(workOrderCodeFromOrderCode('VTA-2026-ROJAS-0002', 'PED', 'OT')).toBe(
      'OT-2026-ROJAS-0002',
    );
    const used = new Set(['OT-2026-QUISPE-0007', 'OT-2026-QUISPE-0007-B']);
    await expect(
      firstFreeWorkOrderCode('OT-2026-QUISPE-0007', (c) =>
        Promise.resolve(used.has(c)),
      ),
    ).resolves.toBe('OT-2026-QUISPE-0007-C');
    await expect(
      firstFreeWorkOrderCode('OT-2026-X-0001', () => Promise.resolve(false)),
    ).resolves.toBe('OT-2026-X-0001');
  });

  it('avance = etapas DONE / total; etapa actual = primera no DONE', () => {
    expect(
      stageProgress([
        { stageKey: 'a', status: 'DONE', sortOrder: 0 },
        { stageKey: 'b', status: 'IN_PROGRESS', sortOrder: 1 },
        { stageKey: 'c', status: 'PENDING', sortOrder: 2 },
      ]),
    ).toEqual({ progressPercent: 33.33, currentStageKey: 'b' });
    expect(
      stageProgress([
        { stageKey: 'a', status: 'DONE', sortOrder: 0 },
        { stageKey: 'b', status: 'DONE', sortOrder: 1 },
      ]),
    ).toEqual({ progressPercent: 100, currentStageKey: 'b' });
  });

  it('marcar etapa DONE fija fechas y arranca la siguiente si la OT está en proceso', () => {
    const now = new Date('2026-11-24T15:00:00Z');
    const stages = [
      {
        id: 's1',
        stageKey: 'a',
        sortOrder: 0,
        status: 'IN_PROGRESS' as const,
        startedAt: '2026-11-20T10:00:00.000Z',
        completedAt: null,
      },
      {
        id: 's2',
        stageKey: 'b',
        sortOrder: 1,
        status: 'PENDING' as const,
        startedAt: null,
        completedAt: null,
      },
    ];
    const plan = planStageUpdate(
      stages,
      's1',
      { status: 'DONE', assignee: 'Luis' },
      'IN_PROGRESS',
      now,
    );
    expect(plan.patches).toEqual([
      {
        id: 's1',
        status: 'DONE',
        completedAt: now,
        assignee: 'Luis',
      },
      { id: 's2', status: 'IN_PROGRESS', startedAt: now },
    ]);
    expect(plan.progress).toEqual({
      progressPercent: 50,
      currentStageKey: 'b',
    });
    // Reabrir: limpia completedAt.
    const reopen = planStageUpdate(
      [{ ...stages[0], status: 'DONE', completedAt: now.toISOString() }],
      's1',
      { status: 'IN_PROGRESS' },
      'IN_PROGRESS',
      now,
    );
    expect(reopen.patches[0]).toEqual({
      id: 's1',
      status: 'IN_PROGRESS',
      completedAt: null,
    });
  });

  it('consumido por línea: llena en orden las líneas del mismo material; el resto va a la última', () => {
    const lines = [
      { id: 'l1', materialId: 'm1', plannedQty: 2, sortOrder: 0 },
      { id: 'l2', materialId: 'm1', plannedQty: 3, sortOrder: 1 },
      { id: 'l3', materialId: null, plannedQty: 1, sortOrder: 2 },
    ];
    const consumed = allocateConsumedToLines(lines, [
      { materialId: 'm1', quantity: 4 },
      { materialId: 'm1', quantity: 2.5 },
      { materialId: 'm1', quantity: -0.5 },
    ]);
    expect(consumed.get('l1')).toBe(2);
    expect(consumed.get('l2')).toBe(4);
    expect(consumed.get('l3')).toBe(0);
  });

  it('propuesta = planificado − consumido (≥ 0); sin material: no consumible', () => {
    const rows = proposeConsumption(
      [
        {
          id: 'l1',
          materialId: 'm1',
          description: 'Tablero',
          unit: 'plancha',
          plannedQty: 3.3,
          sortOrder: 0,
        },
        {
          id: 'l2',
          materialId: null,
          description: 'Jaladores',
          unit: 'und',
          plannedQty: 6,
          sortOrder: 1,
        },
      ],
      [{ materialId: 'm1', quantity: 1 }],
      new Map([['m1', 10]]),
    );
    expect(rows).toEqual([
      {
        materialLineId: 'l1',
        materialId: 'm1',
        description: 'Tablero',
        unit: 'plancha',
        plannedQty: 3.3,
        consumedQty: 1,
        proposedQty: 2.3,
        available: 10,
        notConsumable: false,
      },
      {
        materialLineId: 'l2',
        materialId: null,
        description: 'Jaladores',
        unit: 'und',
        plannedQty: 6,
        consumedQty: 0,
        proposedQty: 6,
        available: null,
        notConsumable: true,
      },
    ]);
  });

  it('neto consumido y costo promedio de los consumos de la OT (para devolver)', () => {
    const net = netConsumedByMaterial([
      { materialId: 'm1', quantity: 2, unitCost: 100 },
      { materialId: 'm1', quantity: 2, unitCost: 110 },
      { materialId: 'm1', quantity: -1, unitCost: 105 },
    ]);
    expect(net.get('m1')).toEqual({ netQty: 3, avgUnitCost: 105 });
  });

  it('atrasada: compromiso (o fin planificado) antes de hoy en Lima y no cerrada', () => {
    const now = new Date('2026-11-24T15:00:00Z');
    expect(isWorkOrderOverdue('IN_PROGRESS', '2026-11-23', null, now)).toBe(
      true,
    );
    expect(isWorkOrderOverdue('PENDING', null, '2026-11-20', now)).toBe(true);
    expect(isWorkOrderOverdue('COMPLETED', '2026-11-01', null, now)).toBe(
      false,
    );
    expect(isWorkOrderOverdue('IN_PROGRESS', '2026-11-24', null, now)).toBe(
      false,
    );
  });

  it('stock terminado al cerrar: suma y promedia con el costo real unitario', () => {
    expect(finishedStockAfterClose(3, 420, 2, 1000)).toEqual({
      qty: 5,
      avgCost: 452,
      unitActualCost: 500,
    });
    expect(finishedStockAfterClose(0, 0, 4, 1800)).toEqual({
      qty: 4,
      avgCost: 450,
      unitActualCost: 450,
    });
  });

  it('límites de la lista de materiales frente a lo consumido', () => {
    const lines = [
      {
        id: 'l1',
        materialId: 'm1',
        plannedQty: 2,
        sortOrder: 0,
        unit: 'plancha',
      },
      { id: 'l2', materialId: null, plannedQty: 1, sortOrder: 1, unit: 'und' },
    ];
    const cons = [{ materialId: 'm1', quantity: 1.5 }];
    expect(
      materialLineLimitError(lines, cons, 'l1', {
        kind: 'update',
        plannedQty: 1,
      }),
    ).toEqual({
      status: 400,
      message: 'No se puede planificar menos de lo ya consumido (1.5 plancha)',
    });
    expect(
      materialLineLimitError(lines, cons, 'l1', {
        kind: 'update',
        plannedQty: 1.5,
      }),
    ).toBeNull();
    expect(
      materialLineLimitError(lines, cons, 'l1', {
        kind: 'update',
        materialId: 'm9',
      }),
    ).toMatchObject({ status: 400 });
    expect(
      materialLineLimitError(lines, cons, 'l1', { kind: 'delete' }),
    ).toMatchObject({
      status: 409,
    });
    expect(
      materialLineLimitError(lines, cons, 'l2', { kind: 'delete' }),
    ).toBeNull();
  });
});
