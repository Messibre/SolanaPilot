# AI providers

SolanaPilot sends your request, and the program files it needs, to the provider you choose. Nothing goes to
another provider unless you add it to `solanaPilot.fallbackOrder`.

| Provider | Key | Where requests go |
|---|---|---|
| Google Gemini | yes | Google, through `@google/genai` |
| Anthropic Claude | yes | `api.anthropic.com` |
| OpenAI | yes | `api.openai.com` |
| OpenRouter | yes | `openrouter.ai`, which passes them on to the model's provider |
| Ollama | no | This computer |
| Custom | optional | The address in `solanaPilot.customEndpoint.baseUrl`. It must speak the OpenAI chat format |
| Demo | no | Nowhere. No AI, always the same counter program |

The models are listed in [`src/ai/models.ts`](../src/ai/models.ts), with the date they were last checked. **To update a model, change
that file only.** You can also type any other model name in `solanaPilot.model`.

## Keys

- **SolanaPilot: Set API Key** saves a key in VS Code's secret storage, separately for each provider, and checks it.
- A key for the custom server belongs to that server's address. If you change the address, you enter a key again.
- Environment variables are not read.
- **SolanaPilot: Remove API Key** deletes it.

## Ollama

Install it from [ollama.com](https://ollama.com), get a model, and choose Ollama in the panel:

```bash
ollama pull qwen2.5-coder:7b
```

Small models often fail to write a Solana program that builds. The run then ends after three fixes and says so.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `solanaPilot.provider` | `gemini` | The provider |
| `solanaPilot.model` | empty | Empty means the first model in `models.ts` |
| `solanaPilot.fallbackOrder` | empty | Providers to try when yours fails. **They receive your code too** |
| `solanaPilot.timeouts.requestMs` | 300000 | Longest wait for one answer |
| `solanaPilot.timeouts.ollamaMs` | 900000 | The same for Ollama |
| `solanaPilot.retries.maxRetries` | 2 | Repeats after a temporary error, at the same provider |
| `solanaPilot.budgets.maxSteps` | 25 | Most requests in one run |
| `solanaPilot.budgets.maxTokens` | 500000 | Most tokens in one run |

## Add a provider

1. Write `src/ai/providers/<name>.ts`: a class that implements `LlmClient` from `src/ai/types.ts` and sends its requests with
   `callProvider` from `providers/http.ts`. That gives it the address check, the time limit and typed errors.
2. Add its id to `providerIdSchema` in `src/core/validation.ts`, its name and models to `src/ai/models.ts`, and its case to
   `createClient`.
3. Test it with a fake `fetchFn`: an answer, a wrong key, a rate limit, a cut-off answer, and that the key only goes to the
   right host.
