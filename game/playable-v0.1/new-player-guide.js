(function () {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  const NEW_PLAYER_GUIDE_QA_MODE = params.get("qa") === "new-player-guide-v1";
  const FULL_GAME_TRIAL_MODE = params.get("trial") === "full-game-v1";
  if (params.has("qa") && !NEW_PLAYER_GUIDE_QA_MODE) return;

  const GAME_SAVE_KEY = NEW_PLAYER_GUIDE_QA_MODE
    ? "silkroad_tavern_proto_v02_qa_new_player_guide_v1"
    : FULL_GAME_TRIAL_MODE
      ? "silkroad_tavern_proto_v02_trial_full_game_v1"
      : "silkroad_tavern_proto_v02";
  const GUIDE_SAVE_KEY = NEW_PLAYER_GUIDE_QA_MODE
    ? "silkroad_new_player_guide_v1_qa"
    : FULL_GAME_TRIAL_MODE
      ? "silkroad_new_player_guide_v1_trial_full_game_v1"
      : "silkroad_new_player_guide_v1";
  if ((NEW_PLAYER_GUIDE_QA_MODE || FULL_GAME_TRIAL_MODE) && params.get("reset") === "1") {
    localStorage.removeItem(GAME_SAVE_KEY);
    localStorage.removeItem(GUIDE_SAVE_KEY);
  }
  const TARGET_CLASS = "new-player-guide-target";
  const FIRST_ORDER_ID = "order_001_guard_lubing";
  const FIRST_REPAIR_ID = "tutorial_complete";
  const LOCKED_MERGE_ITEM_NAME = "麦面剂";
  const POST_REPAIR_GUIDE_CLASS = "post-repair-next";
  const GENERATOR_GUIDE_CLASS = "generator-merge-guide";
  const MATERIAL_GUIDE_CLASS = "material-merge-guide";

  let layer;
  let card;
  let copy;
  let pointer;
  let acknowledgeButton;
  let refreshTimer;
  let currentTargets = [];
  let storageLessonActive = false;
  let storageDragging = false;
  let storageContext = null;
  let storageSourceIndex = null;
  let storageSuccessUntil = 0;
  let dragFood;
  let generatorDragging = false;
  let materialResult;
  let materialBagTarget;
  let materialBagNote;
  let materialDemoActive = false;
  let materialFeedbackUntil = 0;

  function readJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || "") || fallback;
    } catch {
      return fallback;
    }
  }

  function gameState() {
    return readJson(window.SilkRoadCloudAccount?.currentSaveKey?.() || GAME_SAVE_KEY, {});
  }

  function guideSaveKey() {
    const active = window.SilkRoadCloudAccount?.currentSaveKey?.();
    // Account hints must follow the same local slot as gameplay. Preserve the
    // original guest/QA/trial hint records when an account is selected.
    return active?.startsWith("silkroad_tavern_proto_v02_account_")
      ? `${GUIDE_SAVE_KEY}_${active.slice("silkroad_tavern_proto_v02_".length)}` : GUIDE_SAVE_KEY;
  }

  function guideState() {
    return readJson(guideSaveKey(), {});
  }

  function updateGuideState(patch) {
    localStorage.setItem(guideSaveKey(), JSON.stringify({ ...guideState(), ...patch }));
  }

  function retireCoreGuide(patch) {
    updateGuideState(patch);
    window.dispatchEvent(new CustomEvent("silkroad:new-player-guide-retired", { detail: patch }));
  }

  function createLayer() {
    const app = document.querySelector("#app");
    if (!app || document.querySelector("#newPlayerGuide")) return;
    layer = document.createElement("aside");
    layer.id = "newPlayerGuide";
    layer.className = "new-player-guide-layer";
    layer.hidden = true;
    layer.setAttribute("aria-live", "polite");
    layer.innerHTML = `
      <section class="new-player-guide-card" aria-label="新手引导">
        <div class="new-player-guide-portrait-frame">
          <img class="new-player-guide-portrait" src="./assets/keeper_story_portrait_v2.png" alt="掌柜" />
        </div>
        <div class="new-player-guide-copy">
          <small>掌柜指引</small>
          <p></p>
          <button class="new-player-guide-ack" type="button" hidden>继续接单</button>
        </div>
        <img class="new-player-guide-result" alt="" hidden />
        <button class="new-player-guide-skip" type="button" aria-label="跳过新手引导" title="跳过引导">×</button>
      </section>
      <i class="new-player-guide-pointer" aria-hidden="true"><img class="new-player-guide-drag-food" alt="" hidden /></i>
    `;
    app.append(layer);
    card = layer.querySelector(".new-player-guide-card");
    copy = layer.querySelector(".new-player-guide-copy p");
    pointer = layer.querySelector(".new-player-guide-pointer");
    dragFood = layer.querySelector(".new-player-guide-drag-food");
    acknowledgeButton = layer.querySelector(".new-player-guide-ack");
    materialResult = layer.querySelector(".new-player-guide-result");
    pointer.addEventListener("animationend", event => {
      if (event.animationName === "newPlayerDragPath" && layer.classList.contains(MATERIAL_GUIDE_CLASS)) {
        materialDemoActive = false;
        pointer.hidden = true;
      }
    });

    layer.querySelector(".new-player-guide-skip").addEventListener("click", () => {
      if (layer.classList.contains("opening-mill")) {
        retireCoreGuide({ dismissed: true });
      } else if (layer.classList.contains(MATERIAL_GUIDE_CLASS)) {
        dismissMaterialGuide();
      } else if (layer.classList.contains(GENERATOR_GUIDE_CLASS)) {
        updateGuideState({ generatorMergeDismissed: true });
      } else if (storageLessonActive || storageSuccessUntil) {
        storageLessonActive = false;
        storageSuccessUntil = 0;
        updateGuideState(storageContext?.lockedMerge ? { boardMergeHintSeen: true } : { boardStorageSeen: true });
      } else {
        retireCoreGuide({ dismissed: true });
      }
      hideGuide();
    });
    acknowledgeButton.addEventListener("click", () => {
      retireCoreGuide({ completed: true });
      hideGuide();
    });
  }

  function isVisible(element) {
    if (!element || element.hidden) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function boardCellFor(itemId, state) {
    const index = Array.isArray(state.board) ? state.board.indexOf(itemId) : -1;
    if (index >= 0) return document.querySelector(`.cell[data-index="${index}"]`);
    if (itemId === "gen_mill_01") return document.querySelector(".cell .item.generator")?.closest(".cell") || null;
    return null;
  }

  function doughCells(state) {
    if (Array.isArray(state.board)) {
      return state.board
        .map((itemId, index) => itemId === "hubing_01_dough" ? document.querySelector(`.cell[data-index="${index}"]`) : null)
        .filter(isVisible);
    }
    return [...document.querySelectorAll('.cell img[alt="麦面剂"]')]
      .map((image) => image.closest(".cell"))
      .filter(isVisible);
  }

  function clearTargets() {
    currentTargets.forEach((target) => target?.classList.remove(TARGET_CLASS));
    currentTargets = [];
  }

  function hideGuide() {
    clearTargets();
    materialDemoActive = false;
    if (!layer) return;
    layer.hidden = true;
    pointer.hidden = true;
    dragFood.hidden = true;
    materialResult.hidden = true;
    layer.classList.remove("storage-lesson", "storage-success", POST_REPAIR_GUIDE_CLASS, GENERATOR_GUIDE_CLASS, MATERIAL_GUIDE_CLASS, "has-result", "keeper-material-intro", "opening-mill");
    pointer.classList.remove("drag-path", "points-up", "points-right", "points-left");
  }

  function positionPointer(targets, drag) {
    if (!targets.length || !targets.every(isVisible)) {
      pointer.hidden = true;
      return;
    }
    if (layer.classList.contains("storage-lesson")) {
      positionStorageLesson(targets, drag);
      return;
    }
    const appRect = document.querySelector("#app").getBoundingClientRect();
    const first = targets[0].getBoundingClientRect();
    const firstCenterX = first.left - appRect.left + first.width / 2;
    const firstCenterY = first.top - appRect.top + first.height / 2;
    const targetOnRight = firstCenterX > appRect.width * 0.58;
    if (layer.classList.contains(GENERATOR_GUIDE_CLASS) || layer.classList.contains(MATERIAL_GUIDE_CLASS)) {
      const boardRect = document.querySelector("#board").getBoundingClientRect();
      card.style.left = "8px";
      card.style.right = "auto";
      card.style.top = `${boardRect.top - appRect.top + 6}px`;
      card.style.bottom = "auto";
    } else {
      card.style.left = targetOnRight ? "14px" : "auto";
      card.style.right = targetOnRight ? "auto" : "14px";
    }
    pointer.hidden = layer.classList.contains(MATERIAL_GUIDE_CLASS) && !layer.classList.contains("opening-mill") && !drag;
    pointer.classList.toggle("drag-path", Boolean(drag && targets[1]));
    pointer.classList.remove("points-up", "points-right", "points-left");

    if (drag && targets[1]) {
      const second = targets[1].getBoundingClientRect();
      const secondCenterX = second.left - appRect.left + second.width / 2;
      const secondCenterY = second.top - appRect.top + second.height / 2;
      // Both tap and drag cues use the same fingertip anchor at target center.
      const pointerLeft = firstCenterX - 12;
      const pointerTop = firstCenterY - 4;
      const fingertipX = pointerLeft + 12;
      const fingertipY = pointerTop + 4;
      pointer.style.left = `${pointerLeft}px`;
      pointer.style.top = `${pointerTop}px`;
      pointer.style.setProperty("--guide-dx", `${secondCenterX - fingertipX}px`);
      pointer.style.setProperty("--guide-dy", `${secondCenterY - fingertipY}px`);
      return;
    }

    pointer.style.left = `${Math.max(0, Math.min(appRect.width - 40, firstCenterX - 12))}px`;
    pointer.style.top = `${Math.max(0, Math.min(appRect.height - 46, firstCenterY - 4))}px`;
    pointer.style.setProperty("--guide-dx", "0px");
    pointer.style.setProperty("--guide-dy", "0px");
  }

  function showGuide({ text, targets = [], drag = false, acknowledge = false, variant = "" }) {
    clearTargets();
    layer.classList.toggle(POST_REPAIR_GUIDE_CLASS, variant === POST_REPAIR_GUIDE_CLASS);
    layer.classList.toggle(GENERATOR_GUIDE_CLASS, variant === GENERATOR_GUIDE_CLASS);
    layer.classList.toggle(MATERIAL_GUIDE_CLASS, variant === MATERIAL_GUIDE_CLASS);
    if (variant !== MATERIAL_GUIDE_CLASS) {
      materialResult.hidden = true;
      layer.classList.remove("has-result", "keeper-material-intro");
    }
    if (variant === GENERATOR_GUIDE_CLASS) {
      layer.querySelector(".new-player-guide-skip").setAttribute("aria-label", "关闭器具合成提示");
    }
    currentTargets = targets.filter(isVisible);
    currentTargets.forEach((target) => target.classList.add(TARGET_CLASS));
    copy.textContent = text;
    acknowledgeButton.hidden = !acknowledge;
    layer.hidden = false;
    requestAnimationFrame(() => positionPointer(currentTargets, drag));
  }

  function showOpeningGuide(options) {
    layer.classList.add("opening-mill", "keeper-material-intro");
    layer.querySelector(".new-player-guide-skip").setAttribute("aria-label", "跳过新手引导");
    showGuide({ ...options, variant: MATERIAL_GUIDE_CLASS });
  }

  function blockingDialogOpen() {
    return [...document.querySelectorAll("dialog[open]")].some(dialog => dialog.open && dialog.id !== "bagModal");
  }

  function materialContext() {
    return typeof window.materialGuideContext === "function" ? window.materialGuideContext() : null;
  }

  function recordMaterialProgress(patch) {
    window.dispatchEvent(new CustomEvent("silkroad:material-guide-progress", { detail: patch }));
  }

  function materialGuideAllowed(context, savedGuide, state) {
    return context && !context.flags.materialGuideDismissed && !context.flags.materialGeneratorMade
      && !savedGuide.materialGuideDismissed
      && (Number(state.tutorialStep) >= 3 || savedGuide.completed || savedGuide.coreHintsRetired || savedGuide.dismissed);
  }

  function clearMaterialBagHint() {
    materialBagTarget?.classList.remove("material-bag-target");
    materialBagTarget = null;
    if (materialBagNote) materialBagNote.hidden = true;
  }

  function dismissMaterialGuide() {
    updateGuideState({ materialGuideDismissed: true });
    recordMaterialProgress({ dismissed: true });
    materialDemoActive = false;
    clearMaterialBagHint();
    document.querySelector("#rewardBagBtn")?.classList.remove("material-bag-notice");
    hideGuide();
  }

  function materialBagRecipe(context) {
    if (context.flags.materialMergeLearned || context.stages.some(stage => stage.indices.length >= 2)) return null;
    return context.stages.find(stage => {
      const needed = 2 - stage.indices.length;
      return needed > 0 && stage.bagQuantity >= needed && context.emptyCount >= needed;
    });
  }

  function retireOptionalCoreHint(savedGuide) {
    if (!savedGuide.completed && !savedGuide.coreHintsRetired && !savedGuide.dismissed) {
      retireCoreGuide({ coreHintsRetired: true });
    }
  }

  function showMaterialBagHint(context, savedGuide, state) {
    const stage = materialGuideAllowed(context, savedGuide, state) && materialBagRecipe(context);
    const target = stage && document.querySelector(`#bagList [data-item-id="${stage.id}"]`);
    if (!target) { clearMaterialBagHint(); return; }
    if (!materialBagNote) {
      materialBagNote = document.createElement("div");
      materialBagNote.id = "materialBagGuide";
      materialBagNote.className = "material-bag-guide";
      materialBagNote.innerHTML = '<span></span><button type="button" aria-label="关闭材料提示">×</button>';
      materialBagNote.querySelector("button").addEventListener("click", dismissMaterialGuide);
      document.querySelector("#bagList").before(materialBagNote);
    }
    materialBagNote.querySelector("span").textContent = stage.indices.length ? "再取出一份材料" : "取出两份材料";
    materialBagNote.hidden = false;
    if (materialBagTarget !== target) {
      materialBagTarget?.classList.remove("material-bag-target");
      materialBagTarget = target;
      target.classList.add("material-bag-target");
      target.scrollIntoView({ block: "nearest" });
    }
    if (!context.flags.materialGuideBagNoticed || !context.flags[`materialGuideCategory:${context.categoryId}`]) {
      recordMaterialProgress({ categoryId: context.categoryId, noticed: true });
    }
    retireOptionalCoreHint(savedGuide);
  }

  function showFirstMaterialGuide(context, savedGuide, state) {
    if (!materialGuideAllowed(context, savedGuide, state)) return false;
    const hasMaterial = context.stages.some(stage => stage.bagQuantity || stage.indices.length);
    if (!hasMaterial) return false;
    if (!context.flags[`materialGuideCategory:${context.categoryId}`]) {
      recordMaterialProgress({ categoryId: context.categoryId });
    }
    if (!context.flags.materialGuideBagNoticed && context.stages.some(stage => stage.bagQuantity > 0)) {
      const bag = document.querySelector("#rewardBagBtn");
      bag?.classList.add("material-bag-notice");
      recordMaterialProgress({ categoryId: context.categoryId, noticed: true });
      setTimeout(() => bag?.classList.remove("material-bag-notice"), 1400);
    }
    const formed = context.stages.find(stage => stage.level === 3 && stage.indices.length >= 2);
    const stage = formed ?? (!context.flags.materialMergeLearned && context.stages.find(entry => entry.indices.length >= 2));
    if (!stage) {
      // A bag reminder stays visual; do not overlay another instruction while
      // the first actionable material pair is waiting to be taken out.
      if (materialBagRecipe(context)) { hideGuide(); retireOptionalCoreHint(savedGuide); return true; }
      return false;
    }
    const targets = stage.indices.slice(0, 2).map(index => document.querySelector(`.cell[data-index="${index}"]`));
    if (!targets.every(isVisible)) return false;
    if (!formed && !context.flags.materialGuideDemoSeen) {
      materialDemoActive = true;
      recordMaterialProgress({ demoSeen: true });
    }
    showGuide({ text: formed ? `合成${context.generator.name}` : "这些材料，能合成新器具。",
      targets, drag: !formed && materialDemoActive, variant: MATERIAL_GUIDE_CLASS });
    layer.classList.toggle("keeper-material-intro", !formed);
    layer.classList.toggle("has-result", Boolean(formed));
    materialResult.hidden = !formed;
    if (formed) { materialResult.src = context.generator.src; materialResult.alt = context.generator.name; }
    layer.querySelector(".new-player-guide-skip").setAttribute("aria-label", "关闭材料提示");
    if (formed || !materialDemoActive) pointer.hidden = true;
    retireOptionalCoreHint(savedGuide);
    return true;
  }

  function boardIsFull(state) {
    if (!Array.isArray(state.board)) return false;
    const usableCells = [...document.querySelectorAll("#board .cell:not(.locked)")]
      .filter(isVisible);
    return usableCells.length > 0 && usableCells.every((cell) => {
      const index = Number(cell.dataset.index);
      return Number.isInteger(index) && Boolean(state.board[index]);
    });
  }

  function storageTutorialSource() {
    const indices = storageContext?.recommended ?? [];
    if (!indices.includes(storageSourceIndex)) storageSourceIndex = indices[0] ?? null;
    return storageSourceIndex === null ? null
      : document.querySelector(`.cell[data-index="${storageSourceIndex}"]`);
  }

  function positionStorageLesson(targets, drag) {
    pointer.classList.toggle("drag-path", Boolean(drag && targets.length === 2));
    pointer.classList.remove("points-up", "points-right", "points-left");
    const appRect = document.querySelector("#app").getBoundingClientRect();
    const boardRect = document.querySelector("#board").getBoundingClientRect();
    // A short strip above the board leaves every cell and the cabinet reachable.
    card.style.left = "8px";
    card.style.right = "8px";
    card.style.top = `${Math.max(6, boardRect.top - appRect.top - card.offsetHeight - 8)}px`;
    card.style.bottom = "auto";
    pointer.hidden = storageDragging || !drag || targets.length !== 2;
    if (pointer.hidden) return;
    const source = targets[0].getBoundingClientRect();
    const destination = targets[1].getBoundingClientRect();
    const x = source.left - appRect.left + source.width / 2;
    const y = source.top - appRect.top + source.height / 2;
    pointer.style.left = `${x}px`;
    pointer.style.top = `${y}px`;
    pointer.style.setProperty("--guide-dx", `${destination.left + destination.width / 2 - appRect.left - x}px`);
    pointer.style.setProperty("--guide-dy", `${destination.top + destination.height / 2 - appRect.top - y}px`);
    pointer.style.setProperty("--guide-food-size", `${source.width * 0.8}px`);
  }

  function showStorageLesson({ success = false } = {}) {
    layer.classList.remove(MATERIAL_GUIDE_CLASS, GENERATOR_GUIDE_CLASS, POST_REPAIR_GUIDE_CLASS, "has-result", "keeper-material-intro");
    materialResult.hidden = true;
    const merge = success ? null : storageContext?.lockedMerge;
    const source = success ? null : merge
      ? document.querySelector(`.cell[data-index="${merge.fromIndex}"]`) : storageTutorialSource();
    const storage = merge
      ? document.querySelector(`.cell[data-index="${merge.targetIndex}"]`) : document.querySelector("#storageBtn");
    layer.classList.add("storage-lesson");
    layer.classList.toggle("storage-success", success);
    layer.querySelector(".new-player-guide-skip").setAttribute("aria-label", "关闭收纳提示");
    const text = success
      ? "已收好。"
      : merge ? `把${merge.itemName}拖到发亮的同级棋格。`
      : storageDragging ? "拖到左下角柜子，松手收好。"
        : source ? "拖进柜子，腾出空格。"
          : "把食材拖进左下角柜子。";
    showGuide({ text, targets: storageDragging || success || !source ? [storage] : [source, storage],
      drag: Boolean(source && !storageDragging && !success) });
    if (source) {
      const src = source.querySelector("img")?.src;
      if (src && dragFood.src !== src) dragFood.src = src;
    }
    dragFood.hidden = !source || storageDragging || success;
  }

  function repairTarget() {
    return document.querySelector(".longscroll-current-region")
      || document.querySelector(".mainline-action.ready");
  }

  function lockedMergeTarget(state, savedGuide) {
    const candidates = [...document.querySelectorAll(".cell.locked-revealed")]
      .filter((cell) => cell.getAttribute("aria-label")?.startsWith(LOCKED_MERGE_ITEM_NAME));
    if (!candidates.length) return null;
    const savedTargetIndex = Number(savedGuide.lockedMergeTargetIndex);
    const savedTarget = candidates.find((cell) => Number(cell.dataset.index) === savedTargetIndex);
    if (savedTarget) return savedTarget;

    const generator = boardCellFor("gen_mill_01", state);
    const generatorRect = generator?.getBoundingClientRect();
    const target = generatorRect
      ? candidates.sort((left, right) => {
        const leftRect = left.getBoundingClientRect();
        const rightRect = right.getBoundingClientRect();
        const generatorX = generatorRect.left + generatorRect.width / 2;
        const generatorY = generatorRect.top + generatorRect.height / 2;
        const leftX = leftRect.left + leftRect.width / 2;
        const rightX = rightRect.left + rightRect.width / 2;
        const leftPriority = leftX < generatorX ? 0 : 1;
        const rightPriority = rightX < generatorX ? 0 : 1;
        if (leftPriority !== rightPriority) return leftPriority - rightPriority;
        const leftDistance = Math.hypot(leftX - generatorX, leftRect.top + leftRect.height / 2 - generatorY);
        const rightDistance = Math.hypot(rightX - generatorX, rightRect.top + rightRect.height / 2 - generatorY);
        return leftDistance - rightDistance;
      })[0]
      : candidates[0];
    updateGuideState({ lockedMergeTargetIndex: Number(target.dataset.index) });
    return target;
  }

  function showPostRepairBoardGuide(state) {
    showGuide({
      text: "点小石磨，继续备餐。",
      targets: [boardCellFor("gen_mill_01", state)],
      variant: POST_REPAIR_GUIDE_CLASS,
    });
  }

  function showFirstGeneratorMergeGuide(state, savedGuide) {
    if (savedGuide.generatorMergeDismissed || savedGuide.generatorMergeSeen
      || state.storyFlags?.generatorMergeLearned || Number(state.completedOrders) < 4) return false;
    // Existing upgraded boards do not need their onboarding replayed. Reward
    // copies still in the bag do not prove the player has learned to merge.
    if ((state.board ?? []).some(id => /^gen_.+_0[2-6]$/.test(id ?? ""))) return false;
    const groups = new Map();
    (state.board ?? []).forEach((id, index) => {
      if (!/^gen_.+_01$/.test(id ?? "")) return;
      const cell = document.querySelector(`.cell[data-index="${index}"]:not(.locked)`);
      if (!isVisible(cell)) return;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(cell);
    });
    for (const cells of groups.values()) {
      if (cells.length < 2) continue;
      showGuide({ text: "相同器具可以合成升级", targets: cells.slice(0, 2), drag: true, variant: GENERATOR_GUIDE_CLASS });
      return true;
    }
    // Do not direct the player to take a reward onto an already full board.
    if (boardIsFull(state)) return false;
    for (const [id, cells] of groups) {
      if (!(state.rewardItems ?? []).some(entry => entry.itemId === id && entry.quantity > 0)) continue;
      const name = cells[0].querySelector("img")?.alt || "同级器具";
      showGuide({ text: `从行囊取出${name}`, targets: [document.querySelector("#rewardBagBtn")], variant: GENERATOR_GUIDE_CLASS });
      return true;
    }
    return false;
  }

  function refresh() {
    if (!layer) createLayer();
    if (!layer) return;
    const startup = document.querySelector("#startupLoading");
    const app = document.querySelector("#app");
    const savedGuide = guideState();
    const repairPlayer = document.querySelector("#repairPlayerLayer");
    const feedback = document.querySelector("#customerGiftReceived");
    if (!app || document.hidden || (startup && !startup.hidden) || blockingDialogOpen()
      || (feedback && !feedback.hidden) || (repairPlayer && !repairPlayer.hidden)) {
      hideGuide();
      clearMaterialBagHint();
      return;
    }

    const state = gameState();
    let tutorialStep = Number.isInteger(state.tutorialStep) ? state.tutorialStep : 0;
    // A player can merge the first bread again before serving it.
    if (tutorialStep === 2 && !state.board?.includes("hubing_02_lubing")) tutorialStep = 1;
    const page = app.dataset.page || "inn";
    const context = materialContext();
    if (document.querySelector("#bagModal")?.open) {
      hideGuide();
      showMaterialBagHint(context, savedGuide, state);
      return;
    }
    clearMaterialBagHint();
    if (page === "board" && storageSuccessUntil > Date.now()) {
      showStorageLesson({ success: true });
      return;
    }
    if (storageLessonActive) {
      window.dispatchEvent(new Event("silkroad:storage-guide-request"));
      if (page !== "board" || !boardIsFull(state) || (!storageContext?.canStore && !storageContext?.lockedMerge)) {
        storageLessonActive = false;
        storageDragging = false;
        hideGuide();
        return;
      }
      showStorageLesson();
      return;
    }
    if (generatorDragging) { hideGuide(); return; }
    const opening = window.openingMillPair?.();
    if (opening && page === "board") {
      // Do not let the later optional material hint take over after a skip.
      hideGuide();
      if (savedGuide.dismissed || savedGuide.coreHintsRetired || savedGuide.completed) return;
      const targets = [opening.from, opening.to].map(index => document.querySelector(`.cell[data-index="${index}"]`));
      if (!targets.every(isVisible)) return;
      const text = ["", "把两份磨坊材料拖到一起。", "和沙里的材料合起来。", "再合一次，装好小石磨。"][opening.stage];
      showOpeningGuide({ text, targets, drag: true });
      return;
    }
    if (page === "board" && showFirstMaterialGuide(context, savedGuide, state)) return;
    if (materialFeedbackUntil > performance.now()) { hideGuide(); return; }
    if (page === "board" && showFirstGeneratorMergeGuide(state, savedGuide)) return;
    hideGuide();
    card.style.top = "";
    card.style.bottom = "";
    layer.querySelector(".new-player-guide-skip").setAttribute("aria-label", "跳过新手引导");
    // Contextual storage help must never rewind the player's core onboarding.
    if (savedGuide.dismissed || savedGuide.coreHintsRetired) return;

    if (savedGuide.completed) {
      hideGuide();
      return;
    }

    // Players may continue cooking without taking the optional codex detour.
    // A completed first repair is stronger progress than that old menu hint.
    if (state.renovationChoices?.[FIRST_REPAIR_ID] && tutorialStep < 5) {
      retireCoreGuide({ completed: true, coreHintsRetired: true });
      hideGuide();
      return;
    }

    if (tutorialStep <= 3 && page === "inn") {
      const returnCopy = [
        "点右下角，进入后厨。",
        "返回后厨，合成炉饼。",
        "返回后厨，交付炉饼。",
        "返回后厨，查看食鉴。",
      ];
      showGuide({
        text: returnCopy[tutorialStep],
        targets: [document.querySelector("#innKitchenBtn")],
      });
      return;
    }

    if (tutorialStep === 0 && page === "board") {
      showOpeningGuide({
        text: "点小石磨，取一份麦面剂。",
        targets: [boardCellFor("gen_mill_01", state)],
      });
      return;
    }

    if (tutorialStep === 1 && page === "board") {
      const dough = doughCells(state);
      const lockedTarget = lockedMergeTarget(state, savedGuide);
      if (!dough.length) {
        showOpeningGuide({
          text: "再点小石磨，取一份麦面剂。",
          targets: [boardCellFor("gen_mill_01", state)],
        });
      } else if (lockedTarget) {
        showOpeningGuide({
          text: "拖到发亮的同级食物上。",
          targets: [dough[0], lockedTarget],
          drag: true,
        });
      } else if (dough.length >= 2) {
        showOpeningGuide({ text: "把两份麦面剂拖到一起。", targets: [dough[0], dough[1]], drag: true });
      } else {
        showOpeningGuide({ text: "再点小石磨，取一份麦面剂。", targets: [boardCellFor("gen_mill_01", state)] });
      }
      return;
    }

    if (tutorialStep === 2 && page === "board") {
      const order = [...document.querySelectorAll(".order-card.ready")]
        .find((card) => card.getAttribute("aria-label")?.includes("沙州驿卒"));
      showOpeningGuide({
        text: "点「交付」，送出炉饼。",
        targets: [order?.querySelector(".deliver-btn") || order],
      });
      return;
    }

    if (tutorialStep === 3 && page === "board") {
      showGuide({
        text: "点卷轴，打开食鉴。",
        targets: [document.querySelector("#boardCodexBtn")],
      });
      return;
    }

    if (tutorialStep === 4) {
      if (page === "inn") {
        showGuide({
          text: "返回后厨，查看食鉴。",
          targets: [document.querySelector("#innKitchenBtn")],
        });
        return;
      }
      showGuide({
        text: "打开食鉴，点高亮的食物。",
        targets: [document.querySelector("#boardCodexBtn")],
      });
      return;
    }

    if (tutorialStep < 5) {
      hideGuide();
      return;
    }

    const repairs = state.renovationChoices || {};
    if (repairs[FIRST_REPAIR_ID]) {
      if (page === "inn") {
        showGuide({
          text: "点右下角，返回后厨。",
          targets: [document.querySelector("#innKitchenBtn")],
        });
        return;
      }
      showPostRepairBoardGuide(state);
      return;
    }
    const firstRepairParts = Array.isArray(state.repairProgress?.[FIRST_REPAIR_ID]?.completedParts)
      ? state.repairProgress[FIRST_REPAIR_ID].completedParts
      : [];
    if (firstRepairParts.length > 0) {
      if (page === "inn") {
        showGuide({
          text: "点右下角，返回后厨。",
          targets: [document.querySelector("#innKitchenBtn")],
        });
        return;
      }
      showPostRepairBoardGuide(state);
      return;
    }
    const firstOrderDone = Array.isArray(state.completedOrderIds) && state.completedOrderIds.includes(FIRST_ORDER_ID);
    if (!firstOrderDone) {
      hideGuide();
      return;
    }

    if (page === "board") {
      showGuide({
        text: "铜钱够了，返回客栈修缮。",
        targets: [document.querySelector("#stationHudBtn") || document.querySelector("#repairSideBtn")],
      });
      return;
    }

    showGuide({
      text: "点发亮处，开始修缮。",
      targets: [repairTarget()],
    });
  }

  function scheduleRefresh(delay = 40) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, delay);
  }

  function bindRefreshSignals() {
    const observer = new MutationObserver(() => scheduleRefresh());
    document.addEventListener("click", (event) => {
      scheduleRefresh(100);
    }, true);
    window.addEventListener("silkroad:storage-guide-context", (event) => {
      storageContext = event.detail;
    });
    window.addEventListener("silkroad:board-full-attempt", (event) => {
      storageContext = event.detail;
      if (storageContext?.lockedMerge && guideState().boardMergeHintSeen) return;
      if (guideState().boardStorageSeen && !storageContext?.lockedMerge) return;
      if (!storageContext?.lockedMerge && (!storageContext?.canStore || !storageContext.storable.length)) return;
      event.preventDefault();
      storageLessonActive = true;
      storageDragging = false;
      storageSourceIndex = null;
      updateGuideState({ coreHintsRetired: true });
      scheduleRefresh(0);
    });
    window.addEventListener("silkroad:board-item-press", (event) => {
      if (layer?.classList.contains(GENERATOR_GUIDE_CLASS) || layer?.classList.contains(MATERIAL_GUIDE_CLASS)) {
        generatorDragging = true;
        materialDemoActive = false;
        hideGuide();
      }
      if (layer?.classList.contains(POST_REPAIR_GUIDE_CLASS)
        && event.detail.itemId?.startsWith("gen_mill_")) {
        retireCoreGuide({ completed: true, postRepairGeneratorSeen: true });
        hideGuide();
        return;
      }
      if (!storageLessonActive || event.detail.locked
        || !storageContext?.storable.includes(event.detail.index)) return;
      storageDragging = true;
      // Stop the demo immediately, before the real drag ghost is created.
      if (pointer) pointer.hidden = true;
      refresh();
    });
    window.addEventListener("silkroad:board-item-release", () => {
      generatorDragging = false;
      storageDragging = false;
      scheduleRefresh(100);
    });
    window.addEventListener("silkroad:generator-merged", () => {
      generatorDragging = false;
      updateGuideState({ generatorMergeSeen: true });
      hideGuide();
      scheduleRefresh(0);
    });
    window.addEventListener("silkroad:material-merged", event => {
      materialDemoActive = false;
      hideGuide();
      if (event.detail.madeGenerator) {
        materialFeedbackUntil = performance.now() + 1100;
        setTimeout(() => scheduleRefresh(0), 1120);
      }
      scheduleRefresh(100);
    });
    window.addEventListener("silkroad:storage-deposit", () => {
      const wasActive = storageLessonActive;
      storageLessonActive = false;
      storageDragging = false;
      updateGuideState({ boardStorageSeen: true });
      if (wasActive) {
        storageSuccessUntil = Date.now() + 2400;
        setTimeout(() => { storageSuccessUntil = 0; scheduleRefresh(0); }, 2450);
      }
      scheduleRefresh(0);
    });
    document.querySelectorAll("dialog").forEach((dialog) => {
      dialog.addEventListener("close", () => scheduleRefresh(80));
      observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    });
    const app = document.querySelector("#app");
    const board = document.querySelector("#board");
    const orders = document.querySelector("#orders");
    const startup = document.querySelector("#startupLoading");
    const feedback = document.querySelector("#customerGiftReceived");
    if (app) observer.observe(app, { attributes: true, attributeFilter: ["class", "data-page"] });
    if (board) observer.observe(board, { childList: true });
    if (orders) observer.observe(orders, { childList: true });
    if (startup) observer.observe(startup, { attributes: true, attributeFilter: ["hidden", "class", "data-state"] });
    if (feedback) observer.observe(feedback, { attributes: true, attributeFilter: ["hidden"] });
    document.addEventListener("visibilitychange", () => scheduleRefresh(0));
    window.addEventListener("resize", () => scheduleRefresh());
  }

  function initialize() {
    createLayer();
    bindRefreshSignals();
    scheduleRefresh(80);
    setTimeout(() => scheduleRefresh(), 1200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
