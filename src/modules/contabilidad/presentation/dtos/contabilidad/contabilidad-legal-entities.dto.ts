import { z } from 'zod';
import {
  booleanInput,
  optionalValue,
  primitiveText,
} from '../../../../../shared/presentation/validation/input-schemas';

const text = (label: string) =>
  z.preprocess(
    primitiveText,
    z.string({ error: `El campo «${label}» debe ser un texto.` }),
  );

const legalEntityShape = {
  code: optionalValue(text('código interno')),
  ruc: optionalValue(text('RUC')),
  legalName: optionalValue(text('razón social')),
  tradeName: optionalValue(text('nombre comercial').nullable()),
  fiscalAddress: optionalValue(text('domicilio fiscal')),
  district: optionalValue(text('distrito')),
  province: optionalValue(text('provincia')),
  department: optionalValue(text('departamento')),
  ubigeoCode: optionalValue(text('ubigeo')),
  isDefault: optionalValue(booleanInput),
  isActive: optionalValue(booleanInput),
};

class LegalEntityFields {
  code?: string;
  ruc?: string;
  legalName?: string;
  tradeName?: string | null;
  fiscalAddress?: string;
  district?: string;
  province?: string;
  department?: string;
  ubigeoCode?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export class CreateContabilidadLegalEntityDto extends LegalEntityFields {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    ...legalEntityShape,
    code: text('código interno'),
    ruc: text('RUC'),
    legalName: text('razón social'),
  });
}

export class UpdateContabilidadLegalEntityDto extends LegalEntityFields {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject(legalEntityShape);
}
