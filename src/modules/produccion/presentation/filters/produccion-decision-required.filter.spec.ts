import type { ArgumentsHost } from '@nestjs/common';
import { ProduccionDecisionRequiredException } from '../../application/exceptions/produccion-decision-required.exception';
import { ProduccionDecisionRequiredFilter } from './produccion-decision-required.filter';

describe('ProduccionDecisionRequiredFilter', () => {
  it('responde 409 conservando los campos de decisión', () => {
    let status = 0;
    let body: Record<string, unknown> = {};
    const res: {
      status: (code: number) => unknown;
      json: (b: Record<string, unknown>) => void;
    } = {
      status: (code: number) => {
        status = code;
        return res;
      },
      json: (b: Record<string, unknown>) => {
        body = b;
      },
    };
    const host = {
      switchToHttp: () => ({ getResponse: () => res }),
    } as unknown as ArgumentsHost;
    new ProduccionDecisionRequiredFilter().catch(
      new ProduccionDecisionRequiredException('Hay saldo', {
        requiresBalanceOverride: true,
        pending: 50,
        currency: 'PEN',
      }),
      host,
    );
    expect(status).toBe(409);
    expect(body).toMatchObject({
      statusCode: 409,
      message: 'Hay saldo',
      requiresBalanceOverride: true,
      pending: 50,
      currency: 'PEN',
    });
  });
});
