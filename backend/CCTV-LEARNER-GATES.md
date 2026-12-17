# CCTV learner eligibility: inactive staging draft

This is the audited eligibility layer, not a working learner launch. It supersedes the two-score synthetic completion check in #50 for CCTV only. There is no public learner registration, progress writer, exam bank or key, approved simulator, launch configuration, or production enrollment/certificate eligibility.

## QA endpoints after separate isolated acceptance

The existing authenticated staging boundary from #50 is required, including `SI_CCTV_STAGE_QA=true`, the exact named staging database, verified CCTV draft fixture and QA email. A second switch, `SI_CCTV_LEARNER_QA=true`, is off by default. Never enable either switch on production.

- `POST /api/admin/cctv-qa-learner-registration`: existing authorized admin only; a synthetic learner identity is set server-side and marked as the QA self-study track. No content or scores are accepted and no email is sent.
- `GET /api/admin/cctv-qa-learner-progress/:enrollmentId`: same staging/admin/QA-identity checks. Returns covered milestone names, next step, and eligibility only. No scores, answers, feedback text or trainee identity are returned.
- Existing completion and repair/issuance routes enforce the same full guard. No CCTV certificate is approved by the older QA score controls or by public registration. Synthetic certificates use the existing staging-only view, QR and no-email path.

## Trusted eligibility sequence

Activate the staging QA enrollment, then pass each of 10 checks in order, 4/5 per unit. Final is 21/30. Next practical score is at least 80/100 and zero critical failures. Submit feedback after practical. The read-only evaluator accepts only matched course/enrollment/trainee/policy and expected writer metadata from `cctvlearnercheckresults`; malformed, duplicate, stale/latest failed, or out-of-order evidence does not count. Do not write client-submitted scores to that collection. Tests use synthetic in-memory records only; this draft does not supply any writer or seed records.

## Minimum release sequence

1. Approve and version exactly ten AR/EN learner units and authorized practical assets. Use original fictional/browser practice if contributor simulator permission is not explicit. Do not stage the actual borrowed simulator without permission.
2. Store instructor-only, approved randomized five-question unit banks and a thirty-question final privately on the server. Build stage-only authenticated grading, unit unlock, instructor rubric/audit, and feedback writers against the evidence contract. Never serve question keys to a learner page.
3. On isolated staging test registration, course/session and tenant boundaries, mobile layout, answer/rubric provenance, progression/failure/retake, feedback, issuance, QR scan, duplicate prevention, email suppression, and rollback. Leave this branch inactive until the actual end-to-end check passes.
4. Deploy public preview assets independently if approved. Open registration and certification on the main platform only after owner-approved release of the materials and staging acceptance, backed by a separate production rollout review. Other courses should remain unchanged.

Tests: `node --test backend/cctv-learner-gates.test.js backend/cctv-stage-pilot.test.js`.
