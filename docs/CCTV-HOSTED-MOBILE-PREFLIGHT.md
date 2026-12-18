# CCTV hosted / mobile classroom pilot preflight

Status: local course and both roles tested; this is a release checklist, not a deployment. Do not open production registration, change shared test services, enable outbound mail, or move private materials to a public repository.

## Hosting gates

- The current static staging UI and AVS staging backend follow the same unified branch, so they are not independent CCTV isolation. The manually deployed staging backend follows a different article-fix branch. No CCTV-only web service or verified database isolation was found.
- Keep the development listener and QR loopback behavior for local testing only. A separately approved hosted QA service would need its own branch pinned to the tested revision, HTTPS origin, a health check on its assigned PORT, its own allowed staging database and different narrowly scoped credentials. Do not flip the local flag on an existing hosted service. Before hosting, add/test a separate hosted-pilot mode: pinned HTTPS origin for UI/API/QR, manual certificate display on that same API, and strict production refusal. Never allow client/Host-controlled URL construction.
- Render's [free service limitations](https://render.com/docs/free) and [outbound IP ranges](https://render.com/docs/outbound-ip-addresses) apply. If using a separate [Atlas free test project](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/), verify quota and an appropriate isolated DB user and [network access list](https://www.mongodb.com/docs/atlas/security/add-ip-address-to-list/) first. Do not reuse production or shared staging credentials or open the DB to all IP addresses. Never send bank, SSH details, session tokens or env values via GitHub, logs or chat.
- Provision only synthetic learner/account/cert data. For a hosted mobile smoke use a synthetic bank and lesson fixture until access controls and database identity are independently checked, and suppress all outbound e-mail. Stage-only credentials/expiry/retirement are a separate gate, not production authentication.

## Academic sign-off

- The original practical workbook has 30 distinct checks, scored 0/1/2, 8 marked critical. Its rule is 80% or above after all 30 are assessed, and all critical checks score 2. The local web QA fixture uses deliberately different placeholder critical positions. Do not promote that fixture to the live programme.
- Owner reviews the exact private rubric revision (including the eight critical flags), delivery map, and use of the approved assessment bank before any real registration. Re-run boundary cases: incomplete 29/30 is pending, exactly 80% with all critical checks fully met passes, a single critical miss fails despite a high score.

## Phone acceptance

- Safari on physical iPhone and Chrome on physical Android: temporary-code sign-in, right-to-left and English layouts, input keyboard/focus, glossary and simulator controls, five questions and unit unlock, refreshed tab, expired/revoked code without credential persistence.
- Assessor and trainee in separate sessions: practical assessor-only; learner feedback unlock after practical; final no-email synthetic certificate; scan QR with a second device and verify the isolated hostname and valid response. Disable the test accounts and remove test records at the end.
- Report separately: local DOM/Chromium emulation, physical mobile, hosted endpoint, real learner readiness. A simulated 390px viewport is not iPhone Safari.
