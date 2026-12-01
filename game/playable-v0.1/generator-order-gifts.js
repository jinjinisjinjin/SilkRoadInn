/* Earned equipment waits with its customer until explicitly opened. Existing
 * claimedGeneratorProgressRewards remain paid receipts, never new gifts. */
function generatorGiftDefinition(categoryId, milestone) {
  const level = Number(milestone.rewardGeneratorLevel) || Math.max(1, milestone.targetLevel - 1);
  return {
    rewardId: generatorProgressRewardId(categoryId, milestone.targetLevel),
    categoryId, targetLevel: milestone.targetLevel, itemId: generatorItemId(categoryId, level),
  };
}

function generatorGiftFallbackOrder(categoryId) {
  const matches = id => generatorCategoriesForOrder(getOrder(id)).includes(categoryId);
  return [...state.completedOrderIds].reverse().find(matches)
    ?? state.visibleOrders.find(matches)
    ?? state.ordersConfig.orders.find(order => generatorCategoriesForOrder(order).includes(categoryId))?.id;
}

function normalizePendingGeneratorGifts(value) {
  const definitions = new Map(state.generatorConfig.categories.flatMap(category =>
    state.generatorConfig.duplicateRewardMilestones.map(milestone => {
      const gift = generatorGiftDefinition(category.id, milestone);
      return [gift.rewardId, gift];
    })));
  const seen = new Set();
  return (Array.isArray(value) ? value : []).flatMap(entry => {
    const gift = definitions.get(entry?.rewardId);
    if (!gift || seen.has(gift.rewardId) || !byId.has(gift.itemId)) return [];
    seen.add(gift.rewardId);
    return [{ ...gift, orderId: getOrder(entry.orderId)?.id ?? null,
      position: Math.max(0, Math.min(20, Math.floor(Number(entry.position) || 0))) }];
  });
}

function waitingGeneratorGifts(orderId) {
  return (state.pendingGeneratorProgressGifts ?? []).filter(gift =>
    gift.orderId === orderId && !state.claimedGeneratorProgressRewards.includes(gift.rewardId));
}

function hasWaitingGeneratorGift(orderId) {
  return waitingGeneratorGifts(orderId).length > 0;
}

function previewGeneratorGifts(order) {
  if (!order || !state.visibleOrders.includes(order.id) || hasWaitingGeneratorGift(order.id)) return [];
  const categories = generatorCategoriesForOrder(order);
  const reserved = new Set((state.pendingGeneratorProgressGifts ?? []).map(gift => gift.rewardId));
  return state.generatorConfig.categories.flatMap(category => {
    if (!categories.includes(category.id) || !state.unlockedGeneratorCategories.includes(category.id)) return [];
    const count = (state.generatorLineOrderCounts[category.id] ?? 0) + 1;
    return state.generatorConfig.duplicateRewardMilestones.flatMap(milestone => {
      const gift = generatorGiftDefinition(category.id, milestone);
      if (state.claimedGeneratorProgressRewards.includes(gift.rewardId) || reserved.has(gift.rewardId)
        || count < milestone.lineOrders) return [];
      if (milestone.requiresMasteryOrder && category.masteryOrderId !== order.id
        && !state.completedOrderIds.includes(category.masteryOrderId)) return [];
      return [gift];
    });
  });
}

function customerGiftForOrder(orderId) {
  const regular = regularCustomerGiftForOrder(orderId);
  const waiting = waitingGeneratorGifts(orderId);
  const generators = waiting.length ? waiting : previewGeneratorGifts(getOrder(orderId));
  return regular || generators.length ? { regular, generators } : null;
}

function customerGiftTitle(gift) {
  return gift.generators.length ? (gift.regular ? "客人赠礼" : "器具礼匣") : "熟客回礼";
}

function customerGiftLabel(gift) {
  return [gift.regular && regularCustomerGiftLabel(gift.regular),
    gift.generators.length && `器具礼匣：${gift.generators.map(entry => byId.get(entry.itemId)?.name).join("、")}`]
    .filter(Boolean).join("；");
}

function customerGiftContents(gift) {
  if (!gift.generators.length) return regularCustomerGiftContents(gift.regular);
  const regularRewards = gift.regular ? regularCustomerGiftRewardIcons(gift.regular) : "";
  return `<div class="customer-gift-stage" aria-hidden="true">
    <h2 class="customer-gift-title">${customerGiftTitle(gift)}</h2>
    <img class="customer-gift-coffer" src="./assets/ui/order_gift_coffer_v1.png" alt="" />
    <div class="customer-gift-rewards">${regularRewards}${gift.generators.map(entry =>
      `<span class="customer-gift-generator"><img src="${itemAssetSrc(byId.get(entry.itemId))}" alt="" /><b>×1</b></span>`).join("")}</div>
  </div>`;
}

function openCustomerGiftPreview(orderId) {
  const gift = customerGiftForOrder(orderId);
  if (!gift) return;
  const modal = document.querySelector("#customerGiftModal");
  modal.setAttribute("aria-label", customerGiftLabel(gift));
  modal.querySelector(".customer-gift-content").innerHTML = customerGiftContents(gift);
  modal.showModal();
}

function collectCustomerGift(orderId) {
  const generators = waitingGeneratorGifts(orderId);
  if (!generators.length) return collectRegularCustomerGift(orderId);
  const regular = servedRegularCustomerGift()?.orderId === orderId ? regularCustomerGiftForOrder(orderId) : null;
  if (generators.some(gift => !byId.has(gift.itemId))) return false;
  const gift = { regular, generators };
  const position = guestPresentationPosition(orderId);
  if (regular && !grantRegularCustomerGift(regular.id)) return false;
  let onBoard = 0;
  for (const entry of generators) {
    const index = randomUnlockedEmptyIndex(entry.itemId);
    if (index < 0) grantRewardItem(entry.itemId);
    else {
      state.board[index] = entry.itemId;
      state.selectedIndex = index;
      state.pulseIndex = index;
      onBoard += 1;
    }
    state.claimedGeneratorProgressRewards.push(entry.rewardId);
  }
  const claimed = new Set(state.claimedGeneratorProgressRewards);
  state.pendingGeneratorProgressGifts = state.pendingGeneratorProgressGifts.filter(entry => !claimed.has(entry.rewardId));
  // Reward placement and receipts are saved in one transaction before motion.
  saveState();
  if (onBoard) clearPulseSoon();
  queueGuestDeparture(orderId, position, true);
  playSfx("click", { markSpecific: false });
  render();
  const destination = !onBoard ? "已收入行囊" : !regular && onBoard === generators.length ? "已放入案板" : "已领取";
  showCustomerGiftReceived(customerGiftContents(gift), customerGiftLabel(gift), destination, !onBoard);
  return true;
}
