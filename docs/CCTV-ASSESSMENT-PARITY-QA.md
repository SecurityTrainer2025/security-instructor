# CCTV assessment approach and staging acceptance

The private learner package has 10 bilingual units (40 planned hours) and 30 guided exercises. For this draft, each unit is one assessed digital lesson. Slides, glossary and hands-on exercises are content, not separate assessed lessons. If the delivery map expands, review five scored items for each additional lesson before opening registration. Do not publish the private question packet or keys.

## Verified precedent and CCTV decisions

- Fire: five questions per assessed lesson with an 80% minimum and 30 final questions with a 70% minimum. Its separate catalogue initial-assessment link is not a gate in Fire self-study.
- Traffic: adds a ten-question diagnostic, separate unit assessments, feedback before the final, timed/resumable final and cohort-specific retakes. These features, and a fourth choice, are not implied requirements for this draft.
- CCTV follows the common pattern: bilingual bank, five questions per assessed lesson (pass 4/5), server-generated option/question order, private scoring, fail-closed sequencing and 30 final questions (pass 21/30). Current reviewed items have three choices. Do not add weak distractors or copy a retake limit without owner review.
- The course-specific sequence is lessons → final → instructor-rated practical → feedback → certificate. Practical QA uses the workbook structure (30 items scored 0–2, 80%, no critical failures). Fixture-only critical positions are deliberately synthetic, not the approved instructor rubric. No client-supplied aggregate score or raw ratings are stored.
- Ask SI remains a separate study helper. Learner-facing answer keys or assessment submissions are not sources for it.

Source comparators: [shared Fire/Traffic self-study](https://github.com/SecurityTrainer2025/security-instructor/blob/main/backend/self-study-routes.js) and [Traffic curriculum and thresholds](https://github.com/SecurityTrainer2025/security-instructor/blob/main/backend/traffic-course-curriculum.js).

## Verification and release boundary

Run `node --test backend/cctv*.test.js` after installing backend dependencies. Route fixtures exercise active synthetic enrollment, ordered score persistence, practical and feedback, and the real certificate issuer, render/verify handlers and QR encoder against an in-memory database double. These are not live deployment or browser results. Run the existing certificate regression smoke for other courses without changing their logic.

All writers are admin-only, disabled by default, restricted to the named staging database, synthetic identity and approved bank revision. No learner-facing registration, live delivery, real records, emails or certificate was activated. Before release: approve the owner rubric and assessment/lesson map; verify the authorized learner interface, practical/feedback and certificate display/QR on a disposable isolated staging environment and a real browser; never point shared course staging or production at this fixture.
