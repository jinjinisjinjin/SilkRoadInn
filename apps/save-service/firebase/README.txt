SilkRoadInn optional Firebase accounts (0.1.26)

See docs/cloud-save-integration.md for integration and release checks.

Spark project; no administrator key, Functions or billing upgrade required. Standard Android debug/release overlays enable optional accounts. Preview/manual and invited pilot profiles remain separate. Public owner-only data lives under accounts/{uid}; legacy invited players/{uid} is preserved and pilot UIDs cannot use the public scope.

Public writes atomically update the head and one of 16 bounded receipts. Aged-out operations conflict rather than overwrite newer progress. Auth supports signup, login, reset, password reauthentication, deletion and protected refresh credentials.

Deletion freezes writes with an immutable minimal UID/time marker, removes head and all 16 receipts, deletes identity, then erases the account-local slot, native generations and sync/conflict metadata. A non-secret journal allows retry. Guest and other accounts survive. Other devices' offline caches cannot be remotely guaranteed erased. No unlimited history, anti-cheat, payment validation or admin-delete trigger is implied.

Tests (Node 22+, JDK 21+):
  npm ci
  npm run test:provider
  npm run test:rules
Official emulators use demo-sri-save, Firestore :8186, Auth :9098, localhost only. Reset tests use OOB codes, not real emails.

Render deployment rules:
  node render-rules.mjs OUTPUT INVITED_UIDS_JSON --public
The checked-in template denies public access. Keep the explicit legacy pilot UID list; deploy owner-scoped rules and payload index exemptions, never global test-mode rules.

Publish matching privacy/deletion pages; accept live isolated accounts, standard APK upgrade preservation and two-device behavior before public release. Emulator results alone do not prove live/native acceptance.

apps/mobile/public/firebase.json contains public project identification only. Never commit passwords, refresh tokens, browser profiles or deployment credentials. Evidence is kept outside source in the parent playtest output directory.
