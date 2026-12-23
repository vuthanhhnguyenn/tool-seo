import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

// apps/writer/writer/ai_settings.py reads the same format: change both together.
const VERSION = 'v1';
const deriveKey = (secret: string) =>
  Buffer.from(hkdfSync('sha256', secret, '', 'seo-ai-settings', 32));

/** AES-256-GCM under a key derived from API_KEY, which both services already share. */
export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const data = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return [VERSION, iv.toString('base64'), data.toString('base64')].join(':');
}

/** null when the text was sealed under another secret or was changed. */
export function open(sealed: string, secret: string): string | null {
  try {
    const [version, iv, data] = sealed.split(':');
    if (version !== VERSION) return null;
    const bytes = Buffer.from(data, 'base64');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      deriveKey(secret),
      Buffer.from(iv, 'base64'),
      { authTagLength: 16 },
    );
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([
      decipher.update(bytes.subarray(0, -16)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}
