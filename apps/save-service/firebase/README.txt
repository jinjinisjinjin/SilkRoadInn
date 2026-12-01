SilkRoadInn Firebase closed save pilot

Scope
- Optional Firebase Auth password provider and Firestore REST transport for the existing full-snapshot sync engine.
- cloud-config.js remains disabled in ordinary builds. Only an explicit isolated pilot overlay enables it; no URL parameter enables cloud access.
- Standard and assisted-energy Android installations have not been replaced by this work.
- Spark account, no billing upgrade, Functions, SMS, Analytics, Gemini, service-account key or admin credential required.

Authentication and writes
- Native refresh credentials use the existing Android Keystore-backed SecureSessionPlugin. Web pilot storage is isolated by environment and browser context.
- Firebase validates ID tokens; Firestore rules check the invited authenticated UID.
- Each save atomically commits a full head and an immutable exact-retry receipt with a server timestamp. Current updateTime/revision preconditions reject concurrent overwrites.
- Maximum payload 700000 UTF-8 bytes. Oversize/corruption/permission failures leave local progress intact.
- A missing document is different from a missing database. Only a document-specific NOT_FOUND means an empty account.
- The guide reads the selected gameplay slot; account guide hints do not overwrite guest/other-account hints.

Local verification (Node 22+, JDK 21+)
1. npm ci
2. npm run test:provider
3. npm run test:rules
The official emulator runs on 127.0.0.1:8186 under demo-sri-save. No live credentials are used in these tests.

Deployment
- Create a Standard (default) Firestore database in production/locked mode. This pilot uses asia-east2, Hong Kong.
- Render firestore.rules by replacing the EMPTY invited-UID list with explicitly invited test accounts. The committed template grants nobody access.
- Publish the rendered rules and the payload index exemptions for saves and operations. Do not deploy a public test-mode ruleset.
- The pilot config is public project identification only: provider firebase, enabled true, pilot true, envId project ID, firebase {projectId, apiKey, databaseId}, clientVersion, syncIntervalMs 15000.
- The web API key is public configuration, not an administrator secret. Never bundle user passwords, refresh credentials or service-account keys.

Before public rollout
- Keep this closed pilot separate from a production player project.
- Implement and accept account registration/recovery/verification and complete account/data deletion (including receipt history), then update privacy policy, consent and store Data Safety declarations.
- Bound/clean immutable operation history before scaling. Every successful save currently retains another full snapshot; the Spark free quota is not unlimited player capacity.
- Add abuse controls/App Check where supported, operational monitoring and a documented retention/recovery procedure.
- Accept Android native cloud login, process death/background recovery, upgrades and two physical devices. Browser contexts do not prove physical-device or native-session behavior.
- Mainland China network reliability has not been accepted. This Firebase pilot targets the overseas plan under discussion.

Evidence location (local only)
output/playwright/firebase-save-20261202 at the parent playtest workspace contains live-provider-result.json, browser evidence, private synthetic fixtures and checkpoints. Never commit the private directory or browser profiles.
