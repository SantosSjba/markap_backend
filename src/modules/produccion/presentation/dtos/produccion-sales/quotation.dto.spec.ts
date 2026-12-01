import { BadRequestException } from '@nestjs/common';
import { ZodValidationPipe } from '../../../../../shared/presentation/pipes/zod-validation.pipe';
import {
  UpdateProduccionQuotationDto,
  AcceptProduccionQuotationDto,
  AddProduccionQuotationLineDto,
  CreateProduccionQuotationDto,
  RejectProduccionQuotationDto,
} from './quotation.dto';

const pipe = new ZodValidationPipe();
const run = (metatype: unknown, value: unknown): unknown =>
  pipe.transform(value, {
    type: 'body',
    metatype: metatype as never,
  }) as unknown;

describe('DTOs de cotización', () => {
  it('rechazar sin motivo (o con menos de 3 caracteres) responde 400', () => {
    expect(() => run(RejectProduccionQuotationDto, {})).toThrow(
      BadRequestException,
    );
    expect(() => run(RejectProduccionQuotationDto, { reason: ' a ' })).toThrow(
      BadRequestException,
    );
    expect(
      run(RejectProduccionQuotationDto, { reason: ' Precio alto ' }),
    ).toEqual({
      reason: 'Precio alto',
    });
  });

  it('aceptar admite cuerpo vacío o createOrder', () => {
    expect(run(AcceptProduccionQuotationDto, undefined)).toEqual({});
    expect(run(AcceptProduccionQuotationDto, { createOrder: true })).toEqual({
      createOrder: true,
    });
  });

  it('línea CATALOG exige furnitureId y CUSTOM exige custom', () => {
    expect(() =>
      run(AddProduccionQuotationLineDto, {
        kind: 'CATALOG',
        quantity: 1,
        unitPrice: 1,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(AddProduccionQuotationLineDto, {
        kind: 'CUSTOM',
        quantity: 1,
        unitPrice: 1,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(AddProduccionQuotationLineDto, {
        kind: 'CATALOG',
        furnitureId: 'f1',
        quantity: 0,
        unitPrice: 1,
      }),
    ).toThrow(BadRequestException);
    expect(
      run(AddProduccionQuotationLineDto, {
        kind: 'CUSTOM',
        quantity: '2',
        unitPrice: '10.5',
        discountPercent: 5,
        custom: { name: 'Ropero', category: 'dormitorio', widthCm: 120 },
      }),
    ).toMatchObject({ quantity: 2, unitPrice: 10.5, custom: { widthCm: 120 } });
  });

  it('cabecera valida moneda y tipo de cambio positivo', () => {
    expect(() =>
      run(CreateProduccionQuotationDto, { clientId: 'c1', currency: 'GBP' }),
    ).toThrow(BadRequestException);
    expect(() =>
      run(CreateProduccionQuotationDto, { clientId: 'c1', exchangeRate: 0 }),
    ).toThrow(BadRequestException);
    expect(
      run(CreateProduccionQuotationDto, {
        clientId: 'c1',
        currency: 'USD',
        exchangeRate: '3.75',
        depositPercent: 40,
      }),
    ).toMatchObject({
      currency: 'USD',
      exchangeRate: 3.75,
      depositPercent: 40,
    });
  });

  it('PATCH no admite quitar la vigencia', () => {
    expect(() =>
      run(UpdateProduccionQuotationDto, { validUntil: null }),
    ).toThrow(BadRequestException);
    expect(() => run(UpdateProduccionQuotationDto, { validUntil: '' })).toThrow(
      BadRequestException,
    );
    expect(
      run(UpdateProduccionQuotationDto, { validUntil: '2026-12-31' }),
    ).toEqual({
      validUntil: '2026-12-31',
    });
  });
});
