/* Visual-only daily gift opening. Rewards and receipts are committed by
 * claimWeeklyCheckin before this module is called. No payout lives here. */
const WEEKLY_GIFT_PAPER = "./assets/ui/weekly_checkin_paper_parcel_v1.png";
const WEEKLY_GIFT_TWINE = `<svg class="weekly-gift-twine" viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
 <g class="cord-left"><path class="strand" d="M25 52 Q60 50 100 52"/><path class="strand-light" d="M25 51.5 Q60 49.5 100 51.5"/></g>
 <g class="cord-right"><path class="strand" d="M100 52 Q140 50 175 52"/><path class="strand-light" d="M100 51.5 Q140 49.5 175 51.5"/></g>
 <g class="cord-top"><path class="strand" d="M100 14 Q98 32 100 52"/><path class="strand-light" d="M99.5 14 Q97.5 32 99.5 52"/></g>
 <g class="cord-bottom"><path class="strand" d="M100 52 Q100 70 101 85"/><path class="strand-light" d="M99.5 52 Q99.5 70 100.5 85"/></g>
 <g class="bow-left"><path class="strand" d="M99 51 C88 47 75 30 84 29 C98 28 100 42 99 51 M98 54 Q91 64 84 72"/><path class="strand-light" d="M98 50 C88 46 77 32 84 30 C95 30 98 42 98 50"/></g>
 <g class="bow-right"><path class="strand" d="M101 51 C112 47 125 31 117 29 C105 28 102 42 101 51 M103 54 Q112 62 119 71"/><path class="strand-light" d="M102 50 C112 46 122 32 117 30 C107 30 104 42 102 50"/></g>
 <g class="seal"><circle cx="100" cy="52" r="7.7" fill="#b6673b" stroke="#8b4528" stroke-width="1"/><circle cx="100" cy="52" r="5.5" fill="none" stroke="#e0a471" stroke-width=".8"/><path d="M100 48 Q105 49 103 53 Q100 57 97 53 Q95 50 100 48 M100 50 Q103 51 100 54 Q97 53 100 50" fill="none" stroke="#8e4829" stroke-width=".7"/></g>
</svg>`;
let weeklyCheckinOpening = null;

function createWeeklyCheckinParcel(ready = false) {
  const parcel = document.createElement("div");
  parcel.className = `weekly-parcel${ready ? " is-ready" : ""}`;
  parcel.setAttribute("aria-hidden", "true");
  parcel.innerHTML = `<span class="weekly-parcel-art"><img class="weekly-parcel-image" src="${WEEKLY_GIFT_PAPER}" alt="" />`
    + ["top", "right", "bottom", "left"].map(side => `<img class="weekly-paper-piece weekly-paper-${side}" src="${WEEKLY_GIFT_PAPER}" alt="" />`).join("")
    + WEEKLY_GIFT_TWINE + "</span>";
  return parcel;
}

function captureWeeklyCheckinParcel(index) {
  if (!els.weeklyCheckinModal?.open || weeklyCheckinOpening) return null;
  const parcel = els.weeklyCheckinGrid.querySelector(`[data-checkin-day="${index}"] .weekly-parcel`);
  const image = parcel?.querySelector(".weekly-parcel-image");
  if (!image?.complete || !image.naturalWidth) return null;
  return { index, round: state.weeklyCheckinRound, parcel: parcel.cloneNode(true) };
}

function weeklyCheckinOpeningIsMounted() {
  const opening = weeklyCheckinOpening;
  if (!opening) return false;
  if (!opening.day.isConnected || !els.weeklyCheckinModal.open || document.hidden) {
    finishWeeklyCheckinOpening(opening, false);
    return false;
  }
  return true;
}

function finishWeeklyCheckinOpening(opening, renderAfter = true) {
  if (opening.done) return;
  opening.done = true;
  if (weeklyCheckinOpening === opening) weeklyCheckinOpening = null;
  els.weeklyCheckinModal.removeEventListener("close", opening.onClose);
  document.removeEventListener("visibilitychange", opening.onHide);
  opening.animations.forEach(animation => animation.cancel());
  opening.nodes.forEach(node => node.remove());
  opening.day.classList.remove("weekly-gift-opening", "weekly-gift-revealed");
  if (renderAfter) renderWeeklyCheckin();
}

async function weeklyGiftAnimate(opening, element, keyframes, duration, delay = 0) {
  if (opening.done) throw new Error("Opening cancelled");
  const animation = element.animate(keyframes, { duration, delay, easing: "cubic-bezier(.22,.7,.25,1)", fill: "forwards" });
  opening.animations.push(animation);
  await animation.finished;
  if (opening.done) throw new Error("Opening cancelled");
}

async function playWeeklyCheckinOpening(details) {
  if (!els.weeklyCheckinModal.open || document.hidden || state.weeklyCheckinRound !== details.round) return;
  const day = els.weeklyCheckinGrid.querySelector(`[data-checkin-day="${details.index}"]`);
  const reward = day?.querySelector(".weekly-checkin-reward-icons");
  if (!reward) return;
  const opening = { day, animations: [], nodes: [details.parcel], done: false };
  weeklyCheckinOpening = opening;
  opening.onClose = () => finishWeeklyCheckinOpening(opening);
  opening.onHide = () => { if (document.hidden) finishWeeklyCheckinOpening(opening); };
  els.weeklyCheckinModal.addEventListener("close", opening.onClose);
  document.addEventListener("visibilitychange", opening.onHide);
  day.classList.add("weekly-gift-opening");
  details.parcel.classList.remove("is-ready");
  day.append(details.parcel);
  els.weeklyCheckinClaim.disabled = true;
  els.weeklyCheckinClaim.textContent = "拆礼中";
  const art = details.parcel.querySelector(".weekly-parcel-art");
  try {
    if (matchMedia("(prefers-reduced-motion:reduce)").matches) {
      await weeklyGiftAnimate(opening, details.parcel, [{ opacity: 1 }, { opacity: 0 }], 120);
      return;
    }
    await weeklyGiftAnimate(opening, art, [{ transform: "scale(1)" }, { transform: "scale(1.08) translateY(-4px)" }], 140);
    await Promise.all(Object.entries({
      ".bow-left": "translate(-16px,-8px) rotate(-25deg)", ".bow-right": "translate(16px,-8px) rotate(25deg)",
      ".cord-left": "translateX(-32px)", ".cord-right": "translateX(32px)",
      ".cord-top": "translateY(-25px)", ".cord-bottom": "translateY(25px)",
      ".seal": "translateY(-12px) rotate(15deg) scale(1.15)",
    }).map(([selector, transform]) => weeklyGiftAnimate(opening, art.querySelector(selector), [{ opacity: 1, transform: "none" }, { opacity: 0, transform }], 220)));
    art.querySelector(".weekly-parcel-image").style.visibility = "hidden";
    const flaps = Object.entries({ top: "translateY(-32%) rotateX(65deg)", right: "translateX(35%) rotateY(65deg)", bottom: "translateY(35%) rotateX(-65deg)", left: "translateX(-35%) rotateY(-65deg)" })
      .map(([side, transform]) => weeklyGiftAnimate(opening, art.querySelector(".weekly-paper-" + side), [{ opacity: 1, transform: "none" }, { opacity: .9, offset: .55 }, { opacity: 0, transform }], 400));
    day.classList.add("weekly-gift-revealed");
    const glow = document.createElement("span"); glow.className = "weekly-gift-glow"; day.append(glow); opening.nodes.push(glow);
    void weeklyGiftAnimate(opening, glow, [{ opacity: 0 }, { opacity: 1, offset: .35 }, { opacity: .3 }], 650).catch(() => {});
    await Promise.all([...flaps, weeklyGiftAnimate(opening, reward, [{ opacity: 0, transform: "translateY(12px) scale(.45)" }, { opacity: 1, transform: "translateY(-9px) scale(1.1)", offset: .68 }, { opacity: 1, transform: "none" }], 500, 100)]);
    details.parcel.remove();
    // The inn has no permanent bag button. A brief bag symbol above the existing
    // footer is a visual destination, never a second claim or extra control.
    const destination = document.createElement("img"); destination.className = "weekly-gift-destination";
    destination.src = "./assets/ui/ui_bag_inventory.png"; destination.alt = ""; destination.setAttribute("aria-hidden", "true");
    els.weeklyCheckinModal.querySelector(".weekly-checkin-inner").append(destination); opening.nodes.push(destination);
    els.weeklyCheckinClaim.textContent = reward.querySelector(".is-direct-coin") ? "奖励已领取" : "已收入行囊";
    const target = destination.getBoundingClientRect();
    await Promise.all([...reward.querySelectorAll("img")].slice(0, 3).map((icon, index) => {
      const rect = icon.getBoundingClientRect();
      const flying = icon.cloneNode(); flying.className = "weekly-gift-flying"; flying.alt = ""; flying.setAttribute("aria-hidden", "true");
      Object.assign(flying.style, { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" });
      // The dialog is a top-layer element; append here instead of behind it.
      els.weeklyCheckinModal.append(flying); opening.nodes.push(flying);
      const currency = icon.closest(".is-direct-coin")
        ? [els.innCoins, els.coins].find(element => element?.getBoundingClientRect().width) : null;
      const landing = currency?.getBoundingClientRect() ?? target;
      const dx = landing.left + landing.width / 2 - (rect.left + rect.width / 2), dy = landing.top + landing.height / 2 - (rect.top + rect.height / 2);
      return weeklyGiftAnimate(opening, flying, [{ opacity: 1, transform: "none" }, { opacity: 1, transform: `translate(${dx * .4}px,${dy * .4 - 20}px) scale(.7)`, offset: .5 }, { opacity: 0, transform: `translate(${dx}px,${dy}px) scale(.15)` }], 450, index * 35);
    }));
  } catch (error) {
    if (!opening.done) console.warn("Daily gift presentation skipped", error);
  } finally {
    finishWeeklyCheckinOpening(opening);
  }
}
