---
name: api-design
description: "Designs and reviews HTTP APIs: REST resource naming, methods and status codes, RFC 9457 problem details, cursor and offset pagination, filtering and sorting, versioning and deprecation headers, idempotency keys, rate limiting, OpenAPI 3.1 specs, and GraphQL schemas with DataLoader and subscriptions. Use when designing a new endpoint or schema, reviewing an API for consistency, choosing an error, pagination or versioning format, writing or linting an OpenAPI spec, or fixing GraphQL N+1 resolvers. Not for login, tokens or sessions (oauth-auth), database schema or query tuning (database-design), or a vulnerability review (security-review)."
metadata:
  tags: api rest graphql
  companions: security-review
---

# API design

An API is a contract other people build on. Design it before code (spec first), keep it consistent across endpoints, and change it
only in ways old clients survive. Read the existing API first: its naming, error shape, pagination and versioning win over the
defaults here.

## Rules

1. **Resources are plural nouns** in lowercase kebab-case: `/orders`, `/order-items/{itemId}`. Verbs appear only as action
   sub-resources for operations that are not create, read, update or delete (`POST /orders/{id}/cancel`).
2. **Methods mean what HTTP says**: GET is safe, PUT and DELETE are idempotent, POST is neither. PATCH is idempotent only when it sets
   values (JSON Merge Patch), not when it increments or appends.
3. **One error format everywhere**: RFC 9457 problem details with `Content-Type: application/problem+json`.
4. **Status codes are specific**: 201 with `Location` after create, 204 with no body, 400 for malformed input, 401 with
   `WWW-Authenticate` for missing credentials, 403 for a known user without permission, 404 also for a resource the caller may not
   know exists, 409 for a state conflict, 422 for well-formed input that breaks a business rule, 429 with `Retry-After`.
5. **Every list is paginated** with a hard maximum page size. Cursor pagination for feeds and large or changing data.
6. **Retries are safe**: POSTs that create money movements or side effects accept an `Idempotency-Key`.
7. **Breaking changes get a new version**; additive changes (new optional fields, new endpoints) do not. Announce removal with the
   `Deprecation` (RFC 9745) and `Sunset` (RFC 8594) headers.

## Errors

BAD: a different shape per endpoint, 200 for a failure, a stack trace in the body.

```json
{ "success": false, "msg": "ValidationError: email at UserService.create (user.ts:42)" }
```

GOOD: problem details with a stable `type` URI and a field-level extension.

```json
{
  "type": "https://api.example.com/problems/validation",
  "title": "Request body is invalid",
  "status": 422,
  "detail": "Two fields failed validation.",
  "instance": "/v1/users",
  "errors": [
    { "field": "email", "code": "INVALID_FORMAT", "message": "must be a valid email address" },
    { "field": "age", "code": "OUT_OF_RANGE", "message": "must be between 13 and 150" }
  ]
}
```

RFC 9457 obsoletes RFC 7807 with the same format. `errors` is an extension member; clients branch on `type` and `code`, never on text.

## Workflow

1. **Name the consumers** and the operations they need; write the OpenAPI document (or GraphQL schema) first.
2. **Model resources and URLs**, then methods, status codes and the error `type` URIs for each operation.
3. **Choose pagination, filtering and sorting** per list, with allowlisted fields and a maximum page size.
4. **Add idempotency, rate limits and auth requirements** to every operation that needs them.
5. **Lint the spec** (`npx @stoplight/spectral-cli lint openapi.yaml`) and review it with a consumer before implementing.
6. **Test the contract**: validate real responses against the spec in the test suite, so code and document cannot drift.

## Which reference

| Task | Read |
| --- | --- |
| Pagination code, filters, sorting, versioning, idempotency keys, rate limiting, caching headers | `references/rest-patterns.md` |
| OpenAPI 3.1 structure, reusable components, security schemes, linting and contract tests | `references/openapi.md` |
| GraphQL schema rules, connections, mutations, DataLoader, subscriptions, query limits | `references/graphql.md` |

Related skills: `oauth-auth` for OAuth, JWT and session design; `security-review` for a vulnerability pass; `database-design` for the
queries behind an endpoint; `nextjs-16` for Route Handlers and Server Actions.
