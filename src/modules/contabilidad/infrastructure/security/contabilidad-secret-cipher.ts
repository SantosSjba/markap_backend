import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { BusinessRuleException } from '../../../../shared/domain/exceptions/domain.exception';

/**
 * Cifrado de secretos de Contabilidad (clave SOL, token del proveedor CPE) con
 * AES-256-GCM. La clave viene de la variable de entorno CONTABILIDAD_SECRETS_KEY:
 * 32 bytes codificados en base64 (44 caracteres) o hex (64 caracteres).
 *
 * Formato almacenado: `v1:<iv base64>:<authTag base64>:<cifrado base64>`.
 */
export const CONTABILIDAD_SECRETS_KEY_ENV = 'CONTABILIDAD_SECRETS_KEY';
export const CONTABILIDAD_SECRET_PREFIX = 'v1:';
/** Máscara fija: nunca revela caracteres reales del secreto. */
export const CONTABILIDAD_SECRET_MASK = '••••••••';

export const CONTABILIDAD_SECRETS_KEY_MISSING_MESSAGE =
  'No se puede guardar la credencial: el servidor no tiene configurada la clave de cifrado CONTABILIDAD_SECRETS_KEY (32 bytes en base64 o hex). Solicite al administrador que la configure.';

/** Se traduce a HTTP 422 con el mensaje en español (DomainException). */
export class ContabilidadSecretsKeyError extends BusinessRuleException {
  constructor(message = CONTABILIDAD_SECRETS_KEY_MISSING_MESSAGE) {
    super(message);
  }
}

/** Interpreta la clave (base64 o hex). Devuelve null si falta o no mide 32 bytes. */
export function parseSecretsKey(raw: string | null | undefined): Buffer | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex');
  try {
    const buf = Buffer.from(value, 'base64');
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

export function loadSecretsKeyFromEnv(
  env: Record<string, string | undefined> = process.env,
): Buffer | null {
  return parseSecretsKey(env[CONTABILIDAD_SECRETS_KEY_ENV]);
}

export function requireSecretsKey(
  env: Record<string, string | undefined> = process.env,
): Buffer {
  const key = loadSecretsKeyFromEnv(env);
  if (!key) throw new ContabilidadSecretsKeyError();
  return key;
}

export function encryptSecret(plain: string, key: Buffer): string {
  if (key.length !== 32) throw new ContabilidadSecretsKeyError();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${CONTABILIDAD_SECRET_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${data.toString('base64')}`;
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return !!value && value.startsWith(CONTABILIDAD_SECRET_PREFIX);
}

export function decryptSecret(payload: string, key: Buffer): string {
  if (!isEncryptedSecret(payload)) {
    throw new Error(
      'La credencial guardada no está cifrada; vuelva a ingresarla.',
    );
  }
  const [, ivB64, tagB64, dataB64] = payload.split(':');
  if (!ivB64 || !tagB64 || dataB64 === undefined) {
    throw new Error('La credencial cifrada tiene un formato no válido.');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}
