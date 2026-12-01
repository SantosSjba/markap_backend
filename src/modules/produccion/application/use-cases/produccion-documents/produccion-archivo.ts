import { BadRequestException } from '@nestjs/common';
import { FileStoragePort } from '../../../../../shared/application/ports/file-storage.port';

export const PRODUCCION_ARCHIVO_INVALID_MESSAGE = 'Archivo no válido';

/** El archivo existe y fue subido por Producción (módulos `produccion-*`); si no, 400. */
export async function assertProduccionArchivo(
  storage: FileStoragePort,
  archivoId: string,
): Promise<void> {
  const meta = await storage.findByIdWithMeta(archivoId);
  if (!meta || !meta.module.startsWith('produccion-'))
    throw new BadRequestException(PRODUCCION_ARCHIVO_INVALID_MESSAGE);
}
