import { BadRequestException } from '@nestjs/common';
import { PRODUCCION_CURRENCY_CODES } from '../../../domain/constants/produccion-config.defaults';
import type {
  ProduccionConfigRepository,
  ProduccionCurrencyCode,
} from '../../../domain/repositories/produccion-config.repository';
import { limaTodayIso } from '../../../domain/sales/quotation-rules';
import { buildProduccionCode } from '../../../domain/utils/produccion-code.util';

export const SLUG = 'produccion';

export function assertProduccion(slug: string) {
  if (slug.trim() !== SLUG) {
    throw new BadRequestException(
      'Solo aplica para applicationSlug produccion',
    );
  }
}

export function parseCurrency(
  value: string | null | undefined,
): ProduccionCurrencyCode | null {
  const v = value?.trim().toUpperCase();
  if (!v) return null;
  if (!(PRODUCCION_CURRENCY_CODES as readonly string[]).includes(v)) {
    throw new BadRequestException('La moneda debe ser PEN, USD o EUR');
  }
  return v as ProduccionCurrencyCode;
}

/** Año de los códigos según la fecha de Lima. */
export const limaYear = (): number => Number(limaTodayIso().slice(0, 4));

/**
 * `<PREFIJO>-<año Lima>-<PARTE>-nnnn` con el correlativo de la serie; salta códigos ya usados.
 */
export async function allocateProduccionCode(
  config: Pick<ProduccionConfigRepository, 'allocateNextNumber'>,
  applicationId: string,
  key: string,
  prefix: string,
  party: string,
  exists: (code: string) => Promise<boolean>,
): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const seq = await config.allocateNextNumber(applicationId, key);
    const code = buildProduccionCode({ prefix, year: limaYear(), party, seq });
    if (!(await exists(code))) return code;
  }
  throw new BadRequestException('No se pudo generar un código libre');
}

/** Prefijo configurado de la serie (o el valor por defecto). */
export async function seriesPrefix(
  config: Pick<ProduccionConfigRepository, 'listNumberingSeries'>,
  applicationId: string,
  key: string,
  fallback: string,
): Promise<string> {
  const series = (await config.listNumberingSeries(applicationId)).find(
    (x) => x.seriesKey === key,
  );
  return series?.prefix?.trim() || fallback;
}
