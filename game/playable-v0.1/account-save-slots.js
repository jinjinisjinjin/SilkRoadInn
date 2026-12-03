/* Account slots are local to this installation. They never move or delete the
 * original guest save, and do not decide the identity accepted by the server. */
(function (root) {
  "use strict";
  const BASE_KEY = "silkroad_tavern_proto_v02";
  function failure(code) { return Object.assign(new Error(code), { code }); }
  function createSlots({ storage, vault, namespace }) {
    if (!storage?.getItem || !storage.setItem || !storage.removeItem || !vault?.prepare || !vault.write || !vault.read
      || !vault.inspect || !vault.flush || typeof namespace !== "string" || !namespace || namespace.length > 100) {
      throw failure("ACCOUNT_STORAGE_REQUIRED");
    }
    const selectedKey = `silkroad_account_selection_v1:${encodeURIComponent(namespace)}`;
    const guestClaimKey = `silkroad_guest_claim_v1:${encodeURIComponent(namespace)}`;
    let selected = null, prepared = false;
    async function keyFor(accountId) {
      if (typeof accountId !== "string" || !accountId.trim() || accountId.length > 100) throw failure("ACCOUNT_REQUIRED");
      const bytes = new root.TextEncoder().encode(`${namespace}\n${accountId}`);
      const hash = await root.crypto.subtle.digest("SHA-256", bytes);
      return `${BASE_KEY}_account_${Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("")}`;
    }
    function readSelection() {
      const raw = storage.getItem(selectedKey);
      if (raw === null) return null;
      let value;
      try { value = JSON.parse(raw); } catch { throw failure("ACCOUNT_SELECTION_UNREADABLE"); }
      if (value?.version !== 1 || value.namespace !== namespace || typeof value.accountId !== "string"
        || !value.accountId.trim()) throw failure("ACCOUNT_SELECTION_UNREADABLE");
      return value;
    }
    async function prepare() {
      if (prepared) return { ...selected };
      const saved = readSelection();
      const key = saved ? await keyFor(saved.accountId) : BASE_KEY;
      if (saved && saved.key !== key) throw failure("ACCOUNT_SELECTION_UNREADABLE");
      await vault.prepare(key);
      selected = { accountId: saved?.accountId ?? null, key };
      prepared = true; return { ...selected };
    }
    async function select(accountId, { useGuestProgress = false } = {}) {
      if (!prepared) throw failure("ACCOUNT_STORAGE_NOT_PREPARED");
      await vault.flush();
      const key = accountId === null ? BASE_KEY : await keyFor(accountId);
      await vault.prepare(key);
      if (useGuestProgress) {
        if (!accountId) throw failure("ACCOUNT_REQUIRED");
        if (vault.read(key) !== null) throw failure("ACCOUNT_SLOT_OCCUPIED");
        const claim = storage.getItem(guestClaimKey);
        if (claim !== null && claim !== accountId) throw failure("GUEST_ALREADY_BOUND");
        await vault.prepare(BASE_KEY);
        const guest = vault.read(BASE_KEY);
        if (guest === null || !vault.inspect(guest)?.data) throw failure("GUEST_SAVE_UNREADABLE");
        // Reserve ownership before copying. If a later write fails, retrying
        // this account is safe and another account cannot consume the guest.
        storage.setItem(guestClaimKey, accountId);
        vault.write(key, guest);
        await vault.flush();
        if (vault.status?.().unavailable) throw failure("ACCOUNT_SAVE_UNWRITABLE");
      }
      // The running game continues using its old key until it reloads. A
      // failed selection write cannot redirect subsequent gameplay saves.
      const next = { version: 1, namespace, accountId, key };
      if (accountId === null) storage.removeItem(selectedKey);
      else storage.setItem(selectedKey, JSON.stringify(next));
      return { accountId, key, reloadRequired: key !== selected.key };
    }
    async function forgetAccount(accountId) {
      if (!prepared || typeof vault.eraseAccount !== "function") throw failure("ACCOUNT_STORAGE_REQUIRED");
      const key = await keyFor(accountId);
      await vault.eraseAccount(key);
      storage.removeItem(`silkroad_new_player_guide_v1_${key.slice(`${BASE_KEY}_`.length)}`);
      if (readSelection()?.accountId === accountId) storage.removeItem(selectedKey);
      if (storage.getItem(guestClaimKey) === accountId) storage.removeItem(guestClaimKey);
      return { reloadRequired: selected?.accountId === accountId };
    }
    return Object.freeze({ prepare, select, keyFor, forgetAccount,
      current: () => selected ? { ...selected } : null });
  }
  const api = Object.freeze({ createSlots });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root.document) root.SilkRoadAccountSaveSlots = api;
})(typeof window === "undefined" ? globalThis : window);
