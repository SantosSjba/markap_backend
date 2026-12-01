import { BadRequestException } from '@nestjs/common';
import { ZodValidationPipe } from '../../../../../shared/presentation/pipes/zod-validation.pipe';
import {
  CloseProduccionWorkOrderDto,
  ConsumeProduccionWorkOrderMaterialsDto,
  CreateProduccionWorkOrderDto,
  CreateProduccionWorkOrderExpenseDto,
  CreateProduccionWorkOrderLaborLogDto,
} from './work-order.dto';

const pipe = new ZodValidationPipe();
const run = (metatype: unknown, value: unknown): unknown =>
  pipe.transform(value, {
    type: 'body',
    metatype: metatype as never,
  }) as unknown;

describe('DTOs de OT', () => {
  it('OT de stock: mueble + cantidad > 0; ya no acepta líneas', () => {
    expect(
      run(CreateProduccionWorkOrderDto, { furnitureId: 'f1', quantity: '2' }),
    ).toMatchObject({ furnitureId: 'f1', quantity: 2 });
    expect(() =>
      run(CreateProduccionWorkOrderDto, { furnitureId: 'f1', quantity: 0 }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(CreateProduccionWorkOrderDto, { lines: [{ furnitureId: 'f1' }] }),
    ).toThrow(BadRequestException);
  });

  it('consumo: cada item con línea o material y cantidad > 0', () => {
    expect(
      run(ConsumeProduccionWorkOrderMaterialsDto, {
        items: [{ materialLineId: 'l1', quantity: 1.5 }],
      }),
    ).toMatchObject({ items: [{ materialLineId: 'l1', quantity: 1.5 }] });
    expect(() =>
      run(ConsumeProduccionWorkOrderMaterialsDto, {
        items: [{ quantity: 1 }],
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(ConsumeProduccionWorkOrderMaterialsDto, { items: [] }),
    ).toThrow(BadRequestException);
  });

  it('horas: horas > 0 y fecha; gasto: monto > 0 y moneda válida; cerrar sin cuerpo', () => {
    expect(() =>
      run(CreateProduccionWorkOrderLaborLogDto, {
        workerName: 'Luis',
        workedAt: '2026-11-24',
        hours: 0,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(CreateProduccionWorkOrderExpenseDto, {
        description: 'Flete',
        amount: 10,
        currency: 'GBP',
        incurredAt: '2026-11-24',
      }),
    ).toThrow(BadRequestException);
    expect(run(CloseProduccionWorkOrderDto, undefined)).toEqual({});
  });
});
