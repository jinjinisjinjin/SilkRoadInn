/* Optional integration. With cloud-config disabled this module creates no UI,
 * reads no account session, and sends no requests. */
(function (root) {
  "use strict";
  const BASE_KEY = "silkroad_tavern_proto_v02";
  let activeSaveKey = null;
  const fail = code => Object.assign(new Error(code), { code });
  const copy = value => value == null ? value : JSON.parse(JSON.stringify(value));
  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  async function bootstrap({ eligible, onRestoreNeeded, onNotice = () => {}, closeSettings = () => {},
    config = root.SilkRoadCloudConfig, storage = root.localStorage, vault = root.SilkRoadSaveVault,
    authOverride, transportFactory, reload = () => root.location.reload(), fetchImpl = root.fetch?.bind(root) }) {
    if (!config?.enabled || !eligible) return null;
    if (!/^[a-z0-9-]{1,100}$/.test(config.envId) || typeof config.clientVersion !== "string" || !config.clientVersion) throw fail("CLOUD_CONFIG_REQUIRED");
    const firebase = config.provider === "firebase";
    const endpoint = firebase ? null : new URL(config.endpoint);
    // Test HTTP is possible only through an explicit injected transport. The
    // game never enables it from a URL parameter or a player-editable flag.
    if (!firebase && (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
      || !endpoint.pathname.endsWith("/game-save"))) throw fail("HTTPS_REQUIRED");
    const namespace = `${firebase ? "firebase-" : ""}${config.envId}`;
    const slots = root.SilkRoadAccountSaveSlots.createSlots({ storage, vault, namespace });
    let selected = await slots.prepare(), client = null, playing = false, transitioning = false;
    activeSaveKey = selected.key;
    let busy = false, modal = null, entry = null, status = { phase: "guest" }, auth = null;
    let hadConflictNotice = false;
    let transitionModal = null;
    function setTransitioning(value) {
      transitioning = value; onRestoreNeeded(value);
      if (!playing) return;
      if (value) {
        if (!transitionModal) {
          transitionModal = root.document.createElement("dialog"); transitionModal.className = "modal cloud-transition-modal";
          transitionModal.innerHTML = '<div class="modal-inner"><p>正在切换存档</p><button class="primary" type="button" hidden>重新打开</button></div>';
          transitionModal.addEventListener("cancel", event => event.preventDefault());
          transitionModal.querySelector("button").addEventListener("click", reload); root.document.body.append(transitionModal);
        }
        if (!transitionModal.open) transitionModal.showModal();
      } else if (transitionModal?.open) transitionModal.close();
    }
    try {
      if (authOverride) auth = authOverride;
      else {
        const sessionStore = root.SilkRoadCloudAuth.createSessionStore({ namespace });
        auth = firebase
          ? root.SilkRoadFirebase.createAuth({ config: config.firebase, sessionStore })
          : root.SilkRoadCloudAuth.createAuth({ envId: config.envId, sessionStore });
      }
      await auth.restore();
    } catch { status = { phase: "auth-required", lastError: "SESSION_UNREADABLE" }; }
    const labels = { guest: "保存在本机", idle: "等待同步", empty: "等待游戏进度", synced: "已同步", pending: "待同步",
      syncing: "同步中", offline: "离线，已保存在本机", conflict: "需选择进度", "auth-required": "请重新登录",
      error: "同步未完成", closed: "保存在本机" };
    function setStatus(next) {
      status = next;
      if (next.phase === "error" && transitioning && transitionModal) {
        transitionModal.querySelector("p").textContent = "恢复未完成，请重新打开";
        transitionModal.querySelector("button").hidden = false;
      }
      if (next.phase === "conflict" && playing && !hadConflictNotice) { hadConflictNotice = true; onNotice("存档有两份进度"); }
      render();
    }
    function snapshot() {
      const raw = vault.read(selected.key);
      if (raw === null) return null;
      const inspected = vault.inspect(raw);
      if (!inspected?.data) throw fail("LOCAL_SAVE_UNREADABLE");
      return copy(inspected.data);
    }
    function beginClient() {
      client?.dispose(); client = null;
      if (!selected.accountId || !auth || auth.accountId() !== selected.accountId) {
        setStatus({ phase: selected.accountId ? "auth-required" : "guest" }); return;
      }
      const transport = transportFactory ? transportFactory(selected.accountId) : firebase
        ? root.SilkRoadFirebase.createTransport({ config: config.firebase, accountId: selected.accountId,
          getAccessToken: () => auth.getAccessToken(selected.accountId), inspectSnapshot: vault.inspect, timeoutMs: 10000 })
        : root.SilkRoadCloudSave.createHttpTransport({ endpoint: endpoint.href,
          getAccessToken: () => auth.getAccessToken(selected.accountId), timeoutMs: 7000 });
      const slot = selected.key, accountId = selected.accountId;
      client = root.SilkRoadCloudSave.createClient({ accountId: `${namespace}:${accountId}`, profile: "formal", saveKey: BASE_KEY,
        storage, clientVersion: config.clientVersion, inspectSnapshot: vault.inspect, transport,
        debounceMs: config.syncIntervalMs ?? 2500,
        local: {
          read() {
            if (transitioning || selected.key !== slot || selected.accountId !== accountId) throw fail("ACCOUNT_CHANGED");
            return snapshot();
          },
          async compareAndSwap({ expected, payload }) {
            if (transitioning || selected.key !== slot || selected.accountId !== accountId
              || canonical(snapshot()) !== canonical(expected)) return false;
            if (playing) setTransitioning(true);
            vault.write(slot, JSON.stringify(payload));
            await vault.flush();
            if (vault.status().unavailable) throw fail("LOCAL_SAVE_UNWRITABLE");
            if (playing) {
              // Old memory must never be saved over the downloaded snapshot.
              // Reload uses normal migrations and the complete startup route.
              root.setTimeout(reload, 0);
            }
            return true;
          },
        }, onStatus: setStatus });
    }
    beginClient();
    // Only an empty account slot waits for a first restore. Existing local
    // progress remains playable while the background sync checks the server.
    if (client && snapshot() === null) await client.sync();

    function show() {
      if (!modal) mount();
      closeSettings(); render();
      if (!modal.open) modal.showModal();
    }
    function hide() { if (modal?.open && !busy) modal.close(); }
    function message(code) {
      return ({ LOGIN_INPUT_REQUIRED: "请输入账号和密码", AUTH_REQUIRED: "登录未完成，请检查账号和密码",
        NETWORK_UNAVAILABLE: "暂时无法联网，请稍后重试", REQUEST_TIMEOUT: "连接超时，请稍后重试",
        LOGIN_RATE_LIMITED: "尝试较多，请稍后再试",
        SESSION_UNWRITABLE: "登录信息未保存，请重试", SECURE_SESSION_UNAVAILABLE: "请更新安装包后登录",
        GUEST_ALREADY_BOUND: "本机进度已绑定其他账号", ACCOUNT_SLOT_OCCUPIED: "此账号已有本机进度",
        STALE_CONFLICT: "进度已更新，请重新选择", CONFLICT_BACKUP_UNWRITABLE: "备份未保存，请稍后重试",
        CLOUD_ACCESS_DENIED: "此账号暂未开通云存档", CLOUD_QUOTA_EXCEEDED: "云存档额度已用尽，进度仍在本机",
        CLOUD_SNAPSHOT_TOO_LARGE: "存档较大，暂未同步到云端",
      })[code] ?? "操作未完成，进度仍保留在本机";
    }
    async function action(callback) {
      if (busy || transitioning) return;
      busy = true; render();
      const errorNode = modal.querySelector("[data-cloud-error]"); errorNode.textContent = "";
      try { await callback(); }
      catch (cause) { errorNode.textContent = message(cause?.code); }
      finally { busy = false; render(); }
    }
    function summary(payload) {
      return `订单 ${payload?.completedOrders ?? 0} · 铜币 ${payload?.coins ?? 0} · 宝石 ${payload?.gems ?? 0}`;
    }
    function render() {
      if (entry) entry.querySelector("small").textContent = labels[status.phase] ?? labels.error;
      if (!modal) return;
      const account = Boolean(selected.accountId), conflict = client?.getConflict();
      modal.querySelector("[data-cloud-status]").textContent = labels[status.phase] ?? labels.error;
      const form = modal.querySelector("form");
      if (!form.dataset.switching) form.hidden = account && auth?.accountId() === selected.accountId;
      modal.querySelector("[data-cloud-guest-option]").hidden = account;
      modal.querySelector("[data-cloud-actions]").hidden = !account;
      modal.querySelector("[data-cloud-conflict]").hidden = !conflict || status.phase !== "conflict";
      if (conflict && status.phase === "conflict") {
        modal.querySelector("[data-cloud-local-summary]").textContent = summary(conflict.local);
        modal.querySelector("[data-cloud-remote-summary]").textContent = summary(conflict.cloud);
      }
      for (const button of modal.querySelectorAll("button")) button.disabled = busy || transitioning;
      modal.querySelector("[data-cloud-sync]").disabled = busy || transitioning || !client;
    }
    function mount() {
      if (modal) return;
      modal = root.document.createElement("dialog"); modal.id = "cloudAccountModal"; modal.className = "modal cloud-account-modal";
      modal.setAttribute("aria-labelledby", "cloudAccountTitle");
      modal.innerHTML = `<div class="modal-inner cloud-account-inner">
        <button class="close" type="button" data-cloud-close aria-label="关闭存档">×</button>
        <h2 id="cloudAccountTitle">${config.pilot ? "云存档测试" : "账号存档"}</h2><p class="cloud-account-status" data-cloud-status></p>
        ${config.pilot ? '<p class="cloud-account-pilot-notice">仅限测试账号，进度保存至 Firebase 香港区。</p>' : ""}
        <form><label>${firebase ? "邮箱" : "账号"}<input name="username" type="${firebase ? "email" : "text"}" autocomplete="username" maxlength="100" required></label>
          <label>密码<input name="password" type="password" autocomplete="current-password" maxlength="1000" required></label>
          <label class="cloud-guest-option" data-cloud-guest-option><input name="useGuest" type="checkbox" checked>首次绑定时保留本机进度</label>
          <button class="primary" type="submit">登录并保存</button>
        </form>
        <div class="cloud-account-actions" data-cloud-actions><button type="button" data-cloud-sync>立即同步</button>
          <button type="button" data-cloud-switch>切换账号</button><button type="button" data-cloud-logout>退出账号</button></div>
        <section class="cloud-account-conflict" data-cloud-conflict hidden><h3>选择进度</h3>
          <button type="button" data-cloud-choose="local"><b>使用本机进度</b><small data-cloud-local-summary></small></button>
          <button type="button" data-cloud-choose="cloud"><b>使用云端进度</b><small data-cloud-remote-summary></small></button>
          <p>另一份进度会保留备份。</p></section>
        <p class="cloud-account-error" data-cloud-error role="status" aria-live="polite"></p>
      </div>`;
      root.document.body.append(modal);
      modal.querySelector("[data-cloud-close]").addEventListener("click", hide);
      modal.addEventListener("click", event => { if (event.target === modal) hide(); });
      modal.addEventListener("cancel", event => { if (busy || transitioning) event.preventDefault(); });
      modal.querySelector("form").addEventListener("submit", event => {
        event.preventDefault();
        const form = event.currentTarget, username = form.elements.username.value, password = form.elements.password.value;
        form.elements.password.value = "";
        void action(async () => {
          if (!auth) throw fail("SECURE_SESSION_UNAVAILABLE");
          client?.dispose(); client = null;
          const accountId = await auth.signIn({ username, password });
          if (!transportFactory && firebase) {
            await auth.getAccessToken(accountId);
            await auth.verifyIdentity(accountId);
          } else if (!transportFactory) {
            const identityUrl = new URL(endpoint.href); identityUrl.pathname = identityUrl.pathname.replace(/game-save$/, "account");
            const result = await fetchImpl(identityUrl.href, { headers: { Authorization: `Bearer ${await auth.getAccessToken(accountId)}` },
              signal: root.AbortSignal.timeout(7000), cache: "no-store", redirect: "error" });
            if (!result.ok || (await result.json()).accountId !== accountId) throw fail("AUTH_REQUIRED");
          }
          const target = await slots.keyFor(accountId);
          await vault.prepare(target);
          const useGuestProgress = !selected.accountId && form.elements.useGuest.checked && vault.read(target) === null;
          if (target !== selected.key) setTransitioning(true);
          try {
            const next = await slots.select(accountId, { useGuestProgress });
            if (next.reloadRequired) { reload(); return; }
            setTransitioning(false); selected = { accountId, key: target };
            delete form.dataset.switching; beginClient(); client?.start();
          } catch (cause) { setTransitioning(false); throw cause; }
        });
      });
      modal.querySelector("[data-cloud-switch]").addEventListener("click", () => {
        const form = modal.querySelector("form"); form.dataset.switching = "true"; form.hidden = false; form.elements.username.focus();
      });
      modal.querySelector("[data-cloud-sync]").addEventListener("click", () => void action(async () => {
        const result = await client?.sync();
        if (result?.phase === "error" || result?.phase === "auth-required") throw fail(result.lastError);
      }));
      modal.querySelector("[data-cloud-logout]").addEventListener("click", () => void action(async () => {
        client?.dispose(); client = null; await auth?.signOut();
        setTransitioning(true);
        try { await slots.select(null); reload(); } catch (cause) { setTransitioning(false); throw cause; }
      }));
      for (const button of modal.querySelectorAll("[data-cloud-choose]")) button.addEventListener("click", () => void action(async () => {
        const conflict = client?.getConflict();
        const result = await client.resolveConflict({ choice: button.dataset.cloudChoose, expectedCloudRevision: conflict?.cloudRevision });
        if (result.phase === "error" || result.phase === "auth-required") throw fail(result.lastError);
      }));
      render();
    }
    return Object.freeze({
      saveKey: selected.key,
      notifyLocalSaved() { if (!transitioning) client?.notifyLocalSaved(); },
      transitioning: () => transitioning,
      status: () => copy(status),
      show,
      start() {
        playing = true;
        const settings = root.document.querySelector("#audioSettingsPanel");
        if (settings) {
          settings.querySelector("header strong").textContent = "设置"; settings.setAttribute("aria-label", "设置");
          for (const button of root.document.querySelectorAll(".sound-toggle")) { button.setAttribute("aria-label", "设置"); button.title = "设置"; }
          entry = root.document.createElement("button"); entry.id = "cloudSaveEntry"; entry.type = "button"; entry.className = "audio-setting-row";
          entry.innerHTML = '<span class="audio-setting-icon" aria-hidden="true">☁</span><span class="audio-setting-copy"><b>存档</b><small></small></span><span aria-hidden="true">›</span>';
          entry.addEventListener("click", show); settings.append(entry);
        }
        render(); client?.start();
      },
      dispose() { client?.dispose(); },
    });
  }
  root.SilkRoadCloudAccount = Object.freeze({ bootstrap, currentSaveKey: () => activeSaveKey });
})(typeof window === "undefined" ? globalThis : window);
