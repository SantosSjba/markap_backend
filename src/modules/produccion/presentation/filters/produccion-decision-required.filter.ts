import { ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { ProduccionDecisionRequiredException } from '../../application/exceptions/produccion-decision-required.exception';

/**
 * El filtro global solo devuelve `statusCode` y `message`; este conserva además los
 * campos de decisión (`requiresRefundDecision`, `requiresBalanceOverride`, `pending`…).
 */
@Catch(ProduccionDecisionRequiredException)
export class ProduccionDecisionRequiredFilter implements ExceptionFilter {
  catch(exception: ProduccionDecisionRequiredException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    response.status(409).json({
      ...exception.payload,
      statusCode: 409,
      message: exception.message,
      timestamp: new Date().toISOString(),
    });
  }
}
