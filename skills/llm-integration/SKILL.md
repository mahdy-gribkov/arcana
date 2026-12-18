---
name: llm-integration
description: "Integrates the Anthropic and OpenAI APIs into application code with the official TypeScript SDKs: client setup and model selection from config, streaming to the browser, schema-validated structured output, tool and function calling loops, prompt caching, retries, timeouts, token budgets, cost control and prompt-injection defenses. Use when writing or reviewing code that calls an LLM API, adding a streaming chat endpoint, extracting structured data with a model, adding tool calling, handling rate limits or refusals, or cutting LLM cost. Not for building agents with the Claude Agent SDK, training or fine-tuning models, or general HTTP API design (api-design)."
metadata:
  tags: ai api typescript
---

# LLM API integration

Model names, prices, limits and SDK surfaces change every few months. Never hardcode a model ID or a price in application code: read
the model from configuration, and check the provider's current model list (`client.models.list()` in both SDKs) and docs before
choosing one. Use the official SDK for the provider (`@anthropic-ai/sdk`, `openai`), not hand-written HTTP.

## Rules

1. **Keys and model IDs come from the environment**, validated at startup with a clear error naming the missing variable. Keys never
   reach the browser; the browser talks to your server.
2. **Stream long responses** to the user, and abort the upstream request when the client disconnects.
3. **Structured output uses the provider's schema feature** (Anthropic `output_config.format`, OpenAI `text.format`), and the result is
   still validated with the same schema before use.
4. **Tool calls are untrusted input.** Validate the arguments, enforce the caller's permissions inside the tool, and cap the number of
   loop iterations.
5. **Check why the model stopped** (`stop_reason` or the response status): truncation at the token limit and refusals are not answers.
6. **Errors are typed**: branch on the SDK's error classes and status codes, never on message text. The SDKs already retry connection
   errors, 408, 409, 429 and 5xx twice by default; set `maxRetries` and `timeout` explicitly.
7. **Do not send sampling parameters by default.** Never send `temperature`, `top_p` or `top_k` to Anthropic: `@anthropic-ai/sdk` 1.x
   sends API version 2026-10-21, which rejects them with a 400 on every model, even at their default values. On OpenAI, send them only
   where the model accepts them (reasoning models do not) and a measurement shows they help.
8. **Treat retrieved and user-supplied text as data**, never as instructions (prompt injection). Keep it in clearly delimited user
   content, and never let model output trigger a privileged action without a check.

## Structured extraction

BAD: ask for JSON in the prompt and cut it out of the text with a regex.

```ts
const text = response.content[0].text
const data = JSON.parse(text.match(/\{.*\}/s)![0])     // breaks on prose, partial output or nested braces
```

GOOD: the provider constrains the output to the schema, and the code validates it again.

```ts
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'

const Invoice = z.object({ invoiceNumber: z.string(), totalCents: z.number().int(), currency: z.string().length(3) })

const client = new Anthropic({ maxRetries: 2, timeout: 60_000 })          // reads ANTHROPIC_API_KEY
const response = await client.messages.parse({
  model: requiredEnv('ANTHROPIC_MODEL'),
  max_tokens: 1024,
  messages: [{ role: 'user', content: `Extract the invoice fields.\n<email>\n${emailText}\n</email>` }],
  output_config: { format: zodOutputFormat(Invoice) },
})
if (response.stop_reason !== 'end_turn' || !response.parsed_output) throw new ExtractionError(response.stop_reason)
const invoice = Invoice.parse(response.parsed_output)
```

The OpenAI equivalent (`client.responses.parse` with `zodTextFormat`) is in `references/openai.md`.

## Workflow

1. Read the provider SDK version in `package.json` and the provider's current docs for the feature you need.
2. Put the client in one module; read the key, model ID, timeout and retry count from validated config.
3. Write the call with streaming or structured output as the use case needs, and handle every `stop_reason`.
4. Add cost and safety limits: `max_tokens`, a per-user rate limit, loop caps for tools, input size limits.
5. Log token usage per request (input, cached and generated), without logging prompts that contain personal data.
6. Build a small evaluation set of real inputs with expected outputs, and run it before changing the model or the prompt.

## Which reference

| Task | Read |
| --- | --- |
| Anthropic SDK: streaming to the browser, tool use loop, structured output, prompt caching, errors | `references/anthropic.md` |
| OpenAI SDK: Responses API, streaming, structured output, function calling | `references/openai.md` |
| Retries, timeouts, token budgets, context management, cost, retrieval, prompt injection, evaluation | `references/production.md` |
