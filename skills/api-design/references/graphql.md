# GraphQL design

## Contents
- Schema rules
- Connections
- Mutations and errors
- N+1 and DataLoader
- Subscriptions
- Protecting the server

## Schema rules

- Types are nouns, fields are camelCase, enums are SCREAMING_CASE.
- Non-null by default (`String!`); make a field nullable only when absence is a real answer or when a failure in that field must not
  null out its parent.
- Expose opaque global IDs (`ID!`) rather than raw database keys, so storage can change without breaking clients.
- Evolve without versions: add fields freely; mark old ones `@deprecated(reason: "Use fullName")` and remove them after usage drops to
  zero in your field-usage metrics.

## Connections

```graphql
type Query {
  user(id: ID!): User
  users(first: Int = 20, after: String, filter: UserFilter): UserConnection!
}

type User {
  id: ID!
  name: String!
  orders(first: Int = 10, after: String): OrderConnection!
}

type UserConnection {
  edges: [UserEdge!]!
  pageInfo: PageInfo!
}

type UserEdge {
  cursor: String!
  node: User!
}

type PageInfo {
  hasNextPage: Boolean!
  hasPreviousPage: Boolean!
  startCursor: String
  endCursor: String
}
```

Cap `first` on the server (reject or clamp above 100). Add `totalCount` only when you can compute it cheaply.

## Mutations and errors

```graphql
type Mutation {
  createUser(input: CreateUserInput!): CreateUserPayload!
}

input CreateUserInput {
  name: String!
  email: String!
}

type CreateUserPayload {
  user: User
  errors: [UserError!]!
}

type UserError {
  field: [String!]
  code: UserErrorCode!
  message: String!
}

enum UserErrorCode {
  EMAIL_TAKEN
  INVALID_EMAIL
}
```

One `input` argument and one payload type per mutation. Expected failures (validation, conflicts) are typed `errors` in the payload;
the top-level `errors` array is for unexpected failures and authorization denials.

## N+1 and DataLoader

BAD: each `User.orders` resolver runs its own query, so a page of 50 users makes 51 queries.

```ts
const resolvers = {
  User: {
    orders: (user) => db.order.findMany({ where: { userId: user.id } }),
  },
}
```

GOOD: one batched query per request through a per-request DataLoader.

```ts
import DataLoader from 'dataloader'

export function createLoaders() {
  return {
    ordersByUser: new DataLoader<string, Order[]>(async (userIds) => {
      const orders = await db.order.findMany({ where: { userId: { in: [...userIds] } } })
      const byUser = Map.groupBy(orders, (order) => order.userId)
      return userIds.map((id) => byUser.get(id) ?? [])   // same order and length as the keys
    }),
  }
}

// context factory: a new set of loaders per request, so one user's cache never serves another
const context = async ({ req }) => ({ user: await authenticate(req), loaders: createLoaders() })

const resolvers = {
  User: {
    orders: (user, _args, ctx) => ctx.loaders.ordersByUser.load(user.id),
  },
}
```

## Subscriptions

```ts
import { WebSocketServer } from 'ws'
import { useServer } from 'graphql-ws/use/ws'   // graphql-ws v6; v5 and older: 'graphql-ws/lib/use/ws'

const wsServer = new WebSocketServer({ server: httpServer, path: '/graphql' })

useServer(
  {
    schema,
    onConnect: async (ctx) => {
      const user = await verifyToken(ctx.connectionParams?.token)
      return user !== null                        // false rejects the connection
    },
    context: async (ctx) => ({ user: await verifyToken(ctx.connectionParams?.token), loaders: createLoaders() }),
  },
  wsServer,
)
```

- Use the `graphql-ws` protocol; `subscriptions-transport-ws` is unmaintained.
- Authenticate during `connection_init`, and re-check authorization per event for data that can change hands.
- Fan out through Redis pub/sub or a broker when more than one server instance runs.
- Set keep-alive and connection timeouts so dead sockets close.

## Protecting the server

- Limit query depth and complexity (cost analysis) and reject queries over the limit before execution.
- Prefer persisted queries (an allowlist of query hashes) for first-party clients; disable introspection in production if the schema is
  not public.
- Rate limit by computed cost, not only by request count.
- Authorization lives in the resolvers or a layer they call, never only in the gateway.
