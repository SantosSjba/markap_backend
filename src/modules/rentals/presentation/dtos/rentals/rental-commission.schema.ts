import { z } from 'zod';
import {
  isoDateInput,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';
import { RENTAL_COMMISSION_STATUSES } from '../../../domain/utils/rental-commission.util';

/** Estado del cobro de la comisión (form-data o JSON). */
export const commissionStatusInput = z
  .preprocess(
    (value: unknown) => (value === '' ? undefined : primitiveText(value)),
    z.enum(RENTAL_COMMISSION_STATUSES, {
      error: 'El campo «estado de la comisión» no es una opción permitida.',
    }),
  )
  .optional();

/** Fecha opcional; vacío o null la borra. */
export const commissionDateInput = z.preprocess(
  (value: unknown) => (value === '' ? null : value),
  isoDateInput.nullish(),
);

/** Cuenta de la empresa del cobro; vacío o null la borra. */
export const commissionAccountInput = z.preprocess(
  (value: unknown) => (value === '' ? null : primitiveText(value)),
  z
    .string({ error: 'El campo «cuenta de la comisión» debe ser un texto.' })
    .max(64, { error: 'El campo «cuenta de la comisión» no es válido.' })
    .nullish(),
);
