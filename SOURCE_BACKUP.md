# IILAS source backup

This snapshot combines the application checkout with the verified web and transport backend source from the 18 November 2026 releases. It includes the web app, Firebase backend and rules, Android source, Solidity contracts, Python research and inference code, and the MSI launcher source.

Use Node.js 22.13 or later within major version 22. Run npm ci, then npm run build. Configure Firebase locally using firebase-config.example.json. For local Firebase emulators and Android builds, use JDK 21 and consult the application README and setup guides.

Install dependencies from the lockfiles. Configure approved Firebase access, local AI model artifacts and launcher bindings separately. The source snapshot excludes credentials, live and emulator data, private datasets, model weights, installed dependencies, generated distributions, test suites and agent workspace files.

The MSI launcher source is under msi-launcher. Its README explains the expected workspace layout.
