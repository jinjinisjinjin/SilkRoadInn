# SilkRoadInn Android prototype

Version 0.1.26 (Android versionCode 27, internal candidate). This project bundles the production web
game for offline play using Capacitor 8.6.2. It uses the same rules and artwork
as `game/playable-v0.1`.

## Build

Requirements: Node.js 22 or newer, JDK 21, Android SDK 36 and its build tools.
The Gradle wrapper is included. On macOS, the build helper can locate Android
Studio's bundled JDK and the SDK under `~/Library/Android/sdk`. Other setups
should provide `JAVA_HOME` and `ANDROID_HOME`.

From the repository root:

```sh
cd game/playable-v0.1
npm ci
npm run check
cd ../../apps/mobile
npm ci
npm run build:android
```

The debug APK is written to `android/app/build/outputs/apk/standard/debug/app-standard-debug.apk`.
Use `npm run open:android` to open this project in Android Studio. The offline
build command, `npm run build:android:offline`, requires dependencies already
cached on the development machine.

## Google Play candidate

The standard upload bundle uses normal resources and local-save protection,
with optional public email accounts and Firebase save sync enabled by a generated
standard-flavor overlay. Source/browser previews remain cloud-disabled. There
is no ads SDK, analytics SDK or in-app billing. Building a candidate does not
upload or publish it.

```sh
npm run prepare:upload-key
npm run build:play:offline
```

The signed bundle is written to
`android/app/build/outputs/bundle/standardRelease/app-standard-release.aab`. The upload key and
its signing properties live in the ignored `android/private` directory with
owner-only access. Keep a secure backup of this directory before deleting or
moving this worktree. The key helper retains an existing complete key and
refuses to replace partial signing files. It never prints passwords. Default
debug builds continue using their existing debug signature.

Version0.1.26 targets API36. Candidate checks must verify the bundle signature,
expected upload certificate, production build mode, normal 100-point starting
stamina/cap, enabled standard public-account config, non-debuggable manifest and absence of
private signing files in the bundle. These checks do not establish Play review
approval or replace testing of Play-generated APKs.

The 2026-12-03 Console check confirmed an existing personal developer account;
its home still requests a trader declaration, Android device verification and
contact phone verification. Public privacy and account-deletion pages exist.
App-content declarations, audience, countries and applicable real closed testing
remain to be completed. See `docs/play-publication.md`. Regenerate current store
copy with `node tools/publishing/prepare-store-listing.mjs` from the repository
root; earlier 0.1.24 local-only store drafts are obsolete.

The upload key is separate from the existing debug installation signature.
Do not uninstall an existing player installation merely to try this candidate;
preserve its progress before any future signing-channel migration.

Run `npm run sync:android` after web changes to rebuild and copy the bundled
web assets. Assets, dependencies, build output, machine-specific SDK paths and
signing keys are excluded from version control. No development server is
required to run an installed build.

## Prototype status

The Huawei Android 10 baseline covered a short generation/merge/order loop,
background/resume, restart, offline launch and update preservation. The 0.1.4 follow-up covered material visibility, buried-item layout and a
normal resource opening loop. Version 0.1.5 adds the dense six-column reward
bag; responsive, long-list placement, full-board safety and phone update/save
checks passed. Version 0.1.6 synchronizes the exact reward-bag item total
with its open inventory, including growing and shrinking stacks. Version 0.1.7
replaces the daily check-in decoration with the approved wooden shelves and
a movable base for today's reward; all reward data remains dynamic. Version
0.1.8 replaces that extra base with a static warm halo while retaining the
shared wooden shelves and all reward rules. Version0.1.9 implements the
approved merchant-paper shop: fixed header, three-column dynamic catalog and
an independently scrolling product area with fully visible purchase buttons.
Version0.1.10 compacts all goods into four columns, reduces sprite and visible
price sizes while retaining44px purchase hit areas. Version0.1.11 refines the
shop currency icon into a small faceted ruby. Version0.1.12 adds staged shop
unlocking/catalogs, low-level foods, local-midnight refresh and energy-based
food prices; legacy access and purchase records are preserved. Version0.1.13
enlarges portrait-board guests, brings reward labels closer and improves
storage-cabinet contrast. Version0.1.14 unifies both top resource-bar ruby
icons with the faceted shop currency icon. Version0.1.15 adds automatic native
backup and recovery of the entire game snapshot, including reward receipts. These are
scoped checks, not full release acceptance.

## Automatic save protection

The WebView primary save remains synchronous. Each snapshot carries a revision
and a CRC32 damage check. Android mirrors committed snapshots, in order, to two
rotating SHA-256 verified files in the application's private `files/save-vault`
directory. A synced temporary file is renamed over the older generation; the
latest committed file is retained if a write fails. This needs no storage
permission and adds no normal-play dialog.

Startup checks the primary and both native generations before loading gameplay.
The first upgrade preserves a valid legacy primary when no native generation
exists. Once protected, an old unversioned file cannot rewind newer receipts.
Subsequent recovery chooses
the newest valid revision, never the largest currency balance. The entire
snapshot is restored together: resource spending, order/repair progress and
claim receipts are not independently merged. A damaged or missing primary is
repaired from a valid native generation. If backup recency cannot be checked, or existing copies are all unreadable,
startup retains them and shows a short save-specific retry message; it does not
replace them with a new game. QA saves have separate keys, and the native reset
method refuses the normal key.

Native writes are asynchronous after the primary commit. Background/page-exit
queues another checkpoint. An abrupt kill before a native write completes may
recover the previous committed generation. These are local backups, not cloud
sync, user-exported backups, or a guarantee of recovery after uninstalling or
clearing all application data. If both destinations fail during play, a brief
`进度暂未保存` toast indicates the real save failure.

Run `npm run test:save` here (JDK21) for production Java file-store checks, and
`npm run validate:save` in the web game for recovery/receipt/bridge tests. Real
Huawei fault-injection cases use a separate application ID and never modify the
formal game's save. Wider device coverage, manual export/import, production
app identity/icons and release signing remain follow-up work. Installing a debug
update requires the same signing key as the previous build.


### 0.1.18 — 每日礼包与熟客回礼

签到未领取日期显示纸包；点击今日礼包或底部按钮只领取一次，再播放约1.4秒开封动画。奖励与领取凭据在动画开始前保存，关闭、刷新或后台中断都不会补发或丢失奖励。系统减少动态效果时使用短淡出。已领取的旧档保留原记录与奖励内容。

本轮也整合熟客交单后留礼、点击拆礼、顾客离场，以及铜币下方的回礼标。正式包仍使用正常资源，10000体力仅属于分离的手动试玩包。

## 0.1.24 unified profiles

`game/playable-v0.1/data/release.json` is the shared version and public contact source.
The web build checks package versions and writes `build-info.json`; Gradle reads
the same version and versionCode. Settings exposes the version and an offline
privacy page, with a user-initiated mail link. The public hosted privacy URL
still depends on publishing this web release; a bundled page is not a deployed URL.

The standard profile keeps `com.silkroadinn.game` and normal 100 energy.
`npm run build:manual:offline` produces
`android/app/build/outputs/apk/manual/debug/app-manual-debug.apk`, retaining
`com.silkroadinn.manualplay` and its existing debug signature. Only a generated
manual asset overlay sets starting/max energy to10000; production source data
remains100. Manual release bundles are refused. Both profiles retain their own
existing saves; updates must use a matching signature and may not uninstall/clear data.

The normal upload bundle uses the separate upload signing key; it must not be
installed over an existing debug application by uninstalling the player app.

## Invited Firebase pilot

0.1.25 includes a separate debug-only cloud pilot (`com.silkroadinn.cloudpilot`).
Ordinary and manual builds retain disabled cloud sync. The pilot requires a
public Firebase config JSON through `SILKROAD_FIREBASE_PILOT_CONFIG`, then
`npm run build:cloud-pilot:offline`. The overlay refuses credential fields and
never changes the ordinary assets. Its bundled privacy notice describes the
closed test. No user password, refresh token or administrator key is bundled.
Account registration/recovery/deletion, production privacy declarations and
physical-device cloud acceptance remain requirements before public rollout.
