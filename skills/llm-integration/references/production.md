# Running LLM calls in production

Provider-neutral practices. SDK specifics are in `anthropic.md` and `openai.md`.

## Contents
- Configuration
- Timeouts and retries
- Token budgets and context
- Cost control
- Retrieval (RAG) basics
- Prompt injection and output handling
- Evaluation and monitoring

## Configuration

```ts
// lib/llm-config.ts
const llmConfigSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_MODEL: z.string().min(1),          // set per environment; never a literal in code
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive(),
})

export const llmConfig = llmConfigSchema.parse(process.env)   // throws at startup naming the missing variable
```

Changing models is a deploy-time configuration change that goes through the evaluation set, not a code edit scattered across files.
Providers retire models on published schedules; watch their deprecation pages and the SDK changelogs.

## Timeouts and retries

- Set an explicit client timeout that fits the use case (seconds for autocomplete, minutes for long generation with streaming).
- The official SDKs retry connection failures, 408, 409, 429 and 5xx with exponential backoff (twice by default). Do not wrap them in a
  second retry loop; raise `maxRetries` instead if needed.
- For work that can wait (classification of a backlog, nightly summaries), use the provider's batch API: it is cheaper and avoids rate
  limits.
- Put a per-user and a global rate limit in front of the LLM route; a loop in one client can spend the whole budget.

## Token budgets and context

- Always set the response length limit (`max_tokens`, `max_output_tokens`), sized to the longest legitimate answer.
- Count input tokens with the provider's token counting endpoint when you need an exact number; other providers' tokenizers give wrong
  counts.
- Long conversations: keep the system prompt and the recent turns, and replace older turns with a summary, or use the provider's
  server-side context management (compaction, context editing) when it offers one. Keep the stable part of the prompt first so prompt
  caching keeps working.
- Cap input size from users (characters or tokens) before the call, and return a clear error when it is exceeded.

## Cost control

1. Cache stable prefixes (system prompt, tool definitions, long documents) with prompt caching and check the cached-token counts in
   the usage data.
2. Pick the smallest model that passes the evaluation set for each route; a single model with a lower effort or reasoning setting is
   often cheaper than a cascade of models.
3. Batch offline work.
4. Record token counts (input, cached and generated) per request, per route and per user, and alert on spend per day.
5. Stop runaway loops: cap tool rounds, total tokens per task, and retries.

Prices change; read them from the provider's pricing page when estimating, and never hardcode them in code paths that bill users.

## Retrieval (RAG) basics

1. Chunk documents along their structure (headings, paragraphs), a few hundred tokens each, with the source and position as metadata.
2. Embed chunks with an embedding model and store them in a vector index (pgvector, a managed vector store); keep a keyword index too
   and combine both (hybrid search), because exact names and codes match poorly on embeddings alone.
3. Retrieve a handful of chunks, optionally rerank, and put them in the prompt as delimited, cited sources.
4. Instruct the model to answer only from the sources and to say when they do not contain the answer; check citations in the
   evaluation set.
5. Filter by the user's permissions at retrieval time, so the model never sees documents the user may not read.

## Prompt injection and output handling

- Text from users, web pages, emails, files and tool results can contain instructions. Put it in clearly delimited user content
  (`<document>...</document>`), never in the system prompt, and tell the model it is data.
- Tools enforce permissions themselves with the end user's identity; the model's request is not an authorization.
- Actions with side effects (sending mail, payments, deleting data) need a confirmation step or a strict allowlist of arguments.
- Treat model output as untrusted: escape it before rendering as HTML, never `eval` it, validate structured output against a schema,
  and never build SQL or shell commands from it.
- Do not log prompts or outputs that contain personal data unless the retention and access rules allow it.

## Evaluation and monitoring

- Keep a versioned set of real inputs with expected outputs or grading rubrics for each route, including hard and adversarial cases.
- Run it before changing the model, the prompt, the tools or the retrieval settings, and compare against the current baseline.
- Grade deterministically where possible (schema validity, exact fields, citations present); use a model as a grader only with a
  rubric and spot checks by a person.
- In production, monitor latency (time to first token and total), error and refusal rates, truncation (`max_tokens` stops), token use
  and user feedback per route.
