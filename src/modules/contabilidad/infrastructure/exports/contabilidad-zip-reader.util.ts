import { inflateRawSync } from 'zlib';

/**
 * Lector ZIP mínimo (métodos 0 = almacenado y 8 = deflate) para leer la
 * propuesta SIRE descargada de SUNAT. Lee el directorio central; no soporta
 * ZIP64 ni archivos cifrados.
 */
export interface ZipEntry {
  name: string;
  content: Buffer;
}

const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;

export function isZipBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

export function readZipEntries(buffer: Buffer): ZipEntry[] {
  // Fin del directorio central (firma 0x06054b50), buscado desde el final.
  let eocd = -1;
  for (
    let i = buffer.length - 22;
    i >= Math.max(0, buffer.length - 65557);
    i--
  ) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('El archivo ZIP no es válido.');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('El directorio del ZIP está dañado.');
    }
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString('utf8');
    offset += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;

    total += uncompressedSize;
    if (total > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('El contenido del ZIP es demasiado grande.');
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(start, start + compressedSize);
    let content: Buffer;
    if (method === 0) content = Buffer.from(data);
    else if (method === 8)
      content = inflateRawSync(data, {
        maxOutputLength: MAX_UNCOMPRESSED_BYTES,
      });
    else throw new Error(`Método de compresión ZIP no soportado (${method}).`);
    entries.push({ name, content });
  }
  return entries;
}

/** Devuelve el texto del primer .txt del ZIP o el buffer como texto plano. */
export function readTextFromUpload(buffer: Buffer): {
  fileName: string | null;
  text: string;
} {
  if (!isZipBuffer(buffer)) {
    return { fileName: null, text: buffer.toString('utf8') };
  }
  const entry = readZipEntries(buffer).find((e) =>
    e.name.toLowerCase().endsWith('.txt'),
  );
  if (!entry) throw new Error('El ZIP no contiene un archivo .txt.');
  return { fileName: entry.name, text: entry.content.toString('utf8') };
}
