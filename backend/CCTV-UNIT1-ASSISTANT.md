# CCTV Unit 1 assistant: parked staging API

This backend is not connected to a page and is disabled by default. It cannot accept learner questions, write progress, issue certificates, run an exam, or read imported lesson drafts. The approved actions are limited to explanations, ordinary examples and term definitions for Unit 1 shift handover and role boundaries.

## Endpoint

Admin-authenticated `POST /api/admin/cctv-unit1-assistant`. The request accepts exactly four strings:

```json
{"unitId":"cctv-u01","language":"en","mode":"simplify","topic":"check"}
```

- `language`: `ar` or `en`.
- `mode`: `simplify`, `example` or `term`.
- `topic`: `check`, `confirm` or `record`.

No questions, extra fields, references to individual learners, or other units are accepted. The response carries those same fixed action fields and plain-text `answer`, sent with `Cache-Control: no-store`. A future reviewer must use safe text rendering and review Arabic and English responses before wiring any output to learners.

## Requirements for a later authorized staging check

The exact named staging database, `SI_DEPLOYMENT_ENV=staging`, `SI_CCTV_STAGE_QA=true`, a configured QA identity, and the existing CCTV draft course guard from #50 must all pass. In addition, the staging backend needs all of:

- `SI_CCTV_UNIT1_ASSISTANT=true`
- `SI_CCTV_ASSISTANT_PROVIDER=openai`
- `SI_CCTV_ASSISTANT_OPENAI_ENABLED=true`
- `SI_CCTV_ASSISTANT_OPENAI_MODEL`: explicitly approved model that supports Responses API structured output; there is no default model.
- `SI_CCTV_ASSISTANT_OPENAI_API_KEY`: existing approved secret, supplied only on the server. Do not create an account/key or request spending through this change. No credential is included in Git.

Do not set these values or call an external provider without a separate approval of the selected project, model, budget or quota, and fixed generic topic data. Missing settings fail closed, including in staging. Production remains excluded even with all flags present.

The optional adapter uses the [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) with fixed server instructions, static summaries, no tools, a narrow structured output, and `store:false`. This setting is not a guarantee of zero provider retention; see [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data). It never forwards imported private lesson text, exam items, questions, or learner details. The application does not log inputs, responses, or provider exceptions. Authentication records managed elsewhere are outside the scope of this route.

It permits one concurrent call and at most six attempts per minute per backend process, with an eight-second timeout, 420 output-token ceiling, no retries, and rejection of unusable responses. These are not a cross-instance or financial spending limit. A later live staging check should use separately approved project-side controls. The included tests only use injected mocks and make no network requests.

`node --test backend/cctv-unit1-assistant.test.js`
