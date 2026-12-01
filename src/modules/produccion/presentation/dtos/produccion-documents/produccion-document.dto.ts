import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import { primitiveText } from '../../../../../shared/presentation/validation/input-schemas';

const text = (label: string, max = 500) =>
  z.preprocess(
    primitiveText,
    z
      .string({ error: `El campo «${label}» debe ser un texto.` })
      .max(max, { error: `El campo «${label}» es demasiado largo.` }),
  );
const optionalText = (label: string, max = 500) => text(label, max).nullish();

/** Vínculos: como mucho uno; se valida en el caso de uso (400 con mensaje claro). */
const linkShape = {
  orderId: optionalText('pedido', 100),
  workOrderId: optionalText('orden de trabajo', 100),
  quotationId: optionalText('cotización', 100),
  furnitureId: optionalText('mueble', 100),
  supplierId: optionalText('proveedor', 100),
};

class LinkDocs {
  @ApiPropertyOptional({ description: 'Máximo un vínculo por documento' })
  orderId?: string | null;

  @ApiPropertyOptional()
  workOrderId?: string | null;

  @ApiPropertyOptional()
  quotationId?: string | null;

  @ApiPropertyOptional()
  furnitureId?: string | null;

  @ApiPropertyOptional()
  supplierId?: string | null;
}

/**
 * Registrar documento. Se envía como multipart (campo `file` + estos campos)
 * o como JSON con `archivoId` de un archivo ya subido (o `fileUrl` http/https).
 */
export class CreateProduccionDocumentDto extends LinkDocs {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    docType: text('tipo de documento', 60),
    title: text('título', 300),
    notes: optionalText('notas', 4000),
    archivoId: optionalText('archivo', 100),
    fileUrl: optionalText('enlace', 4000),
    ...linkShape,
  });

  @ApiProperty({ description: 'Código de un tipo activo de la configuración' })
  docType!: string;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional()
  notes?: string | null;

  @ApiPropertyOptional({
    description: 'Archivo ya subido (alternativa a `file`)',
  })
  archivoId?: string | null;

  @ApiPropertyOptional()
  fileUrl?: string | null;
}

export class UpdateProduccionDocumentDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.strictObject({
    title: text('título', 300).optional(),
    docType: text('tipo de documento', 60).optional(),
    notes: optionalText('notas', 4000),
  });

  @ApiPropertyOptional()
  title?: string;

  @ApiPropertyOptional()
  docType?: string;

  @ApiPropertyOptional()
  notes?: string | null;
}

export class ProduccionSignedGuideDto {
  static readonly isZodDto = true;
  static readonly schema: z.ZodType = z.preprocess(
    (v) => v ?? {},
    z.strictObject({ archivoId: optionalText('archivo', 100) }),
  );

  @ApiPropertyOptional({
    description: 'Archivo ya subido; alternativa al campo multipart `file`',
  })
  archivoId?: string | null;
}
