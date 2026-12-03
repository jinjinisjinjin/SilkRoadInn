/* Optional account-scoped cloud sync. This library never starts itself and does
 * not replace local saves. Account login and the deployed service are separate
 * integration steps; no credentials or test account are bundled here. */
(function (root) {
  "use strict";
  const SAVE_KEY = "silkroad_tavern_proto_v02";
  const MAX_BYTES = 2 * 1024 * 1024;

  function error(code) { return Object.assign(new Error(code), { code }); }
  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  async function digest(value) {
    const bytes = new root.TextEncoder().encode(canonical(value));
    const hash = await root.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function eraseAccountStorage({ storage, accountId, saveKey = SAVE_KEY }) {
    if (typeof accountId !== "string" || !accountId || accountId.length > 200 || saveKey !== SAVE_KEY
      || typeof storage?.removeItem !== "function" || typeof storage.key !== "function"
      || !Number.isInteger(storage.length)) throw error("ACCOUNT_STORAGE_REQUIRED");
    const prefix = `silkroad_cloud_conflict_v1:${encodeURIComponent(accountId)}:`;
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter(key => typeof key === "string" && key.startsWith(prefix));
    storage.removeItem(`silkroad_cloud_sync_v1:${encodeURIComponent(accountId)}:${saveKey}`);
    for (const key of keys) storage.removeItem(key);
  }

  function createClient({ accountId, profile, saveKey = SAVE_KEY, storage, local, transport,
    inspectSnapshot, clientVersion, debounceMs = 2500, retryMs = 5000, onStatus = () => {} }) {
    if (profile !== "formal" || saveKey !== SAVE_KEY) throw error("TEST_SAVE_BLOCKED");
    if (typeof accountId !== "string" || !accountId.trim() || accountId.length > 200) throw error("ACCOUNT_REQUIRED");
    if (!local?.read || !local.compareAndSwap || !transport?.read || !transport.write
      || typeof inspectSnapshot !== "function" || !storage?.getItem || !storage.setItem
      || typeof clientVersion !== "string" || !clientVersion) throw error("CONFIG_REQUIRED");
    const metadataKey = `silkroad_cloud_sync_v1:${encodeURIComponent(accountId)}:${saveKey}`;
    let record;
    let phase = "idle", lastError = null, lastSyncedAt = null;
    let conflict = null, running = null, timer = null, retryDelay = retryMs, disposed = false, started = false;
    let localGeneration = 0;
    const controller = new root.AbortController();

    function payload(value) {
      try {
        const raw = typeof value === "string" ? value : JSON.stringify(value);
        if (new root.TextEncoder().encode(raw).length > MAX_BYTES) throw error("INVALID_SNAPSHOT");
        const parsed = inspectSnapshot(raw);
        if (!parsed?.data) throw error("INVALID_SNAPSHOT");
        return clone(parsed.data);
      } catch { throw error("INVALID_SNAPSHOT"); }
    }
    function cloudDocument(value) {
      if (value === null) return null;
      if (value?.schemaVersion !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 1
        || typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt))) throw error("INVALID_CLOUD_SAVE");
      return { ...value, payload: payload(value.payload) };
    }
    function persist(next) {
      try { storage.setItem(metadataKey, JSON.stringify(next)); }
      catch { throw error("CLOUD_QUEUE_UNWRITABLE"); }
      record = next;
    }
    function active() { if (disposed) throw error("DISPOSED"); }
    function status() { return { phase, lastError, lastSyncedAt, cloudRevision: record.revision }; }
    function report(next, code = null) {
      phase = next; lastError = code;
      try { onStatus(status()); } catch { /* Presentation cannot break persistence. */ }
      return status();
    }
    function ack(document, hash) {
      persist({ ...record, revision: document.revision, baseDigest: hash, inFlight: null });
      lastSyncedAt = document.updatedAt;
    }
    async function readLocal() {
      let value;
      try { value = await local.read(); } catch { throw error("LOCAL_SAVE_UNREADABLE"); }
      active();
      return value == null ? null : payload(value);
    }
    function blocked(remote, localPayload) {
      conflict = { cloudRevision: remote.revision, cloudUpdatedAt: remote.updatedAt,
        local: clone(localPayload), cloud: clone(remote.payload) };
      return report("conflict");
    }
    async function sendInFlight() {
      const operation = record.inFlight;
      let response;
      try { response = await transport.write(clone(operation), { signal: controller.signal }); }
      catch (cause) {
        if (cause.code !== "CLOUD_CONFLICT") throw cause;
        // The original local state is still in the game's local store. Fetch
        // and reconcile the current remote; never retry against a newer base.
        active(); persist({ ...record, inFlight: null });
        return false;
      }
      active();
      const saved = cloudDocument(response);
      const expected = await digest(operation.payload);
      if (!saved || saved.revision <= operation.baseRevision || await digest(saved.payload) !== expected) {
        throw error("INVALID_CLOUD_ACK");
      }
      active(); ack(saved, expected);
      return true;
    }
    async function performSync() {
      active(); conflict = null; report("syncing");
      try {
        if (record.inFlight) await sendInFlight();
        for (let batch = 0; batch < 3; batch++) {
          active();
          const remote = cloudDocument(await transport.read({ signal: controller.signal }));
          active();
          const generation = localGeneration;
          const current = await readLocal();
          const currentDigest = current === null ? null : await digest(current);
          active();
          if (!remote) {
            if (record.revision > 0) throw error("CLOUD_SAVE_MISSING");
            if (current === null) return report("empty");
          } else {
            if (remote.revision < record.revision) throw error("CLOUD_REVISION_ROLLED_BACK");
            const remoteDigest = await digest(remote.payload);
            active();
            if (currentDigest === remoteDigest) {
              ack(remote, remoteDigest); retryDelay = retryMs;
              return report(generation === localGeneration ? "synced" : "pending");
            }
            if (current === null || (record.baseDigest !== null && currentDigest === record.baseDigest)) {
              let applied;
              try { applied = await local.compareAndSwap({ expected: clone(current), payload: clone(remote.payload) }); }
              catch { throw error("LOCAL_SAVE_UNWRITABLE"); }
              active();
              if (!applied) return report("pending");
              ack(remote, remoteDigest); retryDelay = retryMs;
              return report(generation === localGeneration ? "synced" : "pending");
            }
            if (record.baseDigest === null) return blocked(remote, current);
            if (remote.revision === record.revision && remoteDigest !== record.baseDigest) throw error("INVALID_CLOUD_REVISION");
            if (remoteDigest !== record.baseDigest) return blocked(remote, current);
            // A server-side metadata-only revision is harmless; the actual
            // baseline payload is identical, so the local branch can advance.
            if (remote.revision !== record.revision) ack(remote, remoteDigest);
          }
          const operation = { schemaVersion: 1, baseRevision: remote?.revision ?? 0,
            operationId: root.crypto.randomUUID(), clientVersion, payload: current };
          // Preserve the exact request before sending. A lost HTTP response
          // can then be retried with the same idempotency key after restarting.
          persist({ ...record, inFlight: operation });
          await sendInFlight();
        }
        return report("pending");
      } catch (cause) {
        if (disposed) return report("closed");
        const code = cause?.code ?? "NETWORK_UNAVAILABLE";
        if (code === "AUTH_REQUIRED") return report("auth-required", code);
        if (code === "NETWORK_UNAVAILABLE" || code === "REQUEST_TIMEOUT") return report("offline", code);
        return report("error", code);
      }
    }
    function sync() {
      if (disposed) return Promise.resolve(status());
      if (running) return running;
      running = performSync().finally(() => { running = null; });
      return running;
    }
    function resolveConflict({ choice, expectedCloudRevision } = {}) {
      if (disposed) return Promise.resolve(status());
      if (running) return Promise.reject(error("SYNC_IN_PROGRESS"));
      if (phase !== "conflict" || !conflict || !["local", "cloud"].includes(choice)
        || expectedCloudRevision !== conflict.cloudRevision) return Promise.reject(error("STALE_CONFLICT"));
      const selected = clone(conflict);
      running = (async () => {
        report("syncing");
        try {
          const remote = cloudDocument(await transport.read({ signal: controller.signal }));
          active();
          const generation = localGeneration;
          const current = await readLocal();
          const currentDigest = current === null ? null : await digest(current);
          const selectedDigest = selected.local === null ? null : await digest(selected.local);
          if (!remote || remote.revision !== selected.cloudRevision
            || await digest(remote.payload) !== await digest(selected.cloud) || currentDigest !== selectedDigest) {
            conflict = null;
            // The choice on screen is stale. Refresh both branches and require
            // another explicit selection; never silently choose the new one.
            return await performSync();
          }
          active();
          const backupKey = `silkroad_cloud_conflict_v1:${encodeURIComponent(accountId)}:${root.crypto.randomUUID()}`;
          const backup = JSON.stringify({ version: 1, accountId, choice,
            cloudRevision: remote.revision, cloudUpdatedAt: remote.updatedAt,
            local: current, cloud: remote.payload });
          try { storage.setItem(backupKey, backup); }
          catch { throw error("CONFLICT_BACKUP_UNWRITABLE"); }
          // No copy is discarded to make room: if the backup cannot be saved,
          // the player retains both live branches and cannot overwrite either.
          if (choice === "cloud") {
            let applied;
            try { applied = await local.compareAndSwap({ expected: clone(current), payload: clone(remote.payload) }); }
            catch { throw error("LOCAL_SAVE_UNWRITABLE"); }
            active();
            if (!applied) return await performSync();
            ack(remote, await digest(remote.payload));
            conflict = null; retryDelay = retryMs;
            return report(generation === localGeneration ? "synced" : "pending");
          }
          if (current === null) throw error("INVALID_SNAPSHOT");
          const operation = { schemaVersion: 1, baseRevision: remote.revision,
            operationId: root.crypto.randomUUID(), clientVersion, payload: current };
          persist({ ...record, revision: remote.revision, baseDigest: await digest(remote.payload), inFlight: operation });
          conflict = null;
          await sendInFlight();
          return await performSync();
        } catch (cause) {
          if (disposed) return report("closed");
          const code = cause?.code ?? "NETWORK_UNAVAILABLE";
          if (code === "AUTH_REQUIRED") return report("auth-required", code);
          if (code === "NETWORK_UNAVAILABLE" || code === "REQUEST_TIMEOUT") return report("offline", code);
          return report("error", code);
        }
      })().finally(() => {
        running = null;
        if (phase === "offline" || phase === "pending") schedule(retryMs);
      });
      return running;
    }
    function schedule(delay) {
      if (disposed || !started || phase === "conflict" || phase === "auth-required" || phase === "error") return;
      root.clearTimeout(timer);
      timer = root.setTimeout(async () => {
        timer = null;
        const result = await sync();
        if (result.phase === "offline" || result.phase === "pending") {
          schedule(retryDelay); retryDelay = Math.min(60000, Math.max(retryMs, retryDelay * 2));
        }
      }, delay);
    }
    const onOnline = () => schedule(0);
    try {
      const raw = storage.getItem(metadataKey);
      record = raw === null ? { version: 1, accountId, saveKey, revision: 0, baseDigest: null, inFlight: null } : JSON.parse(raw);
      if (record?.version !== 1 || record.accountId !== accountId || record.saveKey !== saveKey
        || !Number.isSafeInteger(record.revision) || record.revision < 0
        || ((record.revision === 0) !== (record.baseDigest === null))
        || (record.baseDigest !== null && !/^[a-f0-9]{64}$/.test(record.baseDigest))) throw error("INVALID_SYNC_METADATA");
      if (record.inFlight) {
        const operation = record.inFlight;
        if (operation.schemaVersion !== 1 || operation.baseRevision !== record.revision
          || !Number.isSafeInteger(operation.baseRevision) || operation.baseRevision < 0
          || typeof operation.operationId !== "string" || !operation.operationId
          || typeof operation.clientVersion !== "string") throw error("INVALID_SYNC_METADATA");
        operation.payload = payload(operation.payload);
      }
    } catch { throw error("SYNC_METADATA_UNREADABLE"); }

    return Object.freeze({ sync, resolveConflict, status, getConflict: () => clone(conflict),
      async forgetLocalData() {
        if (!disposed) throw error("SYNC_IN_PROGRESS");
        if (running) await running;
        eraseAccountStorage({ storage, accountId, saveKey });
      },
      start() { if (!started && !disposed) { started = true; root.addEventListener?.("online", onOnline); schedule(0); } },
      notifyLocalSaved() {
        localGeneration += 1;
        if (["idle", "empty", "synced"].includes(phase)) report("pending");
        // Continuous merging must not postpone cloud backup indefinitely.
        if (timer === null) schedule(debounceMs);
      },
      dispose() { disposed = true; started = false; controller.abort(); root.clearTimeout(timer);
        root.removeEventListener?.("online", onOnline); report("closed"); },
    });
  }

  function createHttpTransport({ endpoint, getAccessToken, fetchImpl = root.fetch?.bind(root),
    allowInsecureLocalhost = false, timeoutMs = 10000 }) {
    const url = new URL(endpoint);
    if (url.username || url.password || url.search || url.hash
      || (url.protocol !== "https:" && !(allowInsecureLocalhost && url.protocol === "http:"
        && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))) throw error("HTTPS_REQUIRED");
    if (typeof getAccessToken !== "function" || !fetchImpl) throw error("CONFIG_REQUIRED");
    async function request(method, body, signal) {
      const token = await getAccessToken();
      if (!token || typeof token !== "string") throw error("AUTH_REQUIRED");
      const controller = new root.AbortController();
      const abort = () => controller.abort();
      let timedOut = false;
      if (signal?.aborted) abort();
      signal?.addEventListener("abort", abort, { once: true });
      const timer = root.setTimeout(() => { timedOut = true; abort(); }, timeoutMs);
      try {
        const response = await fetchImpl(url.href, { method, signal: controller.signal, cache: "no-store",
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json",
            ...(body ? { "Content-Type": "application/json" } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}) });
        if (response.status === 401 || response.status === 403) throw error("AUTH_REQUIRED");
        if (response.status === 409) throw error("CLOUD_CONFLICT");
        if (response.status === 404 && method === "GET") return null;
        if (!response.ok) throw error(response.status >= 500 ? "NETWORK_UNAVAILABLE" : "CLOUD_REQUEST_REJECTED");
        try { return await response.json(); } catch { throw error("INVALID_CLOUD_SAVE"); }
      } catch (cause) {
        if (cause.code) throw cause;
        throw error(timedOut ? "REQUEST_TIMEOUT" : "NETWORK_UNAVAILABLE");
      } finally { root.clearTimeout(timer); signal?.removeEventListener("abort", abort); }
    }
    return Object.freeze({ read: ({ signal } = {}) => request("GET", null, signal),
      write: (operation, { signal } = {}) => request("PUT", operation, signal) });
  }
  const api = Object.freeze({ createClient, createHttpTransport, eraseAccountStorage });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root.document) root.SilkRoadCloudSave = api;
})(typeof window === "undefined" ? globalThis : window);
