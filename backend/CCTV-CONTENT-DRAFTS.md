# CCTV learner-content drafts (private staging authoring)

This is an administrative draft store, not a learner course launch. It has no public read route, enrollment toggle, learner progress, scoring, certificate effect, email, media upload, simulator, or test answer records. The existing stage pilot's exact named staging database, explicit flag, configured QA email, and draft course fixture are required. Administrators authenticate through the existing admin API.

## Import the reviewed learner-only packet

Use authorized staging only. Keep the packet outside GitHub and confirm it contains no exam keys, personal data, or contributor simulator files/links. Review the actual prose before importing; the service enforces structure and plain text but does not inspect prose for undisclosed sensitive information.

- `POST /api/admin/cctv-content-draft`: pass the reviewed JSON packet with one extra top-level `expectedRevision` (0 for the first import). A successful write returns a revision number and counts, without echoing the submitted content.
- `GET /api/admin/cctv-content-draft`: read the latest imported draft. A 404 means there is no imported draft or staging authoring is disabled.
- `GET /api/admin/cctv-content-draft/1`: read a specific immutable revision. Authenticated readback uses `Cache-Control: no-store`.

Send requests with the existing admin Bearer authorization and JSON content type; never post a token or the packet to GitHub. A 409 means another revision exists: read the latest, review it, and deliberately choose whether to retry with the newer revision. No revision is overwritten. Source metadata is accepted for compatibility but not stored or returned.

Packet identity: `courseId: CRS-CCTV-001`, `slug: cctv-security-control-room-operations`, a short `contentVersion`, and `status: internal-review-not-live`. The flags `registrationEnabled`, `containsExamKeys`, and `containsSimulator` must all be false. Units `cctv-u01`–`cctv-u10` stay in supplied order, four hours each. Each unit has bilingual title, outcome, principle, walkthrough, and three exercises (`P01-1` through `P10-3`) with bilingual title, case, three steps, and deliverable. The maximum packet size is 128 KiB.

Run `node --test backend/cctv-content-drafts.test.js` using the generated, synthetic fixture. For staging acceptance, confirm admin-only POST, exact latest/historical readback, stale-write rejection, and no public import/read routes. If a future admin or learner UI presents imported text, insert it with textContent or equivalent escaping, never raw HTML.
