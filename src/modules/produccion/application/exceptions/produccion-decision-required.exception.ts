import { ConflictException } from '@nestjs/common';

/**
 * 409 que pide una decisión del usuario y lleva datos extra en el cuerpo
 * (p. ej. `requiresRefundDecision`, `requiresBalanceOverride`). El filtro
 * `ProduccionDecisionRequiredFilter` de los controladores conserva esos campos.
 */
export class ProduccionDecisionRequiredException extends ConflictException {
  constructor(
    message: string,
    readonly payload: Record<string, unknown>,
  ) {
    super({ statusCode: 409, message, ...payload });
  }
}
