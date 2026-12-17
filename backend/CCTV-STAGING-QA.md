# CCTV control room workflow: isolated staging QA only

Course code: `CRS-CCTV-001`; slug: `cctv-security-control-room-operations`. The 40-hour, 10-unit draft is seeded only when the existing named staging database is connected with `SI_DEPLOYMENT_ENV=staging`, `SI_CCTV_STAGE_QA=true`, and a configured `SI_QA_TEST_EMAIL`. It cannot be activated through course management. Public registration denies the CCTV course on both production and staging. The public course API does not expose the staging draft.

## Check against isolated staging before trying to deploy

1. Deploy the same branch to separate, authorized staging API/UI targets. Verify the API health reports the configured staging database. Leave production settings untouched.
2. Sign in to the staging admin. Open Course Management and confirm that the draft shows code, 40 hours, and its planned topics. Materials and Batches use the same shared code; check selectors, and use only sample rows. Reports should include the synthetic enrollment by its code when the relevant report is loaded.
3. Under Registrations, click **Create CCTV QA registration**. The authenticated server action makes an individual test enrollment with synthetic identity fields. There is no learner registration link or message. Never enter real trainee or equipment data.
4. Save a theory and separately a practical record from the assessment dialog. Try completing without each required record; expect rejection. Try a failing practical or a single critical failure; expect rejection. With theory ≥70%, practical ≥80%, and zero critical fails, the latest matching records should permit completion. These are QA thresholds, not a final published policy. Admin-entered score and practical critical failure count are evidence; the server derives the pass/fail result. Registration scores and a submitted pass label cannot qualify a certificate.
5. From Certificates, open and verify the result and scan or decode its QR. Both should stay on staging, and certificate email status should be `qa_suppressed`. Repeat completion and check that no duplicate certificate is issued. Use no real identities in these checks.
6. Verify production GET /api/courses excludes the CCTV managed record and no public CCTV enrollment or certificate can be created. Use read-only checks against real environments unless an owner separately authorizes stage test data.

The existing Course Management, Registrations, materials, batch selectors, Reports, and Certificates use the course ID. Learner lesson delivery, simulator distribution, learner assessment bank/progress, CCTV-specific feedback and statistics, and release acceptance have not been wired or approved. No course package or contributor simulator is included.

Offline regression tests: `node --test backend/cctv-stage-pilot.test.js`. They exercise in-memory staging isolation, draft collision/idempotency, allowed identity, independent assessment components, latest attempts, score thresholds, critical failures, and course/enrollment/trainee linkage. These tests do not substitute for a deployed browser/Mongo/QR staging check.
