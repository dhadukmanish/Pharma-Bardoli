import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from './env';

/**
 * Two-way encryption for a secret the app has to be able to use again - the WhatsApp
 * token, which is sent to the gateway on every message and so cannot be hashed the way a
 * password is.
 *
 * AES-256-GCM, key derived from `SECRET_KEY` in the environment. The key is deliberately
 * NOT in the database: a copy of the database on its own does not reveal the token.
 * Changing `SECRET_KEY` makes everything sealed with the old one unreadable, which for the
 * WhatsApp token means retyping it in Settings - the panel says so rather than failing
 * quietly.
 *
 * The label keeps two different uses of the same `SECRET_KEY` from sharing a key, so a
 * value sealed for one purpose cannot be unsealed as another.
 *
 * Ported from LiveConsole Quote, where it has been in production. Do not "simplify" the
 * label or the GCM tag out of it.
 */
const keyFor = (label: string) =>
  createHash('sha256').update(`${label}:${env.SECRET_KEY}`).digest();

/** `iv.tag.ciphertext`, each part base64. One string, so it fits in a JSON column. */
export const seal = (label: string, plain: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(label), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
};

/**
 * Null rather than a throw: a value sealed with a key that has since changed is an
 * ordinary thing to find, and the caller has to tell the user to enter it again - not
 * fall over.
 */
export const unseal = (label: string, packed: string): string | null => {
  try {
    const [iv, tag, data] = packed.split('.').map((p) => Buffer.from(p, 'base64'));
    if (!iv || !tag || !data) return null;
    const decipher = createDecipheriv('aes-256-gcm', keyFor(label), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
};
