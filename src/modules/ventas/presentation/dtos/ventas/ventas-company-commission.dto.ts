import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  amountInput,
  isProvided,
  isoDateInput,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';
import {
  COMPANY_COMMISSION_CALCULATION_TYPES,
  type CompanyCommissionCalculationType,
} from '../../../domain/entities/ventas-company-commission.entity';

/** PUT /ventas-company-commissions/closings/:closingId */
export class UpsertCompanyCommissionDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    calculationType: z.enum(COMPANY_COMMISSION_CALCULATION_TYPES, {
      error: 'El cálculo debe ser porcentaje o monto fijo.',
    }),
    percentApplied: optionalValue(amountInput),
    amount: optionalValue(amountInput),
    dueDate: optionalValue(isoDateInput),
    notes: optionalValue(
      z
        .string({ error: 'El campo «notas» debe ser un texto.' })
        .max(500, { error: 'Las notas admiten hasta 500 caracteres.' }),
    ),
  });

  @ApiProperty({ enum: COMPANY_COMMISSION_CALCULATION_TYPES })
  calculationType!: CompanyCommissionCalculationType;

  @ApiPropertyOptional({
    description: '% sobre el precio final (PERCENT)',
    nullable: true,
  })
  percentApplied?: number | string | null;

  @ApiPropertyOptional({ description: 'Monto (FIXED)', nullable: true })
  amount?: number | string | null;

  @ApiPropertyOptional({
    description: 'Fecha estimada de cobro (YYYY-MM-DD)',
    nullable: true,
  })
  dueDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  notes?: string | null;
}

/** PATCH /ventas-company-commissions/:id/mark-collected */
export class MarkCompanyCommissionCollectedDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    paidAt: isoDateInput,
    accountId: z.preprocess(
      primitiveText,
      z
        .string({ error: 'Selecciona la cuenta donde ingresó.' })
        .refine(isProvided, { error: 'Selecciona la cuenta donde ingresó.' }),
    ),
  });

  @ApiProperty({ description: 'Fecha efectiva de cobro (YYYY-MM-DD)' })
  paidAt!: string;

  @ApiProperty({ description: 'Cuenta de la empresa donde ingresó' })
  accountId!: string;
}
