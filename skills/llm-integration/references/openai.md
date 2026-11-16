# OpenAI SDK (`openai`)

The Responses API (`client.responses`) is the primary API for new code; Chat Completions (`client.chat.completions`) stays supported
for existing code. Read the model ID from configuration and check the model's supported parameters in the current docs: reasoning
models reject sampling parameters such as `temperature`.

## Contents
- Client
- A basic response
- Streaming
- Structured output
- Function calling loop
- Errors

## Client

```ts
// lib/openai.ts
import OpenAI from 'openai'

export const openai = new OpenAI({ maxRetries: 2, timeout: 120_000 })   // reads OPENAI_API_KEY; timeout in ms
export const MODEL = requiredEnv('OPENAI_MODEL')
```

The SDK retries connection errors, 408, 409, 429 and 5xx twice by default, and times out after 10 minutes unless told otherwise.

## A basic response

```ts
const response = await openai.responses.create({
  model: MODEL,
  instructions: 'Answer in two sentences.',
  input: question,
  max_output_tokens: 512,
})
if (response.status !== 'completed') throw new IncompleteError(response.incomplete_details?.reason ?? response.status)
console.log(response.output_text)
```

## Streaming

```ts
const stream = await openai.responses.create({ model: MODEL, input: messages, stream: true }, { signal: request.signal })

for await (const event of stream) {
  if (event.type === 'response.output_text.delta') send({ text: event.delta })
  if (event.type === 'response.completed') recordUsage(event.response.usage)
  if (event.type === 'error') throw new LlmStreamError(event.message)
}
```

Forward deltas to the browser as server-sent events exactly as in `anthropic.md`, and abort with the request's signal when the client
disconnects.

## Structured output

```ts
import { zodTextFormat } from 'openai/helpers/zod'
import { z } from 'zod'

const Contact = z.object({ name: z.string(), email: z.string(), phone: z.string().nullable() })

const response = await openai.responses.parse({
  model: MODEL,
  input: [{ role: 'user', content: `Extract the contact details.\n<text>\n${text}\n</text>` }],
  text: { format: zodTextFormat(Contact, 'contact') },
})
const contact = response.output_parsed            // null when the model refused or the output was incomplete
if (!contact) throw new ExtractionError(response.status)
```

Strict schemas require every property in `required`; express optional fields as nullable (`z.string().nullable()`), not
`.optional()`. JSON mode (`{ type: 'json_object' }`) only guarantees valid JSON, not your shape; prefer the schema format. In Chat
Completions the equivalent helper is `zodResponseFormat` with `client.chat.completions.parse`.

## Function calling loop

```ts
const MAX_TOOL_ROUNDS = 8

const tools: OpenAI.Responses.Tool[] = [{
  type: 'function',
  name: 'get_order_status',
  description: 'Look up the status of one of the current user\'s orders by order id.',
  parameters: {
    type: 'object',
    properties: { orderId: { type: 'string' } },
    required: ['orderId'],
    additionalProperties: false,
  },
  strict: true,
}]

export async function runWithTools(userId: string, input: OpenAI.Responses.ResponseInput) {
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await openai.responses.create({ model: MODEL, tools, input })
    const calls = response.output.filter((item) => item.type === 'function_call')
    if (calls.length === 0) return response.output_text

    input = [...input, ...response.output]                    // keep the model's items, including the calls
    for (const call of calls) {
      const output = await runTool(userId, call.name, call.arguments)   // JSON.parse + schema check + permission check
      input.push({ type: 'function_call_output', call_id: call.call_id, output })
    }
  }
  throw new ToolLoopError('tool loop did not finish')
}
```

`call.arguments` is a JSON string; parse it and validate it before use, even with `strict: true`.

## Errors

```ts
try {
  return await openai.responses.create(params)
} catch (error) {
  if (error instanceof OpenAI.RateLimitError) throw new BusyError()
  if (error instanceof OpenAI.BadRequestError) throw new LlmRequestError(error.message)
  if (error instanceof OpenAI.APIConnectionTimeoutError) throw new LlmTimeoutError()
  if (error instanceof OpenAI.APIError) throw new LlmUnavailableError(error.status)
  throw error
}
```
