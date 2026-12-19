/* Contextual gifts reuse the old pack IDs and receipts, so saved rewards keep
 * their value. Only the occasion and delivery change; order costs do not. */
function normalizeRegularCustomerGifts(value) {
  const assignment = value?.assignment;
  const valid = assignment && getOrder(assignment.orderId)
    && state.progressionConfig.orderProgressPacks.some(pack => pack.id === assignment.packId);
  return { version: 2, assignment: valid ? {
    packId: assignment.packId, orderId: assignment.orderId,
    ...(assignment.served === true ? { served: true, position: Math.max(0, Math.min(20, Math.floor(Number(assignment.position) || 0))) } : {}),
  } : null };
}

function servedRegularCustomerGift() {
  const assignment = state.regularCustomerGifts?.assignment;
  return assignment?.served && regularCustomerGiftForOrder(assignment.orderId) ? assignment : null;
}

function regularCustomerGiftForOrder(orderId) {
  const assignment = state.regularCustomerGifts?.assignment;
  if (assignment?.orderId !== orderId || state.claimedOrderProgressPacks.includes(assignment.packId)) return null;
  return state.progressionConfig.orderProgressPacks.find(pack => pack.id === assignment.packId) ?? null;
}

function regularCustomerGiftReady(pack) {
  const occasion = pack.occasion;
  if (!occasion || state.claimedOrderProgressPacks.includes(pack.id)) return false;
  if (occasion.afterOrderId && !state.completedOrderIds.includes(occasion.afterOrderId)) return false;
  if (occasion.afterRepairId && !isRepairCompleted(occasion.afterRepairId)) return false;
  // Materials must be useful now, rather than occupying the board before a
  // player has even opened the corresponding producer.
  return highestOwnedGeneratorLevel(pack.materialCategory) > 0;
}

function syncRegularCustomerGifts() {
  state.regularCustomerGifts ??= normalizeRegularCustomerGifts(null);
  const current = state.regularCustomerGifts.assignment;
  // A served guest waits for the player's tap, even after reload or a chapter
  // change. Its order is already paid; its gift has not been issued yet.
  if (servedRegularCustomerGift()) return false;
  if (current && regularCustomerGiftForOrder(current.orderId)
    && state.visibleOrders.includes(current.orderId)
    && orderDemandLinesUnlocked(getOrder(current.orderId))) return false;
  state.regularCustomerGifts.assignment = null;
  const pack = state.progressionConfig.orderProgressPacks.find(regularCustomerGiftReady);
  if (!pack) return current !== null;
  const servedGuests = new Set(state.completedOrderIds.map(id => getOrder(id)?.npcId).filter(Boolean));
  const candidates = state.visibleOrders.map(getOrder).filter(order => order
    && !order.stockOnly
    && !departingGuests.has(order.id)
    && !hasWaitingGeneratorGift(order.id)
    && servedGuests.has(order.npcId) && orderDemandLinesUnlocked(order));
  if (candidates.length) {
    // One promise at a time. Unfinished gifts survive chapter changes; no
    // refresh, new chapter, or temporarily unavailable guest discards a gift.
    const preferred = order => order.demand.some(demand => byId.get(demand.itemId)?.line === pack.occasion.preferredFoodLine);
    const order = [...candidates].sort((a, b) => Number(preferred(b)) - Number(preferred(a))
      || calculatedOrderCoinReward(a) - calculatedOrderCoinReward(b))[0];
    state.regularCustomerGifts.assignment = { packId: pack.id, orderId: order.id };
  }
  return JSON.stringify(current) !== JSON.stringify(state.regularCustomerGifts.assignment);
}

function grantRegularCustomerGift(packId) {
  if (state.claimedOrderProgressPacks.includes(packId)) return false;
  const pack = GIFT_PACKS[packId];
  if (!pack?.orderProgress) return false;
  const outputs = orderProgressGiftOutputs(pack);
  if (!outputs.length || outputs.some(id => !byId.has(id))) return false;
  // Keep the actual mergeable pieces, including denomination/merge bonuses.
  // The unbounded reward bag also works when every board/storage cell is full.
  outputs.forEach(id => grantRewardItem(id));
  state.claimedOrderProgressPacks.push(packId);
  if (state.regularCustomerGifts.assignment?.packId === packId) state.regularCustomerGifts.assignment = null;
  return true;
}

function migrateRegularCustomerGiftRewards() {
  // A previously claimed pack can still be unopened/on the board. Preserve it
  // as-is; never pay its contents a second time, even with an old partial save.
  const heldIds = new Set([
    ...state.giftPacks.filter(pack => pack.quantity > 0).map(pack => pack.id),
    ...Object.values(state.giftBoxStates).map(box => box.packId),
    ...Object.values(state.storedGiftBoxStates).map(box => box.packId),
  ]);
  for (const pack of state.progressionConfig.orderProgressPacks) {
    if (state.claimedOrderProgressPacks.includes(pack.id)) continue;
    if (heldIds.has(pack.id)) state.claimedOrderProgressPacks.push(pack.id);
    else if ((state.chapterOrderCounts[pack.chapter] ?? 0) >= pack.threshold) grantRegularCustomerGift(pack.id);
  }
}

function regularCustomerGiftLabel(pack) {
  const material = byId.get(mappedGiftMaterialId(GIFT_PACKS[pack.id]));
  return `熟客回礼：铜币棋子面值${pack.coinAmount}、红宝石棋子${pack.rubyQuantity ?? 1}枚、${material?.name ?? "材料"}×${pack.materialQuantity ?? 1}`;
}

function regularCustomerGiftRewardIcons(pack) {
  const material = byId.get(mappedGiftMaterialId(GIFT_PACKS[pack.id]));
  const ruby = byId.get("bonus_ruby_01");
  return `<span><img src="./assets/ui/ui_coin_copper.png" alt="" /><b>${pack.coinAmount}</b></span>
    <span><img src="${itemAssetSrc(ruby)}" alt="" /><b>${pack.rubyQuantity ?? 1}</b></span>
    <span class="customer-gift-material"><img src="${itemAssetSrc(material)}" alt="" /><b>×${pack.materialQuantity ?? 1}</b></span>`;
}

function regularCustomerGiftContents(pack) {
  return `<div class="customer-gift-stage" aria-hidden="true">
    <h2 class="customer-gift-title">熟客回礼</h2>
    <img class="customer-gift-coffer" src="./assets/ui/order_gift_coffer_v1.png" alt="" />
    <div class="customer-gift-rewards">${regularCustomerGiftRewardIcons(pack)}</div>
  </div>`;
}

function openRegularCustomerGiftPreview(orderId) {
  const pack = regularCustomerGiftForOrder(orderId);
  if (!pack) return;
  const modal = document.querySelector("#customerGiftModal");
  modal.setAttribute("aria-label", regularCustomerGiftLabel(pack));
  modal.querySelector(".customer-gift-content").innerHTML = regularCustomerGiftContents(pack);
  modal.showModal();
}

const departingGuests = new Map();

function guestPresentationPosition(orderId) {
  return Math.max(0, [...els.orders.children].findIndex(card => card.dataset.orderId === orderId));
}

function queueGuestDeparture(orderId, position, afterGift = false) {
  if (departingGuests.has(orderId)) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const delay = afterGift && !reduced ? 1050 : 0;
  const duration = reduced ? 120 : 900;
  const departure = { orderId, position, duration, withFood: !afterGift, startsAt: performance.now() + delay };
  departingGuests.set(orderId, departure);
  setTimeout(() => {
    if (departingGuests.get(orderId) !== departure) return;
    departingGuests.delete(orderId);
    if (syncRegularCustomerGifts()) saveState();
    renderOrders();
    if (!reduced) {
      els.orders.children[position]?.querySelector(".npc-avatar")?.animate(
        [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }],
        { duration: 280, easing: "ease-out" },
      );
    }
  }, delay + duration);
}

function surfaceAffordableOrder(entries) {
  if (state.innLevel < 2 || state.stamina > 12 || entries.length < 3 || entries[0].ready) return;
  const multipliers = availableProductionMultipliers();
  // Keep the early ten-bell window. At ×4, include the last three taps.
  if (state.stamina > 10 && !multipliers.includes(4)) return;
  // Plan only with visible stock and placed manual producers. Use one
  // multiplier per line and enough space for all their outputs to coexist.
  const rates = new Map();
  state.board.forEach((id, i) => {
    const item = byId.get(id);
    if (item?.type !== "manual_generator" || isBoardCellLocked(i)) return;
    rates.set(item.foodLineId, item.generator.staminaCost);
  });
  const spare = emptyCellCount();
  const index = entries.findIndex(({ orderId }) => {
    const order = getOrder(orderId);
    let energy = 0;
    let cells = 0;
    for (const line of new Set(order.demand.map(d => byId.get(d.itemId)?.line))) {
      if (!line) return false;
      const units = missingFoodUnits(order, line);
      if (!units) continue;
      if (!rates.has(line)) return false;
      energy += units * rates.get(line);
      if (energy > state.stamina) return false;
      let outputs = units;
      for (const multiplier of multipliers) {
        if (multiplier === 1) continue;
        const taps = missingFoodUnits(order, line, { outputLevel: productionOutputLevel(multiplier) });
        if (taps * multiplier === units) outputs = Math.min(outputs, taps);
      }
      cells += outputs;
      if (cells > spare) return false;
    }
    return true;
  });
  if (index > 1) entries.splice(1, 0, ...entries.splice(index, 1));
}

function orderPresentationEntries(browsingOrder = null) {
  const pending = servedRegularCustomerGift();
  const waiting = new Map();
  for (const gift of state.pendingGeneratorProgressGifts ?? []) {
    if (!state.claimedGeneratorProgressRewards.includes(gift.rewardId)) waiting.set(gift.orderId, gift);
  }
  if (pending) waiting.set(pending.orderId, pending);
  const entries = state.visibleOrders
    .filter(orderId => !waiting.has(orderId) && !departingGuests.has(orderId))
    .map((orderId, index) => ({ orderId, index, ready: canCompleteOrder(getOrder(orderId)) }))
    .sort((a, b) => Number(b.ready) - Number(a.ready) || a.index - b.index);
  if (browsingOrder?.length) {
    const rank = new Map(browsingOrder.map((id, i) => [id, i]));
    entries.sort((a, b) => (rank.get(a.orderId) ?? Infinity) - (rank.get(b.orderId) ?? Infinity));
  } else if (!waiting.size && !departingGuests.size) {
    surfaceAffordableOrder(entries);
  }
  const guests = [...departingGuests.values()].map(departure => ({ ...departure, departure, served: true }));
  for (const guest of waiting.values()) guests.push({ ...guest, served: true });
  guests.sort((a, b) => a.position - b.position).forEach(guest => {
    entries.splice(Math.min(guest.position, entries.length), 0, guest);
  });
  return entries;
}

function collectRegularCustomerGift(orderId) {
  const pending = servedRegularCustomerGift();
  if (!pending || pending.orderId !== orderId) return false;
  const pack = regularCustomerGiftForOrder(orderId);
  const position = guestPresentationPosition(orderId);
  if (!grantRegularCustomerGift(pack.id)) return false;
  // Persist the pieces and the receipt together before starting any animation.
  saveState();
  queueGuestDeparture(orderId, position, true);
  playSfx("click", { markSpecific: false });
  render();
  showRegularCustomerGiftReceived(pack);
  return true;
}

let regularCustomerGiftFeedbackTimer;
function showRegularCustomerGiftReceived(pack) {
  showCustomerGiftReceived(regularCustomerGiftContents(pack), regularCustomerGiftLabel(pack), "已收入行囊");
}

function showCustomerGiftReceived(contents, label, destination, flyToBag = true) {
  const feedback = document.querySelector("#customerGiftReceived");
  clearTimeout(regularCustomerGiftFeedbackTimer);
  feedback.innerHTML = contents + `<span class="customer-gift-destination">${destination}</span>`;
  feedback.setAttribute("aria-label", `${label}，${destination}`);
  // Rewards and the receipt have already been saved. This presentation never
  // owns focus, intercepts input, or asks the player to claim the gift again.
  feedback.hidden = false;
  feedback.getAnimations().forEach(animation => { animation.currentTime = 0; });
  const stage = feedback.querySelector(".customer-gift-stage");
  const bag = document.querySelector("#rewardBagBtn")?.getBoundingClientRect();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (flyToBag && bag && !reduced) {
    const rect = stage.getBoundingClientRect();
    const dx = bag.x + bag.width / 2 - (rect.x + rect.width / 2);
    const dy = bag.y + bag.height / 2 - (rect.y + rect.height / 2);
    stage.animate([
      { transform: "scale(.8)", opacity: 0, offset: 0 },
      { transform: "scale(1)", opacity: 1, offset: .16 },
      { transform: "scale(1)", opacity: 1, offset: .65 },
      { transform: `translate(${dx}px, ${dy}px) scale(.06)`, opacity: 0, offset: 1 },
    ], { duration: 1800, easing: "ease-in-out", fill: "both" });
  }
  regularCustomerGiftFeedbackTimer = setTimeout(() => {
    feedback.hidden = true;
    feedback.innerHTML = "";
  }, 1800);
}
