---
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---
We moved to Next.js 16 and the build warns that middleware is deprecated. Our middleware has to stay on the Edge runtime because our host runs it at the edge and has no Node.js proxy support yet. Should we rename it to proxy.ts?

```ts
// middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const country = request.headers.get('x-country') ?? 'US';
  return NextResponse.rewrite(new URL(`/${country.toLowerCase()}${request.nextUrl.pathname}`, request.url));
}

export const config = { matcher: ['/((?!_next|api|.*\\..*).*)'] };
```
