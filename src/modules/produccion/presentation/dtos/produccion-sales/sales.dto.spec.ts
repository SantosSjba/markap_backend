import { BadRequestException } from '@nestjs/common';
import { ZodValidationPipe } from '../../../../../shared/presentation/pipes/zod-validation.pipe';
import {
  AddProduccionOrderLineDto,
  CancelProduccionOrderDto,
  CreateProduccionDeliveryDto,
  CreateProduccionOrderDto,
  CreateProduccionOrderPaymentDto,
  MarkProduccionDeliveryDeliveredDto,
  UpdateProduccionOrderPaymentDto,
} from './sales.dto';

const pipe = new ZodValidationPipe();
const run = (metatype: unknown, value: unknown): unknown =>
  pipe.transform(value, {
    type: 'body',
    metatype: metatype as never,
  }) as unknown;

describe('DTOs de pedidos, pagos y entregas', () => {
  it('pedido directo: no acepta líneas en la cabecera (van por /lines)', () => {
    expect(
      run(CreateProduccionOrderDto, {
        clientId: 'c1',
        currency: 'USD',
        exchangeRate: 3.7,
      }),
    ).toMatchObject({
      clientId: 'c1',
      currency: 'USD',
      exchangeRate: 3.7,
    });
    expect(() =>
      run(CreateProduccionOrderDto, { clientId: 'c1', lines: [] }),
    ).toThrow(BadRequestException);
  });

  it('línea fromStock solo en CATALOG', () => {
    expect(
      run(AddProduccionOrderLineDto, {
        kind: 'CATALOG',
        furnitureId: 'f1',
        quantity: 1,
        unitPrice: 10,
        fromStock: true,
      }),
    ).toMatchObject({ fromStock: true });
    expect(() =>
      run(AddProduccionOrderLineDto, {
        kind: 'CUSTOM',
        custom: { name: 'Rack', category: 'sala' },
        quantity: 1,
        unitPrice: 10,
        fromStock: true,
      }),
    ).toThrow(BadRequestException);
  });

  it('pago: monto > 0, moneda obligatoria; PATCH no permite cambiar monto', () => {
    expect(() =>
      run(CreateProduccionOrderPaymentDto, {
        kind: 'DEPOSIT',
        amount: 0,
        currency: 'PEN',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(CreateProduccionOrderPaymentDto, { kind: 'DEPOSIT', amount: 10 }),
    ).toThrow(BadRequestException);
    expect(() => run(UpdateProduccionOrderPaymentDto, { amount: 10 })).toThrow(
      BadRequestException,
    );
  });

  it('cancelar y marcar entregada admiten cuerpo vacío', () => {
    expect(run(CancelProduccionOrderDto, undefined)).toEqual({});
    expect(run(MarkProduccionDeliveryDeliveredDto, undefined)).toEqual({});
    expect(() =>
      run(CancelProduccionOrderDto, { refundDecision: 'MAYBE' }),
    ).toThrow(BadRequestException);
  });

  it('entrega: al menos una línea con cantidad > 0', () => {
    expect(() =>
      run(CreateProduccionDeliveryDto, { orderId: 'o1', lines: [] }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(CreateProduccionDeliveryDto, {
        orderId: 'o1',
        lines: [{ orderLineId: 'l1', quantity: 0 }],
      }),
    ).toThrow(BadRequestException);
    expect(
      run(CreateProduccionDeliveryDto, {
        orderId: 'o1',
        deliveryType: 'PICKUP',
        lines: [{ orderLineId: 'l1', quantity: 1 }],
      }),
    ).toMatchObject({
      deliveryType: 'PICKUP',
      lines: [{ orderLineId: 'l1', quantity: 1 }],
    });
  });
});
