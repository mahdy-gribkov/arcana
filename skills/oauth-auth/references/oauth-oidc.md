# OAuth 2.0 and OpenID Connect

Sources: RFC 6749 (OAuth 2.0), RFC 7636 (PKCE), RFC 9700 (OAuth 2.0 Security Best Current Practice), OpenID Connect Core 1.0. Prefer a
certified client library (for example `openid-client` for Node.js) to this hand-written flow; the code shows what that library must do.

## Contents
- Choosing the flow
- Starting the login
- The callback
- Validating the ID token
- Logout
- Common callback failures

## Choosing the flow

| Client | Flow |
| --- | --- |
| Server-rendered web app or backend-for-frontend (confidential client) | Authorization code + PKCE, client authenticates at the token endpoint |
| Single-page app or mobile app (public client) | Authorization code + PKCE; refresh tokens rotated or sender-constrained (DPoP) |
| Service to service | Client credentials |
| Device without a browser (TV, CLI) | Device authorization grant (RFC 8628) |

The implicit grant and the resource owner password grant are deprecated by RFC 9700; do not add them.

## Starting the login

```ts
import { createHash, randomBytes } from 'node:crypto'

const LOGIN_COOKIE_MAX_AGE_SECONDS = 600

const base64url = (bytes: Buffer) => bytes.toString('base64url')

export async function startLogin(res: Response) {
  const discovery = await getDiscovery(requiredEnv('OIDC_ISSUER'))      // cached GET of /.well-known/openid-configuration
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  const state = base64url(randomBytes(32))
  const nonce = base64url(randomBytes(32))

  const cookie = (name: string, value: string) =>
    `__Host-${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${LOGIN_COOKIE_MAX_AGE_SECONDS}`
  res.setHeader('Set-Cookie', [cookie('oauth_state', state), cookie('pkce_verifier', verifier), cookie('oidc_nonce', nonce)])

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: requiredEnv('OIDC_CLIENT_ID'),
    redirect_uri: requiredEnv('OIDC_REDIRECT_URI'),
    scope: 'openid profile email',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  return `${discovery.authorization_endpoint}?${params}`
}
```

`SameSite=Lax` (not `Strict`) is required here: the provider redirects back with a top-level GET from another site, and `Strict` would
drop the cookies on that request.

## The callback

```ts
export async function finishLogin(url: URL, cookies: Map<string, string>, res: Response) {
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  const expectedState = cookies.get('__Host-oauth_state')
  const verifier = cookies.get('__Host-pkce_verifier')
  const nonce = cookies.get('__Host-oidc_nonce')
  if (url.searchParams.has('error')) throw new AuthError('PROVIDER_ERROR')     // the user denied consent, or the request was bad
  if (!state || !code || !expectedState || !verifier || !nonce || state !== expectedState) throw new AuthError('INVALID_CALLBACK')

  // The login cookies are single use.
  res.setHeader('Set-Cookie', ['oauth_state', 'pkce_verifier', 'oidc_nonce'].map((name) => `__Host-${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`))

  const discovery = await getDiscovery(requiredEnv('OIDC_ISSUER'))
  const response = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      // RFC 6749 2.3.1: form-encode the id and secret before Base64
      Authorization: `Basic ${Buffer.from(`${encodeURIComponent(requiredEnv('OIDC_CLIENT_ID'))}:${encodeURIComponent(requiredEnv('OIDC_CLIENT_SECRET'))}`).toString('base64')}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: requiredEnv('OIDC_REDIRECT_URI'),
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) throw new AuthError('TOKEN_EXCHANGE_FAILED')
  const tokens = tokenResponseSchema.parse(await response.json())
  const claims = await verifyIdToken(tokens.id_token, nonce)
  return { claims, tokens }
}
```

A confidential client authenticates at the token endpoint (client secret, or `private_key_jwt`) in addition to PKCE. A public client
sends `client_id` in the body and no secret. Keep provider tokens on the server; create your own session for the browser.

## Validating the ID token

```ts
import { createRemoteJWKSet, jwtVerify } from 'jose'

const ID_TOKEN_MAX_AGE = '10m'

export async function verifyIdToken(idToken: string, expectedNonce: string) {
  const discovery = await getDiscovery(requiredEnv('OIDC_ISSUER'))
  const jwks = createRemoteJWKSet(new URL(discovery.jwks_uri))      // jwks_uri from discovery; providers use different paths
  const { payload } = await jwtVerify(idToken, jwks, {
    issuer: discovery.issuer,
    audience: requiredEnv('OIDC_CLIENT_ID'),
    algorithms: ['RS256', 'ES256'],                                  // the algorithms the provider documents
    maxTokenAge: ID_TOKEN_MAX_AGE,
  })
  if (payload.nonce !== expectedNonce) throw new AuthError('INVALID_NONCE')
  return idTokenClaimsSchema.parse(payload)                          // sub, email, email_verified, name
}
```

- Identify users by `iss` plus `sub`, never by email. Treat `email` as verified only when `email_verified` is `true` and the provider is
  authoritative for that domain.
- Keep the JWKS cached (`createRemoteJWKSet` does) so a key rotation is picked up without a fetch per request.

## Logout

Destroy your own session server-side and clear the cookie. When single sign-out matters, send the user to the provider's
`end_session_endpoint` (OIDC RP-Initiated Logout) with `id_token_hint` and a registered `post_logout_redirect_uri`. Revoke stored
refresh tokens at the provider's revocation endpoint (RFC 7009) if it has one.

## Common callback failures

| Symptom | Usual cause |
| --- | --- |
| `invalid_grant` on the token exchange | the code was used twice, expired, or the `redirect_uri` differs from the one in the authorization request |
| State mismatch on every login | cookies set with `SameSite=Strict`, a different host between start and callback, or `__Host-` cookies over HTTP |
| `invalid_client` | wrong client authentication method for the provider's registration |
| ID token `aud` or `iss` mismatch | wrong client id, or a tenant-specific issuer URL |
| Works locally, fails behind a proxy | the app builds `redirect_uri` from the internal host or scheme; use a configured public URL |
