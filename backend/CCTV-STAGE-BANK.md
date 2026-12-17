# CCTV private bank validation and disposable grading QA

This is a default-off, admin-only assessment QA draft. It does not open registration, expose learner exams, save attempts or results, create enrollments, advance #56 progress, issue certificates, or send emails. Git includes synthetic test items only. This change does not import the actual bank or add any storage/upload endpoint.

## Isolated stage prerequisites

- Existing staging authentication, exact isolated database, authorized QA identity and draft CCTV course fixture from #50.
- `SI_CCTV_LEARNER_QA=true`, `SI_CCTV_BANK_QA=true`, and `SI_CCTV_BANK_QA_VERSION` set to a separately approved immutable revision. No deployment settings were changed.
- After private editorial review and separate authorization, provision the exact bank server-side in the isolated `cctvprivatebanks` collection, in a record with `courseId: 'CRS-CCTV-001'`, `version`, `qaApproved: true`, and `packet`. Never overwrite or reuse a version. No credentials, private bank or assessment material go to Git. The private packet retains its review-draft status; this checks staging approval, not production approval. The operator must confirm that prompts and choice text do not themselves reveal answer keys or sensitive material.

## Admin QA routes (after authorization)

- `GET /api/admin/cctv-qa-bank-attempts/readiness`: checks the pinned private record and exact canonical packet shape, including 50 five-item unit checkpoints and 30 final questions (three per unit), bilingual prompts/choices, and 4/5 and 21/30 thresholds. Returns metadata only.
- `POST /api/admin/cctv-qa-bank-attempts`: body {kind: 'lesson', unit: 1, language: 'ar'} or {kind: 'final', language: 'en'}. Shuffles question and choice order server-side; projects only requested-language prompt/choice text and temporary opaque question/choice IDs. Never returns canonical item IDs, original A/B/C IDs, correct choices or rationales.
- `POST /api/admin/cctv-qa-bank-attempts/:attemptId/grade`: body {answers: [{questionId, choiceId}, ...]}. Requires each assigned question exactly once and an allowed choice for that question. Server grades against the in-memory protected mapping and returns only {correct, total, passed}. A submission consumes the attempt before validation; failed or invalid attempts cannot be retried. Revoking bank QA approval blocks grading.

Readiness, item delivery and grading send `Cache-Control: no-store`. The adapter logs no questions, answers, tokens or errors. Attempts expire after five minutes and are tied to a hash of the admin session token; the hash and protected mapping stay in process memory. Limits and state are process-local, not a durable, distributed learner exam system. There are no real provider calls or network services beyond the existing stage database.

## Before the real learner workflow

Verify the privately approved revision on a separately authorized staging deployment, then design durable authenticated learner attempts, course/access and unlock binding, approved retakes and audit, trusted grade writers for #56, reviewed instructor practical rubric, and feedback submission. The grade response from this draft is never an eligibility record. Final approval must include real end-to-end testing of the narrowly released flow. This draft changes only the admin test route.

`node --test backend/cctv-stage-bank.test.js` exercises synthetic fixtures without database connections.
