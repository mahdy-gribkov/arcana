# Anthropic SDK (`@anthropic-ai/sdk`)

Checked against `@anthropic-ai/sdk` 1.x. Every call goes through the Messages API. Read the model ID from configuration and confirm
the model's features (context window, output limit, thinking and effort options) in the current docs or with `client.models.list()`.

## Contents
- Client
- Streaming to the browser
- Tool use loop
- Structured output
- Prompt caching
- Errors and stop reasons

## Client

```ts
// lib/anthropic.ts
import Anthropic from '@anthropic-ai/sdk'

const LLM_TIMEOUT_MS = 120_000
const LLM_MAX_RETRIES = 2

export const anthropic = new Anthropic({ maxRetries: LLM_MAX_RETRIES, timeout: LLM_TIMEOUT_MS })   // reads ANTHROPIC_API_KEY
export const MODEL = requiredEnv('ANTHROPIC_MODEL')
```

`new Anthropic()` reads `ANTHROPIC_API_KEY` from the environment. TypeScript timeouts are in milliseconds. Use the SDK types
(`Anthropic.MessageParam`, `Anthropic.Tool`, `Anthropic.Message`) instead of redefining them.

## Streaming to the browser

```ts
// app/api/chat/route.ts (Next.js Route Handler; any framework that returns a web Response works the same way)
import { anthropic, MODEL } from '@/lib/anthropic'

const MAX_OUTPUT_TOKENS = 4096

export async function POST(request: Request) {
  const user = await requireUser()
  const { messages } = chatRequestSchema.parse(await request.json())    // validate roles, lengths and count

  const stream = anthropic.messages.stream(
    { model: MODEL, max_tokens: MAX_OUTPUT_TOKENS, system: SYSTEM_PROMPT, messages },
    { signal: request.signal },                                         // stop paying when the browser goes away
  )

  const encoder = new TextEncoder()
  const body = new ReadableStream({
    async start(controller) {
      stream.on('text', (text) => controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text })}\n\n`)))
      try {
        const final = await stream.finalMessage()
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true, stopReason: final.stop_reason })}\n\n`))
        recordUsage(user.id, final.usage)
      } catch (error) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: 'The assistant is unavailable. Try again.' })}\n\n`))
        logLlmError(error)
      } finally {
        controller.close()
      }
    },
    cancel() {
      stream.abort()
    },
  })

  return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } })
}
```

`messages.stream()` returns a `MessageStream` (do not `await` it); `finalMessage()` resolves with the complete message, including
assembled tool inputs and usage. Use streaming whenever `max_tokens` is large; the SDKs refuse or time out long non-streaming requests.

## Tool use loop

```ts
const MAX_TOOL_ROUNDS = 8

const tools: Anthropic.Tool[] = [{
  name: 'get_order_status',
  description: 'Look up the status of one of the current user\'s orders by order id.',
  input_schema: {
    type: 'object',
    properties: { orderId: { type: 'string', description: 'Order id such as ord_123' } },
    required: ['orderId'],
    additionalProperties: false,
  },
  strict: true,                         // the input is guaranteed to match the schema
}]

export async function runWithTools(userId: string, messages: Anthropic.MessageParam[]) {
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await anthropic.messages.create({ model: MODEL, max_tokens: 2048, tools, messages })
    messages.push({ role: 'assistant', content: response.content })      // keep the whole content, not only the text
    if (response.stop_reason !== 'tool_use') return response

    const results: Anthropic.ToolResultBlockParam[] = []
    for (const block of response.content) {
      if (block.type !== 'tool_use') continue
      results.push(await runTool(userId, block))                         // validates input, checks permissions, never throws
    }
    messages.push({ role: 'user', content: results })                    // all results in one user message
  }
  throw new ToolLoopError('tool loop did not finish')
}

async function runTool(userId: string, block: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> {
  const parsed = orderLookupSchema.safeParse(block.input)
  if (!parsed.success) return { type: 'tool_result', tool_use_id: block.id, content: 'Invalid input.', is_error: true }
  const order = await findOrderForUser(userId, parsed.data.orderId)      // the user's own orders only
  return order
    ? { type: 'tool_result', tool_use_id: block.id, content: JSON.stringify({ status: order.status }) }
    : { type: 'tool_result', tool_use_id: block.id, content: 'No such order.', is_error: true }
}
```

- Parallel tool calls arrive as several `tool_use` blocks in one message; run them and return every result in one user message.
- A failed tool returns `is_error: true` rather than being dropped.
- The SDK also offers a beta tool runner (`client.beta.messages.toolRunner` with `betaZodTool`) that runs this loop for you.

## Structured output

`client.messages.parse()` with `output_config: { format: zodOutputFormat(Schema) }` constrains the response to the schema and returns
`parsed_output` (see `../SKILL.md`). For raw JSON Schema, pass `output_config: { format: { type: 'json_schema', schema } }` to
`messages.create()`. The older top-level `output_format` parameter is deprecated. Keep validating the parsed value, and handle
`parsed_output === null`.

## Prompt caching

```ts
const response = await anthropic.messages.create({
  model: MODEL,
  max_tokens: 1024,
  system: [{ type: 'text', text: LONG_STABLE_INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],   // 5 minute default; { ttl: '1h' } for longer
  messages,
})
console.log(response.usage.cache_read_input_tokens, response.usage.cache_creation_input_tokens)
```

- Caching is a prefix match over `tools`, then `system`, then `messages`. Any byte change before a breakpoint invalidates the cache:
  keep timestamps, ids and per-user text after the last breakpoint, and keep the tool list in a fixed order.
- Each model has a minimum cacheable prefix length; shorter prefixes are not cached and `cache_read_input_tokens` stays 0.
- A request may carry up to four breakpoints; a top-level `cache_control` caches the last cacheable block automatically.

## Errors and stop reasons

```ts
try {
  const response = await anthropic.messages.create(params)
  switch (response.stop_reason) {
    case 'end_turn': return response
    case 'max_tokens':                                         // raise max_tokens or stream; do not use a cut-off answer
    case 'model_context_window_exceeded': throw new TruncatedError(response.stop_reason)
    case 'refusal': throw new RefusedError(response.stop_details?.category ?? null)
    default: return response                                   // tool_use, pause_turn, stop_sequence handled by the caller
  }
} catch (error) {
  if (error instanceof Anthropic.RateLimitError) throw new BusyError()          // already retried by the SDK
  if (error instanceof Anthropic.BadRequestError) throw new LlmRequestError(error.message)
  if (error instanceof Anthropic.APIError) throw new LlmUnavailableError(error.status)
  throw error
}
```

Check the most specific class first. A request that fails validation (400) will not succeed on retry; a 429 or 5xx already went
through the SDK's retries.
