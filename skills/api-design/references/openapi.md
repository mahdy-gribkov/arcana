# OpenAPI 3.1

OpenAPI 3.1 aligns its schemas with JSON Schema 2020-12 (`type: [string, "null"]` instead of `nullable: true`, `examples` arrays).
Write the document first, review it with a consumer, then implement against it. Or generate it from annotated code when the
framework supports that well (FastAPI, NestJS, tsoa, swaggo, Huma), and still review the generated document as the contract.

## Contents
- A complete operation
- Reusable components
- Security schemes
- Linting
- Keeping code and spec in sync

## A complete operation

```yaml
openapi: 3.1.0
info:
  title: Example API
  version: 1.4.0
servers:
  - url: https://api.example.com/v1
paths:
  /users:
    get:
      operationId: listUsers
      summary: List users
      description: Returns users the caller may see, newest first.
      tags: [users]
      parameters:
        - $ref: '#/components/parameters/Limit'
        - $ref: '#/components/parameters/Cursor'
      responses:
        '200':
          description: One page of users.
          content:
            application/json:
              schema:
                type: object
                required: [data, page]
                properties:
                  data:
                    type: array
                    items: { $ref: '#/components/schemas/User' }
                  page: { $ref: '#/components/schemas/CursorPage' }
              examples:
                firstPage:
                  value:
                    data: [{ id: usr_1, name: Ada, email: ada@example.com, createdAt: '2026-01-15T10:00:00Z' }]
                    page: { nextCursor: null, hasMore: false }
        '401': { $ref: '#/components/responses/Unauthorized' }
        '429': { $ref: '#/components/responses/TooManyRequests' }
```

Every operation has an `operationId` (generated clients use it as the method name), a summary, a description, a tag, every response
it can return, and at least one example.

## Reusable components

```yaml
components:
  parameters:
    Limit:
      name: limit
      in: query
      schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
    Cursor:
      name: cursor
      in: query
      schema: { type: string }
  schemas:
    User:
      type: object
      required: [id, name, email, createdAt]
      additionalProperties: false
      properties:
        id: { type: string, examples: [usr_1] }
        name: { type: string, minLength: 1, maxLength: 100 }
        email: { type: string, format: email }
        createdAt: { type: string, format: date-time }
    CursorPage:
      type: object
      required: [nextCursor, hasMore]
      properties:
        nextCursor: { type: [string, 'null'] }
        hasMore: { type: boolean }
    Problem:
      type: object
      required: [type, title, status]
      properties:
        type: { type: string, format: uri }
        title: { type: string }
        status: { type: integer }
        detail: { type: string }
        instance: { type: string }
  responses:
    Unauthorized:
      description: Missing or invalid credentials.
      content:
        application/problem+json:
          schema: { $ref: '#/components/schemas/Problem' }
    TooManyRequests:
      description: Rate limit exceeded.
      headers:
        Retry-After: { schema: { type: integer } }
      content:
        application/problem+json:
          schema: { $ref: '#/components/schemas/Problem' }
```

## Security schemes

```yaml
components:
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer, bearerFormat: JWT }
    apiKey: { type: apiKey, in: header, name: X-API-Key }
security:
  - bearerAuth: []
```

Override `security: []` on public operations explicitly, so an unauthenticated endpoint is a visible decision. API keys travel in a
header, never in the query string (URLs end up in logs). Token and session design is in the `oauth-auth` skill.

## Linting

```bash
npx @stoplight/spectral-cli lint openapi.yaml           # the built-in "spectral:oas" ruleset
npx @redocly/cli lint openapi.yaml                      # an alternative with its own recommended rules
```

Add project rules for what reviews keep catching: kebab-case paths, plural collection names, a problem-details response on every
4xx and 5xx, `maximum` on every page-size parameter.

## Keeping code and spec in sync

- Validate requests and responses against the document in the test suite (for example with an OpenAPI response validator in the
  integration tests), so a handler that drifts fails a test.
- Generate typed clients and server types from the document (`openapi-typescript`, `oapi-codegen`) instead of writing them twice.
- Detect breaking changes in CI by diffing the document against the main branch (`oasdiff breaking base.yaml head.yaml`).
