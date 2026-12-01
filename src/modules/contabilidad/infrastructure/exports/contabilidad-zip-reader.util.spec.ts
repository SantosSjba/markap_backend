import { crc32, deflateRawSync } from 'zlib';
import {
  readTextFromUpload,
  readZipEntries,
} from './contabilidad-zip-reader.util';

/** ZIP mínimo de un archivo (deflate) para la prueba. */
function makeZip(name: string, text: string): Buffer {
  const data = Buffer.from(text, 'utf8');
  const compressed = deflateRawSync(data);
  const nameBuf = Buffer.from(name, 'utf8');
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  const localPart = Buffer.concat([local, nameBuf, compressed]);
  const centralPart = Buffer.concat([central, nameBuf]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(centralPart.length, 12);
  end.writeUInt32LE(localPart.length, 16);
  return Buffer.concat([localPart, centralPart, end]);
}

describe('lector ZIP de la propuesta SIRE', () => {
  it('lee el TXT dentro de un ZIP (deflate)', () => {
    const content = 'linea1|\r\nlinea2|\r\n'.repeat(50);
    const zip = makeZip('propuesta.txt', content);
    expect(readZipEntries(zip)).toHaveLength(1);
    expect(readTextFromUpload(zip)).toEqual({
      fileName: 'propuesta.txt',
      text: content,
    });
  });

  it('un TXT plano se devuelve tal cual', () => {
    expect(readTextFromUpload(Buffer.from('a|b|', 'utf8'))).toEqual({
      fileName: null,
      text: 'a|b|',
    });
  });

  it('ZIP dañado produce error en español', () => {
    const bad = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.alloc(30),
    ]);
    expect(() => readTextFromUpload(bad)).toThrow(
      'El archivo ZIP no es válido.',
    );
  });
});
