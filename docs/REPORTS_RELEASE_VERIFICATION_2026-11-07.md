# Reports release verification — 7 November 2026

The user authorized completing the blockchain verification screen, publishing the faster Overview, testing report functions and retaining the MSI launcher. This is a scoped release; the preceding general Firebase release hold does not block these explicitly approved changes. Unrelated Customer, URL, parcel/camera and phone work remains outside this release.

## Installed and published behavior

- Retained blockchain observations and linked exceptions show the result, current shipment reference, shipment ID captured in the observation, evidence type and saved transaction hash together. Canonical snapshot identity, owner, kind and record checks prevent a changed registration from being presented as the original transaction. Missing or changed historical linkage is explicitly unavailable.
- Overview loads its permitted source summaries through one read-only grouped command. The approved role selects the exact source set within one report transaction, with the existing scope authorization before it. Source queries, Driver assignment joins, aggregators and result validators are preserved. The whole command retains a 15-second limit, cancellation, runtime checks and a 2 MiB aggregate response limit.
- The client enforces exact envelopes, source validation, session/period/role fences and a 21-second limit including queue wait. Focused reports, filters, detailed source records, chart tables and CSV export retain their existing functions. Same-session return reuses completed Overview results.
- Only the reviewed frontend patch was applied to the previous sealed Hosting source. Unrelated development source was excluded. Hosting-only release `4429698360d44815` replaced `f24950062c7af1ca`; the first screen release had replaced `044ecad428b2a991`.

## Measured live results

On the existing signed-in Admin session, using 1–7 November 2026:
- Before this task: a fresh four-card Overview refresh took 15,210 ms.
- Published grouped implementation: initial Reports opening took 4,747 ms; a fresh manual refresh took 4,336 ms, with zero ready cards immediately after refresh started and all four ready at completion.
- Returning from Inventory to Overview displayed all four completed cards in 281 ms.
- Live Active products source drilldown opened successfully and Export current page CSV produced a download.
- Earlier in this same release task, a retained delivery observation was opened live and showed its result, current reference, captured shipment ID, Proof of Delivery kind and transaction hash together. This was a saved observation, not a new wallet signature or a claim of current registry re-verification.

Timings are observations on this MSI/network session, not a guaranteed service-level limit.

## Verification

- QA build/typecheck passed; full lint had zero errors. Eleven pre-existing warnings remain after removal of a new unused test variable; focused new files lint cleanly.
- Eight grouped client tests, ten grouped command tests and ten existing report command regressions passed. The installed main command files independently passed all twenty backend checks.
- The original loopback smoke and QA suites passed, covering stock, access and warehouse handover regressions.
- Guarded real-emulator acceptance passed eight groups, including all 23 statistics presets against complete source aggregates; full count21 versus page20 and CSV agreement; Malaysia nanosecond boundaries; grouped Manager/Driver parity; current-assignment removal; invalid dates; Customer/foreign-scope denial; and role revocation. Exact fixture cleanup and before/after preservation passed.
- Actual local browser tests passed automatic grouped loading, manual refresh, focused statistics, filters, source reads, same-session retention, logout clearing and desktop/narrow layout.
- Existing reporting UI and blockchain observation UI suites passed earlier in this task (17 and25 checks respectively).
- Current-source secret checks passed on both QA and installed main (1,095 files); reachable-history scan passed earlier in this task. No commit or push was made.
- All17 published static assets, both Firebase-managed initialization routes, exact Hosting-only configuration, public backend identity/CORS and desktop/narrow sign-in smoke were verified after publication.

## Launcher and preservation

The existing Desktop command restarted the owned API and AI workers against refreshed manifests. Official stock and delivery manifest preparation reproduced the expected metadata, changing only reviewed source pins. Final `Start-IILAS-Demo.cmd --check-only --no-open` returned all five READY and SERVICES CONNECTED.

The installed runtime verifies867 source files,11 frozen artifacts and25 preserved non-lock proof files. The same durable chain process, head and registry were preserved; no replacement chain or registry was created. This task tested service restart and the normal launcher, not a physical Windows reboot. The existing notice about pending fresh wallet verification remains accurate.

Use the existing Desktop Start IILAS Demo shortcut after signing into Windows and connecting to the internet. MSI must remain awake and online for the hosted website's local backend.

## Local evidence

- Current ignored release: `C:/Users/Home/OneDrive/Documents/FYP CWK project full/iilas-fyp/outputs/spark-msi-demo-20261028/reports-overview-grouped-20261107-1794032281965`
- First screen release: `C:/Users/Home/OneDrive/Documents/FYP CWK project full/iilas-fyp/outputs/spark-msi-demo-20261028/reports-completion-20261107-9b1412fa-f909-41d3-af0a-905be55d247a`
- QA grouped browser/client evidence: `C:/Users/Home/iilas-qa-20261106/outputs/reports-overview-grouped-20261107`
- QA guarded acceptance: `C:/Users/Home/iilas-qa-20261106/outputs/report-release-acceptance/results`
- Current private binding: `outputs/spark-msi-demo-20261028/desktop-launcher-20261102/binding.private.json`

Private runtime/configuration, datasets, model artifacts and receipts stay local. Original Word portfolios were not edited.

