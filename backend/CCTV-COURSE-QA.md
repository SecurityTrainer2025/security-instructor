# Local-only course Q&A: CCTV staging draft

This endpoint does deterministic retrieval; it does not use a model, external service, browser, email or outbound network. It reads limited bilingual learner fields from the specifically approved course draft revision for Unit 1 through Unit 10. It does not read enrollment or assessment records; exercise entries, test items and credentials are never indexed, returned or sent to a provider. The cloned public files remain free of the actual course packet. Content readback is limited to the authenticated staging administrator. This does not make a learner chatbot live.

## Admin-only endpoint

`POST /api/admin/cctv-course-qa` with the existing admin authentication:

```json
{"language":"ar","question":"إزاي أوثّق الطابع الزمني عند تسليم الوردية؟"}
```

Send one Unicode question up to 360 characters. Omit `language` or use `auto` for language detection, or supply a response-language BCP 47 tag such as `ar-EG`, `en-GB`, or `es-MX`. Question-language detection is independent of the requested response language. The route responds with short related learner excerpts and unit, section, content version and revision references. It may cite multiple units. A relevant quote may not fully answer the question. It returns graceful uncertainty for insufficient matches and does not invent a response. It can state the draft's 10 units and 40 planned hours, but cannot confirm a schedule, registration, official test format, credentials or certificates.

Questions stay inside the staging service in memory and are not echoed, saved or logged by the handler. Identifying patterns, links, requests for real footage, tests/keys and security-control bypasses are filtered conservatively; no pattern filter detects every possible identifying phrase, so send only non-identifying course questions. No requests or answers go to a model. The app rejects restricted input before reading the learner draft. Returned passages come from title, outcome, principle and walkthrough only, capped to 360 characters each (at most three). Render all answers and excerpts as text, never HTML. The application emits `Cache-Control: no-store`.

## What language support means in this draft

- The draft accepts Unicode, but does not claim to understand all languages or dialects. It recognizes Arabic and English course phrasing plus common tested Egyptian, Gulf, Levantine, and Maghrebi examples. Arabic-script questions with insufficient signals, including unrecognized dialects, may need rephrasing.
- Fixed French, Spanish, and German course-term bridges help find relevant passages. They are not full translation or general conversation. The response can show a localized notice while the cited excerpts stay in their original Arabic or English. For unfamiliar inputs, it asks the reader to try Arabic or English instead of inventing an answer.
- Response metadata reports `detectedLanguage` (`und` when no language is confidently matched), `requestedLanguage`, effective `language`, `languageFallback`, and `sourceLanguage` when applicable. An unsupported requested response language falls back to a known language rather than assuming a translation. A source language note flags mixed-language display.
- Local exam/footage refusal cues cover tested Arabic, English, French, Spanish, and German phrases, not every wording. Unrecognized questions do not load the draft. No response can include the exercise collection or an assessment record.

## Separately authorized stage acceptance

- Start with the #50 named staging database, valid course fixture, `SI_DEPLOYMENT_ENV=staging`, `SI_CCTV_STAGE_QA=true` and configured QA identity. Production is excluded.
- Review and approve the exact imported revision in #51 before setting `SI_CCTV_COURSE_QA=true` and `SI_CCTV_COURSE_QA_REVISION` to its positive integer. The service never falls back to the newest revision. The flag/revision are unset by default; an unknown configured revision yields no draft.
- Use only synthetic data to confirm stage authentication and disabled/production rejection, Arabic and English retrieval against all ten topics, references to multiple units, restrictions and no-match behavior. Do not log or attach the packet or live questions.
- Do not connect any external provider for this route. The separate #52 Unit 1 fixed-action adapter is independent and remains off. Before any future use of a provider, independently approve the provider, minimal non-sensitive context, cost and data handling. Never forward raw questions, footage, personally identifying data or private assessment items.

`node --test backend/cctv-course-qa.test.js` uses synthetic fixtures and no network.
