import {
  CONTABILIDAD_SECRETS_KEY_MISSING_MESSAGE,
  ContabilidadSecretsKeyError,
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  parseSecretsKey,
  requireSecretsKey,
} from './contabilidad-secret-cipher';

const HEX_KEY =
  '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';

describe('cifrado de secretos AES-256-GCM', () => {
  it('ida y vuelta con clave hex y base64', () => {
    const key = parseSecretsKey(HEX_KEY)!;
    const b64 = parseSecretsKey(key.toString('base64'))!;
    const payload = encryptSecret('ClaveSOL#2026', key);
    expect(payload.startsWith('v1:')).toBe(true);
    expect(payload).not.toContain('ClaveSOL');
    expect(isEncryptedSecret(payload)).toBe(true);
    expect(decryptSecret(payload, b64)).toBe('ClaveSOL#2026');
  });

  it('IV aleatorio: dos cifrados del mismo texto difieren', () => {
    const key = parseSecretsKey(HEX_KEY)!;
    expect(encryptSecret('x', key)).not.toBe(encryptSecret('x', key));
  });

  it('detecta manipulación (tag GCM)', () => {
    const key = parseSecretsKey(HEX_KEY)!;
    const [v, iv, tag, data] = encryptSecret('secreto', key).split(':');
    const tampered = Buffer.from(data, 'base64');
    tampered[0] ^= 0xff;
    expect(() =>
      decryptSecret(`${v}:${iv}:${tag}:${tampered.toString('base64')}`, key),
    ).toThrow();
  });

  it('sin clave (o con longitud inválida) no se guarda: error en español', () => {
    expect(parseSecretsKey('')).toBeNull();
    expect(parseSecretsKey('corta')).toBeNull();
    expect(() => requireSecretsKey({})).toThrow(ContabilidadSecretsKeyError);
    expect(() => requireSecretsKey({})).toThrow(
      CONTABILIDAD_SECRETS_KEY_MISSING_MESSAGE,
    );
    expect(
      requireSecretsKey({ CONTABILIDAD_SECRETS_KEY: HEX_KEY }),
    ).toHaveLength(32);
  });

  it('valores base64 antiguos no se descifran (deben re-ingresarse)', () => {
    const key = parseSecretsKey(HEX_KEY)!;
    expect(isEncryptedSecret(Buffer.from('abc').toString('base64'))).toBe(
      false,
    );
    expect(() => decryptSecret('YWJj', key)).toThrow(/vuelva a ingresarla/);
  });
});
