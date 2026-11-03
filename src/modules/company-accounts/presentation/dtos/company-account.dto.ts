import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  booleanInput,
  optionalValue,
  primitiveText,
} from '../../../../shared/presentation/validation/input-schemas';
import {
  BANK_ACCOUNT_TYPES,
  COMPANY_ACCOUNT_KINDS,
  type BankAccountType,
  type CompanyAccountKind,
} from '../../domain/company-account.catalog';

const text = (label: string, max: number) =>
  z.preprocess(
    primitiveText,
    z
      .string({ error: `El campo «${label}» debe ser un texto.` })
      .refine((v) => v.trim().length <= max, {
        error: `El campo «${label}» admite hasta ${max} caracteres.`,
      }),
  );

const fields = {
  kind: z.enum(COMPANY_ACCOUNT_KINDS, {
    error: 'El tipo de cuenta debe ser cuenta bancaria, billetera o caja.',
  }),
  institutionCode: text('entidad', 40),
  institutionName: optionalValue(text('nombre de la entidad', 80)),
  accountType: optionalValue(
    z.enum(BANK_ACCOUNT_TYPES, {
      error: 'La modalidad debe ser ahorros o corriente.',
    }),
  ),
  currency: optionalValue(text('moneda', 3)),
  accountNumber: optionalValue(text('número de cuenta', 40)),
  cci: optionalValue(text('CCI', 30)),
  holderName: text('titular', 120),
  holderDocument: optionalValue(text('documento del titular', 20)),
  alias: optionalValue(text('alias', 60)),
  notes: optionalValue(text('notas', 500)),
  isActive: optionalValue(booleanInput),
};

class CompanyAccountBody {
  @ApiProperty({ enum: COMPANY_ACCOUNT_KINDS })
  kind!: CompanyAccountKind;

  @ApiProperty({
    description:
      'Código del catálogo (BCP, BBVA, YAPE, PLIN, CASH, OTHER_BANK…)',
  })
  institutionCode!: string;

  @ApiPropertyOptional({
    description: 'Nombre de la entidad cuando es «otro»',
    nullable: true,
  })
  institutionName?: string | null;

  @ApiPropertyOptional({ enum: BANK_ACCOUNT_TYPES, nullable: true })
  accountType?: BankAccountType | null;

  @ApiPropertyOptional({ description: 'Moneda (PEN, USD…)', nullable: true })
  currency?: string | null;

  @ApiPropertyOptional({
    description: 'Número de cuenta o celular de la billetera',
    nullable: true,
  })
  accountNumber?: string | null;

  @ApiPropertyOptional({
    description: 'Código de cuenta interbancario (20 dígitos)',
    nullable: true,
  })
  cci?: string | null;

  @ApiProperty({ description: 'Titular de la cuenta' })
  holderName!: string;

  @ApiPropertyOptional({ description: 'DNI o RUC del titular', nullable: true })
  holderDocument?: string | null;

  @ApiPropertyOptional({
    description: 'Nombre corto para reconocerla',
    nullable: true,
  })
  alias?: string | null;

  @ApiPropertyOptional({ nullable: true })
  notes?: string | null;

  @ApiPropertyOptional()
  isActive?: boolean | null;
}

export class CreateCompanyAccountDto extends CompanyAccountBody {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject(fields);
}

export class UpdateCompanyAccountDto extends CompanyAccountBody {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject(fields).partial();
}
