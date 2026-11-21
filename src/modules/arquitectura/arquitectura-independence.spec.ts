import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/** Recorre recursivamente los .ts del módulo (incluido este spec se excluye). */
function listTsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return listTsFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}

describe('Arquitectura es independiente de Interiorismo', () => {
  it('ningún archivo del módulo importa ni referencia Interiorismo', () => {
    const self = __filename;
    // Cualquier mención (import, require, import(), ruta HTTP, slug o clase Interior*) delata un acoplamiento.
    const patterns = [/interiorismo/i, /\bInterior[A-Z]/, /\binterior[-_]/];
    const offenders = listTsFiles(__dirname)
      .filter((f) => f !== self)
      .filter((f) => {
        const src = readFileSync(f, 'utf8');
        return patterns.some((p) => p.test(src));
      })
      .map((f) => f.replace(__dirname, ''));
    expect(offenders).toEqual([]);
  });
});
