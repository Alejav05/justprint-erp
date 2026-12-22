// Cifrado de secretos que hay que poder volver a mostrar (por ejemplo, el token de un agente de contadores).
// AES-256-GCM. La clave sale de TOKENS_CLAVE o, si no está, de un archivo que se crea solo en la carpeta de archivos.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

let clave = null;
function obtenerClave() {
  if (clave) return clave;
  let base = process.env.TOKENS_CLAVE?.trim();
  if (!base) {
    const f = path.join(config.archivosDir, '.clave-tokens');
    try { base = fs.readFileSync(f, 'utf8').trim(); } catch {
      base = crypto.randomBytes(32).toString('base64url');
      fs.mkdirSync(config.archivosDir, { recursive: true });
      fs.writeFileSync(f, base, { mode: 0o600, flag: 'wx' });
    }
  }
  clave = crypto.createHash('sha256').update(base).digest();
  return clave;
}

/** Texto → "v1.iv.tag.datos" en base64url. */
export function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', obtenerClave(), iv);
  const datos = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), datos].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.');
}

/** Devuelve el texto, o null si no se puede descifrar (otra clave, dato roto). */
export function descifrar(cifrado) {
  try {
    const [v, iv, tag, datos] = String(cifrado ?? '').split('.');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', obtenerClave(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(datos, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}
