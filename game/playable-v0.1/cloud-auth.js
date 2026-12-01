/* Pilot account login. No owner/cloud administrator key belongs in this file.
 * Access tokens stay in memory; only refresh credentials use sessionStore. */
(function (root) {
  "use strict";
  const fail = code => Object.assign(new Error(code), { code });
  function createAuth({ envId, sessionStore, fetchImpl = root.fetch?.bind(root), now = Date.now, timeoutMs = 10000 }) {
    if (typeof envId !== "string" || !/^[a-z0-9-]{1,100}$/.test(envId)
      || !sessionStore?.get || !sessionStore.put || !sessionStore.remove || !fetchImpl) throw fail("AUTH_CONFIG_REQUIRED");
    const base = `https://${envId}.api.tcloudbasegateway.com/auth/v1/`;
    let saved = null, access = null, expiresAt = 0, epoch = 0, tail = Promise.resolve(), loaded = false;
    function serial(callback) {
      const result = tail.then(callback); tail = result.catch(() => {}); return result;
    }
    async function restore() {
      if (loaded) return saved?.accountId ?? null;
      let value;
      try {
        const raw = await sessionStore.get();
        value = raw === null ? null : JSON.parse(raw);
        if (value && (value.version !== 1 || value.envId !== envId || typeof value.accountId !== "string"
          || !value.accountId || value.accountId.length > 100 || typeof value.refreshToken !== "string"
          || !value.refreshToken || value.refreshToken.length > 8192 || typeof value.deviceId !== "string"
          || !value.deviceId || value.deviceId.length > 100)) throw Error("invalid");
      } catch { throw fail("SESSION_UNREADABLE"); }
      saved = value; loaded = true; return saved?.accountId ?? null;
    }
    async function request(path, body, deviceId) {
      let response;
      try {
        response = await fetchImpl(base + path, { method: "POST", redirect: "error", cache: "no-store",
          headers: { "Content-Type": "application/json", Accept: "application/json", "x-device-id": deviceId },
          body: JSON.stringify(body), signal: root.AbortSignal.timeout(timeoutMs) });
      } catch { throw fail("NETWORK_UNAVAILABLE"); }
      if (response.status === 429) throw fail("LOGIN_RATE_LIMITED");
      let result;
      try { result = await response.json(); } catch { throw fail("AUTH_RESPONSE_INVALID"); }
      if (!response.ok || result.error) {
        if (response.status >= 500 && !result.error) throw fail("NETWORK_UNAVAILABLE");
        throw fail("AUTH_REQUIRED");
      }
      if (result.token_type !== "Bearer" || typeof result.sub !== "string" || !result.sub || result.sub.length > 100
        || typeof result.access_token !== "string" || !result.access_token || result.access_token.length > 8192
        || typeof result.refresh_token !== "string" || !result.refresh_token || result.refresh_token.length > 8192
        || !Number.isSafeInteger(result.expires_in) || result.expires_in < 1 || result.expires_in > 86400) throw fail("AUTH_RESPONSE_INVALID");
      return result;
    }
    async function accept(result, deviceId, expectedEpoch, expectedAccountId) {
      if (epoch !== expectedEpoch) throw fail("AUTH_CANCELLED");
      if (expectedAccountId && result.sub !== expectedAccountId) throw fail("AUTH_IDENTITY_CHANGED");
      const next = { version: 1, envId, accountId: result.sub, refreshToken: result.refresh_token, deviceId };
      // Never claim persistent login if rotated credentials cannot be saved.
      try { await sessionStore.put(JSON.stringify(next)); } catch { throw fail("SESSION_UNWRITABLE"); }
      if (epoch !== expectedEpoch) throw fail("AUTH_CANCELLED");
      saved = next; loaded = true; access = result.access_token; expiresAt = now() + result.expires_in * 1000;
      return saved.accountId;
    }
    return Object.freeze({
      restore: () => serial(restore),
      signIn({ username, password } = {}) {
        if (typeof username !== "string" || !username.trim() || username.length > 100
          || typeof password !== "string" || !password || password.length > 1000) return Promise.reject(fail("LOGIN_INPUT_REQUIRED"));
        const expectedEpoch = ++epoch;
        return serial(async () => {
          const deviceId = root.crypto.randomUUID();
          const response = await request("signin", { username: username.trim(), password }, deviceId);
          return accept(response, deviceId, expectedEpoch);
        });
      },
      getAccessToken(expectedAccountId) {
        return serial(async () => {
          await restore();
          if (!saved || saved.accountId !== expectedAccountId) throw fail("AUTH_REQUIRED");
          if (access && expiresAt > now() + 60000) return access;
          const expectedEpoch = epoch, accountId = saved.accountId, deviceId = saved.deviceId;
          const response = await request("token", { grant_type: "refresh_token", refresh_token: saved.refreshToken }, deviceId);
          await accept(response, deviceId, expectedEpoch, accountId);
          return access;
        });
      },
      signOut() {
        ++epoch; access = null; expiresAt = 0;
        return serial(async () => {
          try { await sessionStore.remove(); } catch { throw fail("SESSION_UNWRITABLE"); }
          saved = null; loaded = true;
        });
      },
      accountId: () => saved?.accountId ?? null,
    });
  }
  function createSessionStore({ namespace, capacitor = root.Capacitor, storage = root.sessionStorage }) {
    if (typeof namespace !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(namespace)) throw fail("AUTH_CONFIG_REQUIRED");
    if (capacitor?.isNativePlatform?.()) {
      if (!capacitor.isPluginAvailable("SecureSession")) throw fail("SECURE_SESSION_UNAVAILABLE");
      const plugin = capacitor.Plugins?.SecureSession ?? capacitor.registerPlugin?.("SecureSession");
      if (!plugin?.get || !plugin.put || !plugin.remove) throw fail("SECURE_SESSION_UNAVAILABLE");
      return Object.freeze({ get: async () => (await plugin.get({ namespace })).value ?? null,
        put: value => plugin.put({ namespace, value }), remove: () => plugin.remove({ namespace }) });
    }
    // Browser pilot sessions end with the tab; no password is persisted.
    const key = `silkroad_cloud_session_v1:${namespace}`;
    return Object.freeze({ get: async () => storage.getItem(key), put: async value => storage.setItem(key, value),
      remove: async () => storage.removeItem(key) });
  }
  const api = Object.freeze({ createAuth, createSessionStore });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root.document) root.SilkRoadCloudAuth = api;
})(typeof window === "undefined" ? globalThis : window);
