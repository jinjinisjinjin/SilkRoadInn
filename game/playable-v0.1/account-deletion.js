/* A resumable deletion journal. It contains no password or token. A server
 * tombstone freezes cloud writes before game data and the identity are erased.
 * Credentials remain protected until the confirmed identity deletion is
 * journaled, so an interrupted response can be retried after a process restart. */
(function (root) {
  "use strict";
  const fail = code => Object.assign(new Error(code), { code });
  function createLifecycle({ namespace, storage, auth, transportFor, completeLocal, freeze = () => {} }) {
    if (typeof namespace !== "string" || !namespace || namespace.length > 100
      || !storage?.getItem || !storage.setItem || !storage.removeItem || !auth?.reauthenticate
      || !auth.deleteAccount || !auth.signOut || typeof transportFor !== "function"
      || typeof completeLocal !== "function") throw fail("ACCOUNT_MANAGEMENT_UNAVAILABLE");
    const key = `silkroad_account_deletion_v1:${encodeURIComponent(namespace)}`;
    let running = false;
    function pending() {
      const raw = storage.getItem(key);
      if (raw === null) return null;
      let value;
      try { value = JSON.parse(raw); } catch { throw fail("DELETION_STATE_UNREADABLE"); }
      if (value?.version !== 1 || value.namespace !== namespace
        || !/^[A-Za-z0-9_-]{1,100}$/.test(value.accountId ?? "")
        || !["cloud", "identity", "local"].includes(value.stage)) throw fail("DELETION_STATE_UNREADABLE");
      return { ...value };
    }
    function save(accountId, stage) {
      try { storage.setItem(key, JSON.stringify({ version: 1, namespace, accountId, stage })); }
      catch { throw fail("DELETION_STATE_UNWRITABLE"); }
    }
    async function run({ accountId, username, password } = {}) {
      if (running) throw fail("DELETION_IN_PROGRESS");
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(accountId ?? "")) throw fail("ACCOUNT_REQUIRED");
      running = true;
      try {
        let value = pending();
        if (value && value.accountId !== accountId) throw fail("ACCOUNT_CHANGED");
        if (!value || value.stage === "cloud") {
          await auth.reauthenticate({ expectedAccountId: accountId, username, password });
          if (!value) save(accountId, "cloud");
          freeze(accountId);
          const transport = transportFor(accountId);
          await transport.beginDeletion();
          await transport.eraseCloudData();
          save(accountId, "identity");
          value = pending();
        } else freeze(accountId);
        if (value.stage === "identity") {
          try { await auth.deleteAccount(accountId, { clearSession: false }); }
          catch (cause) {
            if (!["RECENT_LOGIN_REQUIRED", "AUTH_REQUIRED"].includes(cause.code)) throw cause;
            await auth.reauthenticate({ expectedAccountId: accountId, username, password });
            await auth.deleteAccount(accountId, { clearSession: false });
          }
          save(accountId, "local");
        }
        // Never clear a newly selected account's credential during recovery.
        if (!auth.accountId() || auth.accountId() === accountId) await auth.signOut(accountId);
        const result = await completeLocal(accountId);
        try { storage.removeItem(key); } catch { throw fail("DELETION_STATE_UNWRITABLE"); }
        return result;
      } finally { running = false; }
    }
    return Object.freeze({ pending, run });
  }
  const api = Object.freeze({ createLifecycle });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root.document) root.SilkRoadAccountDeletion = api;
})(typeof window === "undefined" ? globalThis : window);
