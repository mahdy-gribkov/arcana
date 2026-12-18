---
name: oauth-auth
description: "Implements and reviews sign-in and session security: OAuth 2.0 authorization code flow with PKCE, OpenID Connect ID token validation, JWT signing and verification with jose, cookie sessions with __Host- cookies and CSRF defenses, refresh token rotation with reuse detection, password hashing with Argon2id, logout and revocation, and route guards. Use when adding login, SSO or social sign-in, choosing where to store tokens, reviewing session or token handling, configuring Auth.js or another auth library, or debugging an OAuth callback, a JWT verification error or a refresh loop. Not for a general vulnerability review (security-review), API key or rate limit design (api-design), or authorization rules inside business logic."
metadata:
  tags: security auth web
  companions: security-review nextjs-16
---

# OAuth, sessions and tokens

Prefer a maintained library or identity provider over hand-rolled protocol code, and review what it does with the rules below. The
OAuth 2.0 Security Best Current Practice (RFC 9700) is the baseline: authorization code with PKCE for every client, no implicit or
password grants, exact redirect URI matching, and rotated or sender-constrained refresh tokens for public clients.

## Rules

1. **Browser apps keep tokens out of JavaScript.** Store the session in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie with the
   `__Host-` prefix, or keep tokens on a backend (backend-for-frontend) and give the browser only a session cookie.
2. **Every OAuth request carries `state` and PKCE (`S256`)**, and OIDC requests carry a `nonce`. The callback rejects a missing or
   mismatched value and deletes the one-time cookies.
3. **Verify every token fully**: signature with a pinned algorithm list, `iss`, `aud`, `exp`, and `nonce` for ID tokens. Get keys from
   the provider's JWKS through its discovery document.
4. **Access tokens are short-lived** (minutes); refresh tokens rotate on every use, and a reused one revokes its whole family.
5. **Cookie sessions need CSRF defense**: `SameSite`, plus an `Origin` or `Sec-Fetch-Site` check or a signed CSRF token on every
   state-changing request. No state changes on GET.
6. **Passwords use Argon2id** (or scrypt, or bcrypt for legacy systems), never a fast hash. Rate limit and lock out by account and IP.
7. **Authorization is checked where the data is read**, in each route handler and server action, not only in a proxy or middleware.

## Token storage

BAD: tokens in `localStorage`, readable by any script that runs on the page.

```ts
localStorage.setItem('access_token', accessToken)
fetch('/api/orders', { headers: { Authorization: `Bearer ${localStorage.getItem('access_token')}` } })
```

GOOD: an opaque session id in a host-only cookie; the server maps it to the user.

```ts
import { serialize } from 'cookie'

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7

res.setHeader('Set-Cookie', serialize('__Host-session', sessionId, {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: SESSION_MAX_AGE_SECONDS,
}))
```

`__Host-` cookies must be `Secure`, have `Path=/` and no `Domain`, so a subdomain cannot overwrite them. Local development over plain
HTTP cannot set them; serve the dev site over HTTPS or use a different name only in development.

## OAuth callback checks

```ts
export async function handleCallback(url: URL, cookies: Map<string, string>) {
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  const expectedState = cookies.get('__Host-oauth_state')
  const verifier = cookies.get('__Host-pkce_verifier')
  // Reject when anything is missing: two undefined values would otherwise compare equal.
  if (!state || !code || !expectedState || !verifier || state !== expectedState) {
    throw new AuthError('INVALID_CALLBACK')
  }
  const tokens = await exchangeCode({ code, verifier })     // POST to the token endpoint, form-encoded
  const claims = await verifyIdToken(tokens.id_token, cookies.get('__Host-oidc_nonce'))
  return claims
}
```

The full flow, discovery, token exchange and ID token checks are in `references/oauth-oidc.md`.

## Workflow

1. Pick the flow: first-party web app with its own users, a cookie session; sign-in with an external identity provider, OIDC
   authorization code with PKCE; machine to machine, client credentials.
2. Pick the library or provider and read its current docs; check the version before copying examples.
3. Implement storage, CSRF defense, refresh and logout as above, with the timeouts named as constants.
4. Guard every route and action server-side; add a test per role that must be refused and one cross-user test.
5. Review against the checklist in `references/tokens-and-sessions.md` and run the `security-review` skill on the result.

## Which reference

| Task | Read |
| --- | --- |
| Authorization code with PKCE, nonce, discovery, token exchange, ID token validation, logout | `references/oauth-oidc.md` |
| JWT signing and verification, refresh rotation, cookie sessions, CSRF, password hashing, revocation, review checklist | `references/tokens-and-sessions.md` |
| Auth.js (NextAuth) with an OAuth provider and access token refresh | `references/authjs.md` |
