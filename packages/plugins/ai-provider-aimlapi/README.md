# @gauzy/plugin-ai-provider-aimlapi

AI/ML API provider plugin for the Ever Gauzy AI chat engine
([`@gauzy/plugin-ai-chat`](../ai-chat)). On bootstrap it registers the
`aimlapi` provider with the chat engine's `AiProviderRegistry`; models are
created lazily through the ESM-only
[`@ai-sdk/openai-compatible`](https://www.npmjs.com/package/@ai-sdk/openai-compatible)
package against AI/ML API's OpenAI-compatible endpoint
(`https://api.aimlapi.com/v1`). One AI/ML API key addresses chat models from
many vendors (Anthropic, OpenAI, Google, DeepSeek and others).

## Environment variables

| Variable           | Description                                                          |
| ------------------ | -------------------------------------------------------------------- |
| `AIMLAPI_API_KEY`  | Server-wide AI/ML API key ([get one](https://aimlapi.com/app/keys)). |
| `AIMLAPI_BASE_URL` | Optional custom base URL (defaults to `https://api.aimlapi.com/v1`). |

## Models

| Id                                    | Label             |
| ------------------------------------- | ----------------- |
| `anthropic/claude-sonnet-5` (default) | Claude Sonnet 5   |
| `openai/gpt-5-5`                      | GPT-5.5           |
| `google/gemini-3.5-flash`             | Gemini 3.5 Flash  |
| `deepseek/deepseek-v4-flash`          | DeepSeek V4 Flash |

The model selector is filled from the public catalogue
(`GET https://api.aimlapi.com/v1/models?include=all`, no key needed): models of
type `openai/chat-completions` that support both tool calling and streaming.
If the catalogue cannot be fetched, the list above is shown instead.

## BYOK (bring your own key)

A tenant credential saved for the `aimlapi` provider via the AI chat
credentials API (`/api/ai-chat/credentials`) always takes precedence over the
`AIMLAPI_*` environment variables. The environment variables act as the
server-wide fallback when no tenant credential is configured.
