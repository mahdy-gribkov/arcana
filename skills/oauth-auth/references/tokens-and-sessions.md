# Tokens, sessions, CSRF and passwords

## Contents
- Session or JWT
- Signing and verifying JWTs
- Refresh token rotation with reuse detection
- CSRF defense for cookie sessions
- Password hashing
- Revocation and logout everywhere
- Guards
- Review checklist

## Session or JWT

| Option | Fits | Watch out for |
| --- | --- | --- |
| Opaque session id in a cookie, state on the server | first-party web apps | needs a session store; easy to revoke |
| Short-lived JWT access token plus rotated refresh token | APIs called by several services or apps | revocation needs short lifetimes or a deny list |
| JWT stored in `localStorage` | nothing | any XSS steals it |

## Signing and verifying JWTs

```ts
import { SignJWT, importPKCS8, importSPKI, jwtVerify } from 'jose'

const ACCESS_TOKEN_TTL = '15m'
const ALGORITHM = 'ES256'

const privateKey = await importPKCS8(requiredEnv('JWT_PRIVATE_KEY'), ALGORITHM)
const publicKey = await importSPKI(requiredEnv('JWT_PUBLIC_KEY'), ALGORITHM)

export function signAccessToken(userId: string, roles: readonly string[]) {
  return new SignJWT({ roles })
    .setProtectedHeader({ alg: ALGORITHM, kid: requiredEnv('JWT_KEY_ID') })
    .setSubject(userId)
    .setIssuer(requiredEnv('JWT_ISSUER'))
    .setAudience(requiredEnv('JWT_AUDIENCE'))
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_TTL)
    .sign(privateKey)
}

export async function verifyAccessToken(token: string) {
  const { payload } = await jwtVerify(token, publicKey, {
    algorithms: [ALGORITHM],              // pin the algorithm; never accept "none" or the header's choice
    issuer: requiredEnv('JWT_ISSUER'),
    audience: requiredEnv('JWT_AUDIENCE'),
  })
  return accessClaimsSchema.parse(payload)
}
```

- Asymmetric keys (ES256, RS256, EdDSA) let other services verify without holding the signing key. HS256 is acceptable only when the
  signer and the only verifier are the same service, with a random secret of at least 256 bits.
- A JWT payload is readable by anyone who holds it; never put secrets or personal data beyond the id and roles in it.
- Publish public keys with a `kid` and keep the old key during rotation until every token signed with it has expired.

## Refresh token rotation with reuse detection

```ts
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export async function rotateRefreshToken(presented: string) {
  const presentedHash = hashToken(presented)
  const next = randomBytes(32).toString('base64url')

  return db.transaction(async (tx) => {
    // Claim the old token atomically: only one concurrent request can mark it replaced.
    const claimed = await tx.refreshToken.updateMany({
      where: { tokenHash: presentedHash, replacedBy: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { replacedBy: hashToken(next), revokedAt: new Date() },
    })
    if (claimed.count === 0) {
      const known = await tx.refreshToken.findUnique({ where: { tokenHash: presentedHash } })
      if (known) {
        // A token that was already used: assume theft and revoke the whole family.
        await tx.refreshToken.updateMany({ where: { family: known.family, revokedAt: null }, data: { revokedAt: new Date() } })
      }
      throw new AuthError('INVALID_REFRESH_TOKEN')
    }
    const old = await tx.refreshToken.findUniqueOrThrow({ where: { tokenHash: presentedHash } })
    await tx.refreshToken.create({
      data: { tokenHash: hashToken(next), userId: old.userId, family: old.family, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS) },
    })
    return { refreshToken: next, accessToken: await signAccessToken(old.userId, await rolesFor(tx, old.userId)) }
  })
}
```

- Store only the hash of a refresh token.
- Two browser tabs refreshing at the same moment will trip reuse detection. Either serialize refreshes on the client, or accept the
  just-replaced token for a few seconds and return the same successor, and document the window.
- Give the family an absolute lifetime so a stolen but rotating chain still ends.

## CSRF defense for cookie sessions

The OWASP CSRF Prevention Cheat Sheet's current guidance:

1. State changes never use GET.
2. Check the `Sec-Fetch-Site` header on state-changing requests (reject `cross-site`), and fall back to comparing `Origin` with your own
   origin when the header is missing. A missing `Origin` or `Origin: null` is not proof of same origin.
3. For stateful apps, a synchronizer token stored in the session; for stateless apps, a signed double-submit token bound to the session
   with an HMAC. A plain double-submit cookie (any random value compared with a header) is bypassable by anyone who can write a cookie
   on your domain; do not use it alone.
4. `SameSite=Lax` and the `__Host-` prefix are defense in depth, not the whole defense.

```ts
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export function csrfToken(sessionId: string) {
  const nonce = randomBytes(16).toString('base64url')
  const mac = createHmac('sha256', requiredEnv('CSRF_SECRET')).update(`${sessionId}.${nonce}`).digest('base64url')
  return `${nonce}.${mac}`
}

export function isValidCsrfToken(sessionId: string, token: string | null) {
  if (!token) return false
  const [nonce, mac] = token.split('.')
  if (!nonce || !mac) return false
  const expected = createHmac('sha256', requiredEnv('CSRF_SECRET')).update(`${sessionId}.${nonce}`).digest('base64url')
  return mac.length === expected.length && timingSafeEqual(Buffer.from(mac), Buffer.from(expected))
}
```

A bearer token sent in the `Authorization` header is not attached by the browser automatically, so those requests need no CSRF token;
cookie-authenticated requests always do. Frameworks often include this already (Next.js Server Actions compare `Origin` with the host;
Go 1.25 has `http.CrossOriginProtection`); confirm what yours does before adding a second layer.

## Password hashing

OWASP Password Storage Cheat Sheet, in order of preference:

| Algorithm | Minimum parameters |
| --- | --- |
| Argon2id | m = 19 MiB (19456 KiB), t = 2, p = 1 |
| scrypt | N = 2^17, r = 8, p = 1 |
| bcrypt (legacy systems) | cost 10 or more; input limited to 72 bytes |
| PBKDF2 (when FIPS-140 is required) | 600,000 iterations of HMAC-SHA-256 |

```ts
import { hash, verify } from '@node-rs/argon2'

const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const   // OWASP minimum; raise with your hardware

export const hashPassword = (password: string) => hash(password, ARGON2_OPTIONS)
export const verifyPassword = (stored: string, password: string) => verify(stored, password)
```

- Re-hash on login when the stored parameters are below the current ones.
- Check new passwords against a breached-password list (for example the k-anonymity range API of Have I Been Pwned) instead of
  composition rules; allow long passphrases and paste.
- Rate limit login per account and per IP, return the same error for an unknown user and a wrong password, and keep timing similar.

## Revocation and logout everywhere

```ts
export async function logoutEverywhere(userId: string) {
  await db.session.deleteMany({ where: { userId } })
  await db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
}
```

Call it on password change, on email change and when the user asks. Access tokens stay valid until they expire, which is why their
lifetime is minutes. Delete expired refresh tokens and sessions on a schedule.

## Guards

Check authentication and authorization in the code that reads or changes the data: each route handler, server action, resolver and
job. A proxy, middleware or gateway check is an early exit for page navigation, not the security boundary: a matcher change, a new
route or a direct call to a server function can skip it. Never trust an identity header unless your own proxy sets it and strips any
incoming copy.

## Review checklist

- [ ] Authorization code with PKCE (S256), `state` and `nonce`, all checked and single use.
- [ ] Tokens and session ids never in `localStorage`, URLs or logs.
- [ ] Cookies `HttpOnly`, `Secure`, `SameSite=Lax` or `Strict`, `__Host-` prefix where possible.
- [ ] JWT verification pins the algorithm and checks `iss`, `aud`, `exp`.
- [ ] Refresh tokens hashed at rest, rotated atomically, reuse revokes the family.
- [ ] CSRF: `Sec-Fetch-Site` or `Origin` check, or a signed token, on every cookie-authenticated state change.
- [ ] Passwords with Argon2id at or above the OWASP minimum; login rate limited.
- [ ] Every protected handler checks the user and their right to the specific record.
