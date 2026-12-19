// Dashboard authentication: HTTP Basic, any username, password =
// DASHBOARD_PASSWORD secret. Browsers (including mobile Chrome) prompt once
// and remember it for the session. Comparison is on SHA-256 digests so it is
// constant-time and length-independent.

const enc = new TextEncoder();

async function digest(s) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

export async function passwordMatches(given, expected) {
  if (typeof given !== 'string' || !expected) return false;
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Returns the password from an `Authorization: Basic …` header, or null. */
export function basicPassword(request) {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Basic\s+([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  try {
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)));
    const i = decoded.indexOf(':');
    return i === -1 ? null : decoded.slice(i + 1);
  } catch {
    return null;
  }
}
