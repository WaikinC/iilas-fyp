## Development layout — 6 November 2026

Use `src/features/` to find the implementation for a specific screen. Use `app/` for the web shell, stylesheet entry points and compatibility imports.

| Area | Where to work | Path contract |
| --- | --- | --- |
| Dashboard | `src/features/dashboard/Dashboard.tsx` | The web shell and browser fixtures still load the export at `app/Dashboard.tsx`. |
| Shipment picker | `src/features/shipments/ShipmentItemsPicker.tsx` | The original `app/` entry exports the component and its item type. |
| Product images | `src/features/catalogue/productImage.ts` | The existing `app/` import exports the image helper and size limit. |
| Shared UI and validation | `src/components/`, `components/ui/`, `hooks/`, `lib/` | The UI generator uses `components.json`. The cloud Vite build and Functions preparation resolve specific files under `lib/`. |
| Firebase backend | `backend/functions/` | Firebase deploys this package. The preparation and staging scripts copy shared contracts to explicit destinations. |
| Android and contracts | `android/`, `blockchain/` | Capacitor, Gradle and Hardhat resolve these package and source roots. |
| Launcher and local services | `tools/desktop-launcher/`, `tools/msi-backend/`, `tools/msi-gateway/` | The installed Desktop shortcut uses its approved local launcher and runtime paths. Its preparation verifies exact source and artifact hashes. |
| Reporting checks | `scripts/qa/reporting/` | The old `scripts/*-qa.mjs` entry points still forward to the moved checks. Browser fixtures stay under `scripts/fixtures/`. |
| Research | `research/`, [model catalog](../research/model-catalog/README.md) | Training and inference entry points and original run directories retain their recorded paths. The local `research/models/` library groups selected weight copies by model and role. |
| Documentation | `docs/`, `docs/archive/qa/` | Historical QA reports are under the archive. The scope and roadmap remain at the repository root. |

The project uses the existing CSS import order in `src/main.tsx`. Parcel UI fixtures load the original camera and capture paths. Frozen Python inference and launcher preparation check exact source and artifact identities, so changes to those paths require a verified local preparation.

## Spark + MSI adapters — 28 October 2026

`tools/msi-backend/` is the selected Spark route for trusted commands and private proof files; Python services and the local chain remain on MSI. `tools/msi-gateway/` and Firebase Functions retain the earlier local/hybrid compatibility paths. Private preparation/owner/checkpoint/artifact receipts stay under ignored outputs. The full workspace remains together; see [current operations guide](SPARK_MSI_DEMO_GUIDE_2026-10-28.md).

# IILAS project structure

## Current MSI workspace — 21 October 2026

The complete local workspace is `C:/Users/Home/OneDrive/Documents/FYP CWK project full`. Keep this folder together:

- `iilas-fyp/`: executable application and the only Git checkout; run Git/npm commands here. Origin is the private `WaikinC/iilas-fyp` repository.
- `fyp-cwk-2/`: both original report portfolios, documentation/handover and 23 saved skill packages.
- `private-config/`: local configuration and preserved historical emulator snapshot; never display its values or upload it.
- Root `Enter-IILAS.ps1` and `Start-IILAS.ps1`: toolchain selection and local App/Emulators startup. Dot-source Enter-IILAS before terminal work; use Node22.13+within22, JDK21 and `npm.cmd`/`npx.cmd`.

Research Python is `C:/Users/Home/.venvs/iilas-fyp/Scripts/python.exe`. Datasets, models, private labels/results, emulator exports and recovery archives remain local and ignored. The outer workspace and report archive must not become a second Git repository or a whole-bundle upload. Local browser checks use literal `http://127.0.0.1:5173` or `http://localhost:5173`; hostname/LAN URLs choose different Firebase endpoints. Reuse the configured loopback emulators sequentially without starting a duplicate stack.

The laptop paths below are historical descriptions retained for provenance; use the current MSI paths and root `MSI_SETUP_STATUS.md` for recovery.

The executable project is `C:/Users/choon/Documents/FYP/FYP`. Its tracked application files are published at `WaikinC/iilas-fyp`. GitHub starts at the contents of that folder; it does not add another `FYP` wrapper directory.

`C:/Users/choon/Documents/ChatGPT/fyp cwk 2` is a separate documentation archive containing saved reports, source links, skill packages and Markdown snapshots. It is not another application checkout, so its top-level folders differ from the application repository.

## Application folders

```text
iilas-fyp/
├── app/                  Web shell, global styles and compatibility entries
├── src/
│   ├── main.tsx          Browser entry point
│   ├── components/       Shared forms, pagination and dialog behaviour
│   └── features/         Stock, warehouse, purchasing, delivery and staff access
├── components/ui/        Reusable UI components
├── hooks/                Shared React hooks
├── lib/                  Firebase access, validation and business helpers
├── backend/functions/    Trusted Firebase commands and backend dependencies
├── blockchain/           Solidity contracts, deployment and contract tests
├── research/             Python training, inference and evaluation workflows
├── public/               Static browser assets
├── scripts/              Setup, validation, security and QA entry points
│   └── qa/reporting/     Reporting checks and their fixtures and helpers
├── docs/                 Data contracts, setup and dated verification records
├── vendor/               Retained third-party styles and licence notices
├── .githooks/            Commit and push credential checks
├── index.html            Browser page metadata and application mount
├── vite.config.ts        Active React/Vite build and development configuration
├── firebase.json         Firebase hosting, backend and emulator configuration
├── firestore.rules       Firestore access policy
├── storage.rules         Evidence storage access policy
├── firebase-config.example.json
├── package.json
└── README.md             Application features and user instructions
```

The `app/` and `src/features/` split keeps the shell and legacy imports available while placing screen-specific implementations with their features.

## Why local folders are missing on GitHub

Git records files. Empty folders do not appear in a repository. Dependencies, local configuration and generated runtime files are also intentionally excluded:

| Local path | Why it stays local |
|---|---|
| `node_modules/`, `backend/functions/node_modules/` | Installed from the committed dependency locks. |
| `firebase-config.json`, private `.env` files | Live configuration and credentials; use the tracked blank examples. |
| `dist/`, generated backend helper copies | Recreated by build/preparation commands. |
| `outputs/`, `output/`, emulator exports and logs | Local test evidence, recovery files and disposable account data. |
| `.firebase/`, `.sites-runtime/`, `.wrangler/`, `.next/` | Generated CLI state or retained local state from earlier tooling. |
| Research datasets/models and blockchain caches | Private input data or generated research/contract artefacts. |

Use `git ls-files` to see what belongs to the repository. `git status --short` shows pending tracked changes and new unignored files. A fresh authorised clone contains the same committed source paths as the working application's current commit, rather than every generated local folder.

## Hosting cleanup — 17 October 2026

The user requested removal of OpenAI integration. The unused `.openai/hosting.json`, ChatGPT sign-in helper, Sites build plugin, Cloudflare/D1 example data layer, preview scripts and their dedicated dependencies were removed. The former placeholder config contained only null D1/R2 bindings, not an OpenAI API key. The active Vite config now uses the standard `vite.config.ts` filename; the npm scripts and TypeScript config point to it. `install:ci` uses normal npm installation and verifies Vite. Firebase remains the application's authentication, database, backend and hosting platform.

The secret guard now also recognises legacy, project and service-account OpenAI-style keys, with redacted test scenarios. Historical commits are still scanned before a push. Removing unused non-secret scaffolding does not require another history rewrite. Historical documentation retains its original tool provenance; the root README contains application features and user workflows. The previous README is preserved in `IMPLEMENTATION_HISTORY.md`.

## Verification

The working checkout passed build, lint and all ten secret-guard plus three configuration scenarios. Lint retains four existing image warnings; build retains the existing bundle-size advisory. The package lock matches package.json, with 1,475 locked packages after cleanup versus 1,668 before. Eight dedicated direct dependencies were removed. Deleted hosting helpers have no remaining references in tracked application code, and the README/setup/structure links resolve.

A separate clean clone installed 1,347 platform-applicable packages using `npm run install:ci`, with Vite verified by the installer. Installation completed successfully with upstream deprecation notices and a nonfatal Windows optional-package cleanup warning. Its build succeeded using automatically created blank ignored Firebase configuration. Startup served the IILAS page and transformed both React entry modules through `vite.config.ts`. The original working Firebase configuration remains byte-for-byte unchanged. No database changes or production deployment were performed.
