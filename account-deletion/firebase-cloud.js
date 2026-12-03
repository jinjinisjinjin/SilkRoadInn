/* Firebase pilot provider. Public project configuration is not an administrator
 * credential. User ID tokens are checked by Firebase and Firestore rules;
 * passwords and access tokens are never persisted in the game snapshot. */
(function (root) {
  "use strict";
  const fail = code => Object.assign(new Error(code), { code });
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const MAX_SNAPSHOT_BYTES = 700000; // Leave room below Firestore's 1 MiB document limit.
  function configValues(config) {
    if (!config || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(config.projectId ?? "")
      || !/^[A-Za-z0-9_-]{30,128}$/.test(config.apiKey ?? "")) throw fail("FIREBASE_CONFIG_REQUIRED");
    const databaseId = config.databaseId ?? "(default)";
    if (databaseId !== "(default)" && !/^[a-z][a-z0-9-]{2,61}[a-z0-9]$/.test(databaseId)) throw fail("FIREBASE_CONFIG_REQUIRED");
    return { projectId: config.projectId, apiKey: config.apiKey, databaseId };
  }
  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  async function digest(value) {
    const buffer = await root.crypto.subtle.digest("SHA-256", new root.TextEncoder().encode(canonical(value)));
    return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  function encode(value, inArray = false) {
    if (value === null) return { nullValue: null };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "string") return { stringValue: value };
    if (typeof value === "number" && Number.isFinite(value)) {
      return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    }
    if (Array.isArray(value)) {
      if (inArray) throw fail("INVALID_SNAPSHOT");
      return { arrayValue: { values: value.map(entry => encode(entry, true)) } };
    }
    if (value && typeof value === "object") {
      return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, encode(entry)])) } };
    }
    throw fail("INVALID_SNAPSHOT");
  }
  function decode(value) {
    if (!value || typeof value !== "object") throw fail("INVALID_CLOUD_SAVE");
    if (Object.hasOwn(value, "nullValue")) return null;
    if (typeof value.stringValue === "string") return value.stringValue;
    if (typeof value.booleanValue === "boolean") return value.booleanValue;
    if (Object.hasOwn(value, "integerValue")) {
      if (!/^-?\d+$/.test(String(value.integerValue))) throw fail("INVALID_CLOUD_SAVE");
      const number = Number(value.integerValue);
      if (!Number.isSafeInteger(number)) throw fail("INVALID_CLOUD_SAVE");
      return number;
    }
    if (typeof value.doubleValue === "number" && Number.isFinite(value.doubleValue)) return value.doubleValue;
    if (typeof value.timestampValue === "string" && Number.isFinite(Date.parse(value.timestampValue))) return value.timestampValue;
    if (value.arrayValue && typeof value.arrayValue === "object") {
      const entries = value.arrayValue.values ?? [];
      if (!Array.isArray(entries)) throw fail("INVALID_CLOUD_SAVE");
      return entries.map(decode);
    }
    if (value.mapValue && typeof value.mapValue === "object") {
      const entries = value.mapValue.fields ?? {};
      if (!entries || Array.isArray(entries) || typeof entries !== "object") throw fail("INVALID_CLOUD_SAVE");
      return Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key, decode(entry)]));
    }
    throw fail("INVALID_CLOUD_SAVE");
  }
  async function fetchJson(fetchImpl, url, options = {}, { timeoutMs = 10000, signal } = {}) {
    const controller = new root.AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    let timedOut = false;
    const timer = root.setTimeout(() => { timedOut = true; abort(); }, timeoutMs);
    try {
      const response = await fetchImpl(url, { ...options, signal: controller.signal, cache: "no-store", redirect: "error" });
      let body;
      try { body = await response.json(); } catch { throw fail("INVALID_PROVIDER_RESPONSE"); }
      return { response, body };
    } catch (cause) {
      // DOMException AbortError has a numeric `code`; it must still become a
      // retryable timeout/offline result rather than a permanent sync error.
      if (cause.code === "INVALID_PROVIDER_RESPONSE") throw cause;
      throw fail(timedOut ? "REQUEST_TIMEOUT" : "NETWORK_UNAVAILABLE");
    } finally {
      root.clearTimeout(timer); signal?.removeEventListener("abort", abort);
    }
  }
  function createAuth({ config, sessionStore, fetchImpl = root.fetch?.bind(root), now = Date.now, timeoutMs = 10000 }) {
    const settings = configValues(config);
    if (!sessionStore?.get || !sessionStore.put || !sessionStore.remove || !fetchImpl) throw fail("AUTH_CONFIG_REQUIRED");
    let saved = null, access = null, expiresAt = 0, loaded = false, epoch = 0, tail = Promise.resolve();
    function serial(callback) {
      const result = tail.then(callback); tail = result.catch(() => {}); return result;
    }
    async function restore() {
      if (loaded) return saved?.accountId ?? null;
      try {
        const raw = await sessionStore.get(), value = raw === null ? null : JSON.parse(raw);
        if (value && (value.version !== 1 || value.provider !== "firebase" || value.projectId !== settings.projectId
          || typeof value.accountId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value.accountId)
          || typeof value.refreshToken !== "string" || !value.refreshToken || value.refreshToken.length > 8192)) throw Error("invalid");
        saved = value; loaded = true; return saved?.accountId ?? null;
      } catch { throw fail("SESSION_UNREADABLE"); }
    }
    async function identityRequest(action, body) {
      const { response, body: value } = await fetchJson(fetchImpl,
        `https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${settings.apiKey}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, { timeoutMs });
      if (!response.ok || value.error) {
        if (response.status === 429 || String(value.error?.message).startsWith("TOO_MANY_ATTEMPTS")) throw fail("LOGIN_RATE_LIMITED");
        if (response.status >= 500) throw fail("NETWORK_UNAVAILABLE");
        const reason = String(value.error?.message ?? "").split(" : ")[0];
        if (action === "signUp" && reason === "EMAIL_EXISTS") throw fail("EMAIL_IN_USE");
        if (action === "signUp" && reason.startsWith("WEAK_PASSWORD")) throw fail("WEAK_PASSWORD");
        if (reason === "CREDENTIAL_TOO_OLD_LOGIN_AGAIN") throw fail("RECENT_LOGIN_REQUIRED");
        if (reason === "USER_NOT_FOUND" && action === "delete") throw fail("ACCOUNT_REMOVED");
        throw fail("AUTH_REQUIRED");
      }
      return value;
    }
    async function accept(value, expectedEpoch, expectedAccountId) {
      if (epoch !== expectedEpoch) throw fail("AUTH_CANCELLED");
      const seconds = Number(value.expiresIn);
      if (typeof value.localId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value.localId)
        || typeof value.idToken !== "string" || !value.idToken || value.idToken.length > 8192
        || typeof value.refreshToken !== "string" || !value.refreshToken || value.refreshToken.length > 8192
        || !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 86400) throw fail("AUTH_RESPONSE_INVALID");
      if (expectedAccountId && value.localId !== expectedAccountId) throw fail("AUTH_IDENTITY_CHANGED");
      const next = { version: 1, provider: "firebase", projectId: settings.projectId,
        accountId: value.localId, refreshToken: value.refreshToken,
        email: typeof value.email === "string" ? value.email : saved?.accountId === value.localId ? saved.email ?? "" : "" };
      try { await sessionStore.put(JSON.stringify(next)); } catch { throw fail("SESSION_UNWRITABLE"); }
      if (epoch !== expectedEpoch) throw fail("AUTH_CANCELLED");
      saved = next; loaded = true; access = value.idToken; expiresAt = now() + seconds * 1000;
      return next.accountId;
    }
    async function tokenFor(expectedAccountId) {
          await restore();
          if (!saved || saved.accountId !== expectedAccountId) throw fail("AUTH_REQUIRED");
          if (access && expiresAt > now() + 60000) return access;
          const expectedEpoch = epoch;
          const { response, body } = await fetchJson(fetchImpl,
            `https://securetoken.googleapis.com/v1/token?key=${settings.apiKey}`,
            { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: saved.refreshToken }).toString() }, { timeoutMs });
          if (!response.ok || body.error) {
            if (body.error?.message === "USER_NOT_FOUND") throw fail("ACCOUNT_REMOVED");
            throw fail(response.status >= 500 ? "NETWORK_UNAVAILABLE" : "AUTH_REQUIRED");
          }
          if (body.token_type !== "Bearer") throw fail("AUTH_RESPONSE_INVALID");
          await accept({ localId: body.user_id, idToken: body.id_token, refreshToken: body.refresh_token,
            expiresIn: body.expires_in }, expectedEpoch, expectedAccountId);
          return access;
    }
    function signInAction(action, { username, password } = {}) {
      if (typeof username !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username.trim())
        || typeof password !== "string" || !password || password.length > 1000) return Promise.reject(fail("LOGIN_INPUT_REQUIRED"));
      if (action === "signUp" && password.length < 8) return Promise.reject(fail("WEAK_PASSWORD"));
      const expectedEpoch = ++epoch;
      return serial(async () => accept({ ...await identityRequest(action, {
        email: username.trim(), password, returnSecureToken: true,
      }), email: username.trim() }, expectedEpoch));
    }
    return Object.freeze({
      restore: () => serial(restore),
      signIn: input => signInAction("signInWithPassword", input),
      signUp: input => signInAction("signUp", input),
      getAccessToken: expectedAccountId => serial(() => tokenFor(expectedAccountId)),
      profile: () => saved ? { accountId: saved.accountId, email: saved.email ?? "" } : null,
      async sendPasswordReset(email) {
        if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw fail("LOGIN_INPUT_REQUIRED");
        const { response, body } = await fetchJson(fetchImpl,
          `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${settings.apiKey}`,
          { method: "POST", headers: { "Content-Type": "application/json", "X-Firebase-Locale": "zh-CN" },
            body: JSON.stringify({ requestType: "PASSWORD_RESET", email: email.trim() }) }, { timeoutMs });
        if (response.ok || body.error?.message === "EMAIL_NOT_FOUND") return;
        if (response.status === 429 || String(body.error?.message).startsWith("TOO_MANY_ATTEMPTS")) throw fail("LOGIN_RATE_LIMITED");
        throw fail(response.status >= 500 ? "NETWORK_UNAVAILABLE" : "PASSWORD_RESET_FAILED");
      },
      reauthenticate({ username, password, expectedAccountId }) {
        const expectedEpoch = epoch;
        return serial(async () => {
          await restore();
          if ((saved && saved.accountId !== expectedAccountId) || typeof password !== "string" || !password) throw fail("AUTH_REQUIRED");
          const email = saved?.email || username;
          if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail("AUTH_REQUIRED");
          return accept({ ...await identityRequest("signInWithPassword", { email, password, returnSecureToken: true }), email }, expectedEpoch, expectedAccountId);
        });
      },
      deleteAccount(expectedAccountId, { clearSession = true } = {}) {
        const expectedEpoch = epoch;
        return serial(async () => {
          await restore();
          if (!saved || saved.accountId !== expectedAccountId) throw fail("AUTH_REQUIRED");
          try { await identityRequest("delete", { idToken: await tokenFor(expectedAccountId) }); }
          catch (cause) { if (cause.code !== "ACCOUNT_REMOVED") throw cause; }
          if (epoch !== expectedEpoch || saved.accountId !== expectedAccountId) throw fail("AUTH_CANCELLED");
          if (clearSession) {
            try { await sessionStore.remove(); } catch { throw fail("SESSION_UNWRITABLE"); }
            saved = null; access = null; expiresAt = 0; epoch += 1;
          }
        });
      },
      verifyIdentity(expectedAccountId) {
        return serial(async () => {
          if (!saved || saved.accountId !== expectedAccountId || !access) throw fail("AUTH_REQUIRED");
          const result = await identityRequest("lookup", { idToken: access });
          if (result.users?.length !== 1 || result.users[0].localId !== expectedAccountId) throw fail("AUTH_IDENTITY_CHANGED");
          return expectedAccountId;
        });
      },
      signOut(expectedAccountId = null) {
        ++epoch; access = null; expiresAt = 0;
        return serial(async () => {
          if (expectedAccountId) await restore();
          if (expectedAccountId && saved && saved.accountId !== expectedAccountId) throw fail("AUTH_CANCELLED");
          try { await sessionStore.remove(); } catch { throw fail("SESSION_UNWRITABLE"); }
          saved = null; loaded = true;
        });
      },
      accountId: () => saved?.accountId ?? null,
    });
  }
  function createTransport({ config, accountId, getAccessToken, inspectSnapshot, publicAccounts = false,
    fetchImpl = root.fetch?.bind(root), timeoutMs = 10000 }) {
    const settings = configValues(config);
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(accountId) || typeof getAccessToken !== "function"
      || typeof inspectSnapshot !== "function" || !fetchImpl) throw fail("FIREBASE_CONFIG_REQUIRED");
    const database = `projects/${settings.projectId}/databases/${settings.databaseId}`;
    const documents = `${database}/documents`, base = `https://firestore.googleapis.com/v1/`;
    const playerRoot = `${documents}/${publicAccounts ? "accounts" : "players"}/${accountId}`;
    const headName = `${playerRoot}/saves/main`;
    const deletionName = `${documents}/accountDeletions/${accountId}`;
    // Public accounts have a bounded receipt window. Older requests cannot
    // overwrite a newer head, even after their retry receipt has rotated out.
    const receiptName = (id, revision) => publicAccounts
      ? `${playerRoot}/receipts/${revision % 16}` : `${playerRoot}/operations/${id}`;
    function snapshot(value) {
      const raw = JSON.stringify(value);
      if (!raw || new root.TextEncoder().encode(raw).length > MAX_SNAPSHOT_BYTES) throw fail("CLOUD_SNAPSHOT_TOO_LARGE");
      const checked = inspectSnapshot(raw);
      if (!checked?.data) throw fail("INVALID_SNAPSHOT");
      return clone(checked.data);
    }
    async function request(name, method = "GET", body, signal, allowMissing = false) {
      const token = await getAccessToken();
      if (typeof token !== "string" || !token) throw fail("AUTH_REQUIRED");
      const result = await fetchJson(fetchImpl, base + name,
        { method, headers: { Authorization: `Bearer ${token}`, Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }, { timeoutMs, signal });
      const { response, body: value } = result;
      if (response.ok && !value.error) return value;
      const status = value.error?.status;
      if (allowMissing && response.status === 404 && status === "NOT_FOUND"
        && typeof value.error.message === "string" && value.error.message.includes(name)
        && /not found/i.test(value.error.message)) return null;
      if (response.status === 401 || status === "UNAUTHENTICATED") throw fail("AUTH_REQUIRED");
      if (response.status === 403) throw fail("CLOUD_ACCESS_DENIED");
      if (response.status === 429 || status === "RESOURCE_EXHAUSTED") throw fail("CLOUD_QUOTA_EXCEEDED");
      if (["ABORTED", "FAILED_PRECONDITION", "ALREADY_EXISTS"].includes(status)) throw fail("CLOUD_CONFLICT");
      if (response.status >= 500) throw fail("NETWORK_UNAVAILABLE");
      throw fail("CLOUD_REQUEST_REJECTED");
    }
    async function checkedDocument(document, expectedName) {
      if (document === null) return null;
      if (document.name !== expectedName || !document.fields || !document.updateTime
        || !Number.isFinite(Date.parse(document.updateTime))) throw fail("INVALID_CLOUD_SAVE");
      const value = decode({ mapValue: { fields: document.fields } });
      if (value.schemaVersion !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 1
        || !Number.isFinite(Date.parse(value.updatedAt)) || typeof value.clientVersion !== "string"
        || !/^[A-Za-z0-9_-]{16,128}$/.test(value.operationId ?? "")
        || !/^[a-f0-9]{64}$/.test(value.fingerprint ?? "")) throw fail("INVALID_CLOUD_SAVE");
      value.payload = snapshot(value.payload);
      if (value.payloadDigest !== await digest(value.payload)) throw fail("INVALID_CLOUD_SAVE");
      return { value, updateTime: document.updateTime };
    }
    async function getDocument(name, signal) { return checkedDocument(await request(name, "GET", null, signal, true), name); }
    function response(value) {
      return { schemaVersion: 1, revision: value.revision, updatedAt: value.updatedAt,
        clientVersion: value.clientVersion, payload: clone(value.payload) };
    }
    function priorResponse(prior, fingerprint, operationId) {
      if (!prior) return null;
      if (publicAccounts && prior.value.operationId !== operationId) return null;
      if (prior.value.fingerprint !== fingerprint) throw fail("OPERATION_ID_REUSED");
      return response(prior.value);
    }
    async function deletionState(signal) {
      if (!publicAccounts) return null;
      const document = await request(deletionName, "GET", null, signal, true);
      if (document === null) return null;
      const value = decode({ mapValue: { fields: document.fields ?? {} } });
      if (document.name !== deletionName || value.version !== 1 || !Number.isFinite(Date.parse(value.requestedAt))) throw fail("INVALID_CLOUD_SAVE");
      return { requestedAt: value.requestedAt };
    }
    async function requireActive(signal) {
      if (await deletionState(signal)) throw fail("ACCOUNT_DELETION_PENDING");
    }
    return Object.freeze({
      deletionState,
      async beginDeletion() {
        if (!publicAccounts) throw fail("ACCOUNT_MANAGEMENT_UNAVAILABLE");
        if (await deletionState()) return;
        try {
          await request(`${documents}:commit`, "POST", { writes: [{
            update: { name: deletionName, fields: encode({ version: 1 }).mapValue.fields },
            updateTransforms: [{ fieldPath: "requestedAt", setToServerValue: "REQUEST_TIME" }],
            currentDocument: { exists: false },
          }] });
        } catch (cause) {
          if (cause.code !== "CLOUD_CONFLICT" || !await deletionState()) throw cause;
        }
      },
      async eraseCloudData() {
        if (!publicAccounts || !await deletionState()) throw fail("DELETION_NOT_STARTED");
        // No collection scan or unbounded client deletion. These are every
        // possible game-data document in the public account schema.
        const names = [headName, ...Array.from({ length: 16 }, (_, slot) => `${playerRoot}/receipts/${slot}`)];
        const result = await request(`${documents}:commit`, "POST", { writes: names.map(name => ({ delete: name })) });
        if (result.writeResults?.length !== names.length) throw fail("INVALID_CLOUD_ACK");
      },
      async read({ signal } = {}) {
        await requireActive(signal);
        const result = await getDocument(headName, signal); return result ? response(result.value) : null;
      },
      async write(body, { signal } = {}) {
        await requireActive(signal);
        if (!body || body.schemaVersion !== 1 || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0
          || body.baseRevision >= Number.MAX_SAFE_INTEGER || !/^[A-Za-z0-9_-]{16,128}$/.test(body.operationId ?? "")
          || typeof body.clientVersion !== "string" || !body.clientVersion || body.clientVersion.length > 100
          || Object.keys(body).some(key => !["schemaVersion", "baseRevision", "operationId", "clientVersion", "payload"].includes(key))) throw fail("INVALID_OPERATION");
        const operation = { schemaVersion: 1, baseRevision: body.baseRevision, operationId: body.operationId,
          clientVersion: body.clientVersion, payload: snapshot(body.payload) };
        const fingerprint = await digest(operation), name = receiptName(operation.operationId, operation.baseRevision + 1);
        const prior = await getDocument(name, signal), repeated = priorResponse(prior, fingerprint, operation.operationId);
        if (repeated) return repeated;
        const current = await getDocument(headName, signal);
        if ((current?.value.revision ?? 0) !== operation.baseRevision) throw fail("CLOUD_CONFLICT");
        const value = { schemaVersion: 1, revision: operation.baseRevision + 1, operationId: operation.operationId,
          clientVersion: operation.clientVersion, payload: operation.payload,
          payloadDigest: await digest(operation.payload), fingerprint };
        const fields = encode(value).mapValue.fields;
        const stamp = [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }];
        let result;
        try {
          result = await request(`${documents}:commit`, "POST", { writes: [
            { update: { name: headName, fields }, currentDocument: current ? { updateTime: current.updateTime } : { exists: false }, updateTransforms: stamp },
            { update: { name, fields }, currentDocument: publicAccounts && prior ? { updateTime: prior.updateTime } : { exists: false }, updateTransforms: stamp },
          ] }, signal);
        } catch (cause) {
          if (!["CLOUD_CONFLICT", "CLOUD_ACCESS_DENIED"].includes(cause.code)) throw cause;
          await requireActive(signal);
          const retained = priorResponse(await getDocument(name, signal), fingerprint, operation.operationId);
          if (retained) return retained;
          const latest = await getDocument(headName, signal);
          if ((latest?.value.revision ?? 0) !== operation.baseRevision) throw fail("CLOUD_CONFLICT");
          throw cause;
        }
        const updatedAt = result.writeResults?.[0]?.transformResults?.[0]?.timestampValue;
        const receiptTime = result.writeResults?.[1]?.transformResults?.[0]?.timestampValue;
        if (result.writeResults?.length !== 2 || !Number.isFinite(Date.parse(updatedAt)) || updatedAt !== receiptTime) throw fail("INVALID_CLOUD_ACK");
        return response({ ...value, updatedAt });
      },
    });
  }
  const api = Object.freeze({ createAuth, createTransport, encode, decode, digest, MAX_SNAPSHOT_BYTES });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root.document) root.SilkRoadFirebase = api;
})(typeof window === "undefined" ? globalThis : window);
