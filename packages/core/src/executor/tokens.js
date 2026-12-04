// Compact HMAC-SHA256 tokens for service-to-service calls and demo sessions.
// Format: base64url(json claims).base64url(signature). Claims carry `exp` (ms epoch).
import { createHmac, timingSafeEqual } from 'node:crypto';

const b64 = (buf) => Buffer.from(buf).toString('base64url');

export function signToken(claims, secret, { ttlMs = 60_000 } = {}) {
  if (!secret || secret.length < 16) throw new Error('token secret must be at least 16 characters');
  const body = b64(JSON.stringify({ ...claims, exp: claims.exp ?? Date.now() + ttlMs }));
  const sig = b64(createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

/** @returns {object|null} the claims, or null when the token is invalid or expired */
export function verifyToken(token, secret) {
  try {
    const [body, sig] = String(token ?? '').split('.');
    if (!body || !sig) return null;
    const expected = createHmac('sha256', secret).update(body).digest();
    const given = Buffer.from(sig, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof claims.exp !== 'number' || claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}
