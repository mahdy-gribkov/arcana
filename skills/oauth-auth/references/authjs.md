# Auth.js (NextAuth) with an OAuth provider and token refresh

Status to check first: the Auth.js project is now part of Better Auth, the docs cover `next-auth@5` (still published under the `beta`
tag), and `next-auth@4` is the `latest` tag on npm. Read `package.json` and use the docs for that major. For a new project, compare
Auth.js with Better Auth and the hosted providers before choosing.

This file shows the v5 shape for a JWT session that keeps a Google access token fresh. Keep provider tokens on the server: expose only
what the client needs in the session callback.

```ts
// auth.ts
import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REFRESH_MARGIN_SECONDS = 60

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    // Reads AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET from the environment.
    Google({ authorization: { params: { access_type: 'offline', prompt: 'consent' } } }),
  ],
  session: { strategy: 'jwt' },
  callbacks: {
    async jwt({ token, account }) {
      if (account) {
        // First sign-in: keep the provider tokens in the encrypted JWT cookie.
        return {
          ...token,
          accessToken: account.access_token,
          refreshToken: account.refresh_token,
          expiresAt: account.expires_at,          // seconds since the epoch
        }
      }
      if (typeof token.expiresAt === 'number' && Date.now() / 1000 < token.expiresAt - REFRESH_MARGIN_SECONDS) {
        return token
      }
      if (typeof token.refreshToken !== 'string') return { ...token, error: 'RefreshTokenMissing' as const }

      const response = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: requiredEnv('AUTH_GOOGLE_ID'),
          client_secret: requiredEnv('AUTH_GOOGLE_SECRET'),
          grant_type: 'refresh_token',
          refresh_token: token.refreshToken,
        }),
      })
      const body: unknown = await response.json()
      const refreshed = response.ok ? googleTokenSchema.safeParse(body) : null
      if (!refreshed?.success) return { ...token, error: 'RefreshTokenError' as const }

      return {
        ...token,
        accessToken: refreshed.data.access_token,
        expiresAt: Math.floor(Date.now() / 1000) + refreshed.data.expires_in,
        refreshToken: refreshed.data.refresh_token ?? token.refreshToken,   // Google usually omits it on refresh
        error: undefined,
      }
    },
    async session({ session, token }) {
      // Expose the error so the UI can ask the user to sign in again; keep the tokens server-side.
      return { ...session, error: token.error }
    },
  },
})
```

```ts
// app/api/auth/[...nextauth]/route.ts
import { handlers } from '@/auth'
export const { GET, POST } = handlers
```

- Read the access token on the server through `auth()` and the JWT, not from the client session.
- When `session.error` is set, call `signIn('google')` to get a new refresh token.
- Google returns a refresh token only on the first consent unless `prompt=consent` is sent; other providers have their own rules.
- Augment the `next-auth` and `next-auth/jwt` module types for `accessToken`, `refreshToken`, `expiresAt` and `error` instead of casting.
- Auth.js route protection in `proxy.ts` (Next.js 16) is a convenience redirect; check `await auth()` again in each server action and
  route handler that reads private data.
