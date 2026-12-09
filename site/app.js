import { renderRecommendations } from "./recommendations.js";
import { showPostcard } from "./postcard.js";
import {
  production, moments, tiers, seats, seatById, sessions, getAvailability,
  rubles, remaining, seatTitle, frameUrl, describeSeat,
} from "./data.js";

const get = id => document.getElementById(id);
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const query = new URLSearchParams(location.search);
const frameOnly = query.get("no3d") === "1";
let overrideMotion = query.get("flight") === "1";
try {
  overrideMotion ||= localStorage.getItem("doruma.flight") === "on";
} catch {
  // The explicit choice still works for the current page if storage is blocked.
}

function prefersStill() {
  return motion.matches && !overrideMotion;
}

function renderFlightPreference() {
  get("flight-preference").hidden = !motion.matches || frameOnly;
  get("flight-preference-label").textContent = overrideMotion
    ? "Заставка и 3D-перелёт включены для этого сайта"
    : "В системе включено сокращение движения";
  get("flight-opt-in").textContent = overrideMotion ? "Следовать настройке системы" : "Включить анимацию сайта";
}

function toggleFlight() {
  overrideMotion = !overrideMotion;
  try {
    localStorage.setItem("doruma.flight", overrideMotion ? "on" : "off");
  } catch {
    // The preference remains active for the current page.
  }
  if (query.has("flight")) {
    query.delete("flight");
    const search = query.toString();
    history.replaceState(null, "", location.pathname + (search ? "?" + search : "") + location.hash);
  }
  renderFlightPreference();
  const seat = seatById.get(state.selected);
  if (!seat || !available(seat.id)) return;
  closePreview();
  void openPreview(seat);
}

const state = {
  session: sessions[0],
  selected: null,
  mapMode: "map",
  moment: "entrance",
  pins: [],
  compareSeat: null,
  preview: null,
  confirmation: null,
  ticket: null,
};

let dialogOpener;
let sending = false;
let pendingMessage;
const watchedMoments = new Map();
const watchKey = (session, seatId) => `${session.id}/${seatId}`;

function rememberComparisonMoment() {
  if (get("compare").hidden) return;
  for (const card of get("compare-grid").querySelectorAll("[data-compare-id]")) {
    if (card.getClientRects().length) {
      watchedMoments.set(watchKey(state.session, card.dataset.compareId), state.moment);
    }
  }
}

function describe(seat, moment = state.moment) {
  return describeSeat(seat, moment);
}

function showAt(target) {
  const section = target.closest("section") || target;
  target.focus({ preventScroll: true });
  section.scrollIntoView({ behavior: motion.matches ? "instant" : "smooth", block: "start" });
}

function notify(message) {
  get("live-update").textContent = message;
}

function available(id) {
  return seatById.has(id) && !state.session.occupied.has(id);
}

function renderSchedule() {
  const first = sessions.find(session => getAvailability(session).length);
  get("next-show").textContent = `${first.shortDate} · ${first.time}`;
  get("schedule-period").textContent = "Декабрь 2026";
  get("show-list").innerHTML = sessions.map(session => {
    const free = getAvailability(session);
    const from = free.length ? `от ${rubles(Math.min(...free.map(seat => seat.price)))}` : "—";
    return `
      <article class="show-row">
        <time class="show-date" datetime="${session.datetime}"><span class="show-day">${session.day}</span><span class="show-month">декабря<br><small>${session.weekday}</small></span></time>
        <span class="show-time">${session.time}</span>
        <strong class="show-title">${production.title}</strong>
        <span class="show-price">${from}</span>
        <span class="show-status${free.length < 10 && free.length ? " low" : ""}">${remaining(free.length)}</span>
        <div class="show-actions"><button type="button" class="button button-outline" data-session="${session.id}"
          aria-label="${session.shortDate}, ${session.time}. ${free.length ? "Выбрать места" : "Мест нет"}" ${free.length ? "" : "disabled"}>
          ${free.length ? "Выбрать места" : "Мест нет"}</button></div>
      </article>`;
  }).join("");
  get("session-select").innerHTML = sessions.map(session => `
    <option value="${session.id}">${session.shortDate} · ${session.time}</option>`).join("");
}

function seatButton(seat, display, focusedSeat = seat.id) {
  const free = available(seat.id);
  const selected = state.selected === seat.id;
  const marker = selected ? "✓" : free ? seat.number : "×";
  return `<button type="button" class="${display === "list" ? "seat-list-row" : "seat"}" data-seat="${seat.id}" data-tier="${seat.tier}"
    ${display === "map" ? `tabindex="${seat.id === focusedSeat ? "0" : "-1"}"` : ""}
    aria-label="${seatTitle(seat)}, ${free ? rubles(seat.price) : "занято"}"
    aria-disabled="${!free}" aria-pressed="${selected}" title="${seatTitle(seat)} · ${free ? rubles(seat.price) : "занято"}">
    ${display === "list" ? `
      <span class="seat-marker" aria-hidden="true">${marker}</span><span>${seatTitle(seat)}</span>
      <span class="seat-list-tier">${tiers[seat.tier].name}</span><span class="seat-list-price">${free ? rubles(seat.price) : "Занято"}</span>`
      : `<span aria-hidden="true" class="seat-marker">${marker}</span>`}
  </button>`;
}

function renderMap({ keepFocus = false } = {}) {
  const activeSeat = document.activeElement?.dataset.seat;
  const hall = get("seat-map");
  const isList = state.mapMode === "list";
  get("mode-map").setAttribute("aria-pressed", String(!isList));
  get("mode-list").setAttribute("aria-pressed", String(isList));
  get("hall-availability").textContent = remaining(getAvailability(state.session).length);
  if (isList) {
    hall.innerHTML = `<div class="seat-list">${seats.map(seat => seatButton(seat, "list")).join("")}</div>`;
  } else {
    const focusedSeat = (keepFocus && activeSeat) || state.selected
      || seats.find(seat => available(seat.id))?.id || seats[0].id;
    hall.innerHTML = `
      <div class="stage-label">Сцена</div>
      <div class="map-grid" role="group" aria-label="Шесть рядов по восемь кресел. Для перехода между креслами используйте клавиши со стрелками.">
        ${Array.from({ length: 6 }, (_, index) => {
          const row = seats.slice(index * 8, index * 8 + 8);
          return `<div class="map-row">
            <span class="row-label" title="Ряд ${index + 1}">${index + 1}</span>
            ${row.slice(0, 3).map(seat => seatButton(seat, "map", focusedSeat)).join("")}
            <span class="runway" aria-hidden="true"></span>
            ${row.slice(3).map(seat => seatButton(seat, "map", focusedSeat)).join("")}
          </div>`;
        }).join("")}
        <div class="runway-label">Сценический настил</div>
      </div>`;
  }
  get("legend").innerHTML = `
    ${Object.entries(tiers).map(([id, tier]) => `<span><i class="legend-mark legend-dot" data-tier="${id}" aria-hidden="true"></i>${tier.name} · ${rubles(tier.price)}</span>`).join("")}
    <span><i class="legend-mark legend-dot legend-occupied" aria-hidden="true">×</i>Занято</span>
    <span><i class="legend-mark legend-dot legend-selected" aria-hidden="true">✓</i>Выбрано</span>`;
  renderRecommendations(state.session);
  if (keepFocus && activeSeat) hall.querySelector(`[data-seat="${activeSeat}"]`)?.focus({ preventScroll: true });
}

function compareButton() {
  if (!state.pins.length) return "";
  return `<button type="button" class="button button-outline compare-trigger" data-open-compare>Сравнение · ${state.pins.length}/2</button>`;
}

function renderCard() {
  const card = get("seat-card");
  const seat = seatById.get(state.selected);
  if (!seat) {
    card.innerHTML = `
      <p class="section-kicker">Ваше место</p>
      <h3 class="seat-title">${getAvailability(state.session).length ? "Выберите свободное кресло" : "Все места заняты"}</h3>
      <p class="seat-description">${getAvailability(state.session).length
        ? "Посмотрите на сцену с выбранного места или закрепите два кресла для сравнения."
        : "В афише есть другие сеансы спектакля."}</p>
      ${compareButton()}`;
    return;
  }
  card.innerHTML = `
    <p class="section-kicker">${state.session.shortDate} · ${state.session.time}</p>
    <h3 class="seat-title" id="seat-card-title" tabindex="-1">${seatTitle(seat)}</h3>
    <p class="seat-price">${rubles(seat.price)} <span>${tiers[seat.tier].name}</span></p>
    <p class="seat-description" id="card-description">${describe(seat, "screen")}</p>
    <div class="seat-actions">
      <button type="button" class="button button-outline" data-book="${seat.id}">Выбрать это место</button>
      ${compareButton()}
      <button type="button" class="seat-question" id="seat-question">Задать вопрос о месте</button>
    </div>`;
}

function syncCardCompare() {
  const card = get("seat-card");
  const link = get("seat-question");
  if (!link) {
    renderCard();
    return;
  }
  card.querySelector("[data-open-compare]")?.remove();
  link.insertAdjacentHTML("beforebegin", compareButton());
}

function setSession(id, { fromSchedule = false } = {}) {
  const session = sessions.find(entry => entry.id === id);
  if (!session) return;
  get("hall-notice").textContent = "";
  if (state.session.id !== id) {
    closePreview();
    hideComparison();
    const previousSeat = seatById.get(state.selected);
    state.session = session;
    const previouslyPinned = state.pins.length;
    state.pins = state.pins.filter(available);
    state.compareSeat = state.pins.includes(state.compareSeat) ? state.compareSeat : state.pins[0];
    const messages = [];
    if (previousSeat && !available(previousSeat.id)) {
      state.selected = null;
      messages.push(`${seatTitle(previousSeat)} на этом сеансе занято. Выберите другое место.`);
    }
    if (previouslyPinned !== state.pins.length) messages.push("Недоступные кресла убраны из сравнения.");
    get("hall-notice").textContent = messages.join(" ");
  }
  get("session-select").value = id;
  renderMap();
  renderCard();
  if (fromSchedule) showAt(get("hall-title"));
}

function selectSeat(id) {
  if (!available(id)) {
    notify("Место занято на этом сеансе.");
    return;
  }
  closePreview();
  hideComparison();
  state.selected = id;
  renderMap({ keepFocus: true });
  renderCard();
  const seat = seatById.get(id);
  notify(`${seatTitle(seat)}. ${rubles(seat.price)}.`);
  void openPreview(seat);
}

function momentButtons() {
  return moments.map(moment => `
    <button type="button" data-moment="${moment.id}" aria-pressed="${moment.id === state.moment}">${moment.name}</button>`).join("");
}

function configureFrame(image, seat, moment, whenMissing, whenLoaded = () => {}) {
  const label = moments.find(entry => entry.id === moment).name;
  image.alt = `«${label}». Вид из зала, ряд ${seat.row}, кресло ${seat.number}`;
  image.onerror = () => {
    image.hidden = true;
    whenMissing();
  };
  image.onload = () => {
    image.hidden = false;
    whenLoaded();
  };
  image.hidden = false;
  image.src = frameUrl(seat, moment);
}

function displayPreviewFrame(run) {
  run.imageMissing = false;
  const image = get("preview-image");
  const status = get("view-status");
  get("preview-description").textContent = describe(run.seat);
  const updateStatus = () => {
    if (state.preview !== run) return;
    if (run.viewer) status.textContent = "";
    else if (run.loading) status.textContent = "Загружаем вид";
    else status.textContent = run.imageMissing ? "Изображение недоступно" : run.fallbackLabel;
  };
  configureFrame(image, run.seat, state.moment, () => {
    run.imageMissing = true;
    updateStatus();
  }, () => {
    run.imageMissing = false;
    updateStatus();
  });
  updateStatus();
}

function syncPreviewActions() {
  if (!state.preview) return;
  const id = state.preview.seat.id;
  const pin = get("preview-pin");
  pin.textContent = state.pins.includes(id) ? "Убрать из сравнения" : "Сравнить";
  pin.setAttribute("aria-pressed", String(state.pins.includes(id)));
  const action = get("preview").querySelector("[data-open-compare]");
  action?.remove();
  get("preview-book").insertAdjacentHTML("afterend", compareButton());
}

function currentSeatButton(id) {
  return get("seat-map").querySelector(`[data-seat="${id}"]`);
}

async function openPreview(seat) {
  const map = get("seat-map");
  const frame = get("preview-frame");
  const run = { controller: new AbortController(), seat, viewer: null, returning: false };
  state.preview = run;
  const { signal } = run.controller;
  const reduced = prefersStill();
  const button = currentSeatButton(seat.id);
  button?.setAttribute("aria-busy", "true");
  notify("Загружаем вид из выбранного кресла.");

  get("preview-title").textContent = `${seatTitle(seat)} · ${rubles(seat.price)}`;
  get("preview-moments").innerHTML = momentButtons();
  get("preview-description").textContent = describe(seat);
  syncPreviewActions();

  function reveal() {
    frame.hidden = false;
    map.inert = true;
    get("legend").hidden = true;
  }

  function arrive() {
    if (signal.aborted || run.returning) return;
    watchedMoments.set(watchKey(state.session, seat.id), state.moment);
    get("flight-back").hidden = true;
    get("preview").hidden = false;
    get("preview-title").focus({ preventScroll: true });
    notify(`Открылся вид. ${seatTitle(seat)}.`);
  }

  function fallback(label = "3D недоступно · Постановочный кадр") {
    if (signal.aborted) return;
    if (run.returning) {
      closePreview({ restoreFocus: true });
      return;
    }
    run.viewer?.dispose();
    run.viewer = null;
    run.fallbackLabel = label;
    reveal();
    frame.classList.remove("is-live");
    displayPreviewFrame(run);
    arrive();
  }

  if (frameOnly) {
    button?.removeAttribute("aria-busy");
    fallback("Режим без 3D · Постановочный кадр");
    return;
  }
  if (reduced) fallback("Сокращение движения · Постановочный кадр");
  frame.addEventListener("seat-view-lost", () => fallback(), { signal });
  try {
    const { openSeatView } = await import("./viewer.js");
    const viewer = await openSeatView({
      container: frame, map, seat, moment: state.moment, signal, reducedMotion: reduced,
      onReady() {
        reveal();
        frame.classList.add("is-live");
        get("view-status").textContent = "";
        if (!reduced) {
          get("flight-back").hidden = false;
          get("flight-back").focus({ preventScroll: true });
        }
      },
      onArrive: arrive,
    });
    if (signal.aborted) return;
    run.viewer = viewer;
    viewer.setMoment(state.moment);
  } catch {
    fallback();
  } finally {
    button?.removeAttribute("aria-busy");
  }
}

function closePreview({ restoreFocus = false } = {}) {
  const run = state.preview;
  if (!run) return;
  state.preview = null;
  run.controller.abort();
  get("seat-map").inert = false;
  get("legend").hidden = false;
  get("preview").hidden = true;
  get("preview-frame").hidden = true;
  get("preview-frame").classList.remove("is-live");
  get("preview-image").hidden = true;
  get("view-status").textContent = "";
  get("flight-back").hidden = true;
  if (restoreFocus) currentSeatButton(run.seat.id)?.focus({ preventScroll: true });
}

function returnToMap() {
  const run = state.preview;
  if (!run || run.returning) return;
  if (!run.viewer || prefersStill()) {
    closePreview({ restoreFocus: true });
    return;
  }
  run.returning = true;
  get("flight-back").hidden = false;
  get("flight-back").focus({ preventScroll: true });
  get("preview").hidden = true;
  run.viewer.returnToOverview(() => {
    closePreview({ restoreFocus: true });
  });
}

function setMoment(id) {
  if (!moments.some(moment => moment.id === id)) return;
  state.moment = id;
  document.querySelectorAll("[data-moment]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.moment === id));
  });
  if (state.preview) {
    if (!get("preview").hidden) {
      watchedMoments.set(watchKey(state.session, state.preview.seat.id), id);
    }
    get("preview-description").textContent = describe(state.preview.seat);
    if (state.preview.viewer) state.preview.viewer.setMoment(id);
    else if (!get("preview-frame").hidden) displayPreviewFrame(state.preview);
  }
  if (!get("compare").hidden) {
    refreshCompareFrames();
    rememberComparisonMoment();
  }
}

function togglePin(id) {
  if (!available(id)) return;
  if (state.pins.includes(id)) {
    removePin(id);
    return;
  }
  if (state.pins.length === 2) {
    const existing = get("preview-pin").parentElement.querySelector("[data-open-compare]");
    if (existing) existing.focus();
    notify("Закреплены два кресла. Уберите одно из сравнения, чтобы добавить другое.");
    return;
  }
  state.pins.push(id);
  notify(`${seatTitle(seatById.get(id))} добавлено к сравнению. Закреплено ${state.pins.length} из 2.`);
  syncCardCompare();
  syncPreviewActions();
}

function refreshCompareFrames() {
  get("compare-grid").querySelectorAll(".compare-card[data-compare-id]").forEach(card => {
    const seat = seatById.get(card.dataset.compareId);
    const image = card.querySelector("img");
    const status = card.querySelector(".view-status");
    status.textContent = "";
    card.querySelector(".view-caption").textContent = describe(seat);
    configureFrame(image, seat, state.moment, () => {
      status.textContent = "Изображение недоступно";
    });
  });
}

function setCompareSeat(id) {
  state.compareSeat = id;
  get("compare-grid").querySelectorAll(".compare-card[data-compare-id]").forEach(card => {
    card.classList.toggle("is-active", card.dataset.compareId === id);
  });
  get("compare-tabs").querySelectorAll("button").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.compareTab === id));
  });
  rememberComparisonMoment();
}

function renderComparison() {
  const [first] = state.pins;
  const activeId = state.pins.includes(state.compareSeat) ? state.compareSeat : first;
  get("compare-moments").innerHTML = momentButtons();
  get("compare-tabs").hidden = state.pins.length < 2;
  get("compare-tabs").innerHTML = state.pins.map(id => `
    <button type="button" aria-pressed="false" data-compare-tab="${id}">${seatTitle(seatById.get(id))}</button>`).join("");
  get("compare-grid").innerHTML = (state.pins.length ? state.pins.map(id => {
    const seat = seatById.get(id);
    return `
      <article class="compare-card" data-compare-id="${id}">
        <div class="compare-card-head"><h3>${seatTitle(seat)}</h3><span>${rubles(seat.price)}</span></div>
        <figure class="seat-view">
          <div class="view-frame"><img class="fallback-frame" alt=""><p class="view-status" role="status"></p></div>
          <figcaption class="view-caption"></figcaption>
        </figure>
        <div class="view-actions">
          <button type="button" class="button button-primary" data-book="${id}">Выбрать это место</button>
          <button type="button" class="button button-outline" data-unpin="${id}" aria-label="Убрать из сравнения, ряд ${seat.row}, кресло ${seat.number}">Убрать</button>
        </div>
      </article>`;
  }).join("") : "") + (state.pins.length < 2 ? `
    <div class="compare-card compare-empty">
      <h3>${state.pins.length ? "Добавьте второе кресло" : "Закрепите кресло"}</h3>
      <p>Откройте вид из свободного кресла и добавьте его к сравнению.</p>
      <button type="button" class="button button-outline" data-compare-back>К схеме</button>
    </div>` : "");
  setCompareSeat(activeId);
  refreshCompareFrames();
}

function hideComparison() {
  get("compare").hidden = true;
}

function returnFromComparison() {
  hideComparison();
  showAt(get("seat-card-title") || get("hall-title"));
}

function openComparison() {
  if (!state.pins.length) return;
  closePreview();
  renderCard();
  renderComparison();
  get("compare").hidden = false;
  rememberComparisonMoment();
  showAt(get("compare-title"));
}

function removePin(id) {
  state.pins = state.pins.filter(entry => entry !== id);
  notify(`${seatTitle(seatById.get(id))} убрано из сравнения.`);
  syncCardCompare();
  syncPreviewActions();
  if (!get("compare").hidden) {
    renderComparison();
    get("compare-title").focus({ preventScroll: true });
  }
}

function openDialog(dialog, opener) {
  dialogOpener = opener;
  dialog.showModal();
}

function openConfirmation(id, opener) {
  if (!available(id)) return;
  const seat = seatById.get(id);
  const session = state.session;
  state.confirmation = { seat, session };
  get("confirm-details").innerHTML = `
    <h3>${production.title}</h3>
    <dl class="ticket-details">
      <div><dt>Сеанс</dt><dd>${session.date} · ${session.time}</dd></div>
      <div><dt>Место</dt><dd>${seatTitle(seat)}</dd></div>
      <div><dt>Цена</dt><dd>${rubles(seat.price)}</dd></div>
    </dl>`;
  openDialog(get("confirm-dialog"), opener);
  get("issue-ticket").focus();
}

function issueTicket() {
  const confirmation = state.confirmation;
  if (!confirmation || confirmation.session !== state.session || !available(confirmation.seat.id)) return;
  const { seat, session } = confirmation;
  state.ticket = confirmation;
  get("ticket-content").innerHTML = `
    <div class="ticket-main">
      <div class="ticket-outline" aria-hidden="true"><span>DORUMA</span><span>DORUMA</span><span>DORUMA</span></div>
      <p class="section-kicker">Демонстрационный билет</p>
      <h3>${production.title}</h3>
      <dl class="ticket-details">
        <div><dt>Дата</dt><dd>${session.date}</dd></div>
        <div><dt>Начало</dt><dd>${session.time}</dd></div>
        <div><dt>Ряд</dt><dd>${seat.row}</dd></div>
        <div><dt>Кресло</dt><dd>${seat.number}</dd></div>
        <div><dt>Цена</dt><dd>${rubles(seat.price)}</dd></div>
      </dl>
    </div>
    <div class="ticket-stub"><span>DORUMA</span><strong>${String(seat.number).padStart(2, "0")}</strong><span>Ряд ${seat.row}</span></div>`;
  get("ticket").hidden = false;
  dialogOpener = null;
  get("confirm-dialog").close();
  showAt(get("ticket-title"));
}

const question = get("question-form");

function clearQuestionContext() {
  for (const field of ["play", "session", "row", "seat"]) question.elements.namedItem(field).value = "";
  get("question-context").hidden = true;
  get("clear-context").hidden = true;
}

function openQuestion(opener, placement) {
  if (sending) return;
  clearQuestionContext();
  get("question-title").textContent = placement ? "Вопрос о месте" : "Написать нам";
  if (placement) {
    question.elements.play.value = production.title;
    question.elements.session.value = `${placement.session.date} · ${placement.session.time}`;
    question.elements.row.value = placement.seat.row;
    question.elements.seat.value = placement.seat.number;
    get("question-context").hidden = false;
    get("clear-context").hidden = false;
  }
  get("form-status").textContent = "";
  openDialog(get("question-dialog"), opener);
  question.elements.message.focus();
}

function updateMessageCounter() {
  get("message-counter").textContent = `${question.elements.message.value.length} / 1500`;
}

async function sendQuestion(event) {
  event.preventDefault();
  if (sending) return;
  const data = Object.fromEntries([...new FormData(question)].map(([key, value]) => [key, value.trim()]));
  const status = get("form-status");
  data.consent = question.elements.consent.checked;
  if (!question.checkValidity()) {
    question.reportValidity();
    return;
  }
  if (data.name.length < 2) {
    status.textContent = "Введите имя (не менее 2 символов).";
    question.elements.name.focus();
    return;
  }
  if (data.phone && !/^[0-9+() -]{7,25}$/.test(data.phone)) {
    status.textContent = "Проверьте формат телефона.";
    question.elements.phone.focus();
    return;
  }
  if (data.message.length < 10) {
    status.textContent = "Напишите сообщение не короче 10 символов.";
    question.elements.message.focus();
    return;
  }
  const payload = JSON.stringify(data);
  if (pendingMessage?.payload !== payload) pendingMessage = { payload, id: crypto.randomUUID() };
  const submit = question.querySelector('[type="submit"]');
  sending = true;
  submit.disabled = true;
  status.textContent = "Отправляем сообщение…";
  try {
    const contactEndpoint = ["https://alexsandrachikurova.github.io", "https://chikurovadaria.github.io"].includes(location.origin)
      ? "https://doryma.vercel.app/api/contact"
      : "/api/contact";
    const response = await fetch(contactEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": pendingMessage.id },
      body: payload,
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) {
      status.textContent = (typeof result?.error === "string" ? result.error : "Не удалось отправить сообщение.") + " Текст сохранён в форме.";
      return;
    }
    question.elements.message.value = "";
    pendingMessage = undefined;
    question.elements.consent.checked = false;
    updateMessageCounter();
    status.textContent = "Сообщение принято к отправке. Спасибо за обращение!";
  } catch {
    status.textContent = "Не удалось подтвердить отправку. Текст сохранён в форме, попробуйте ещё раз.";
  } finally {
    sending = false;
    submit.disabled = false;
  }
}

question.elements.message.addEventListener("input", updateMessageCounter);

document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { dataset, id } = button;
  if (dataset.session) setSession(dataset.session, { fromSchedule: true });
  if (dataset.seat) selectSeat(dataset.seat);
  if (dataset.moment) setMoment(dataset.moment);
  if (dataset.openCompare !== undefined) openComparison();
  if (dataset.compareTab) setCompareSeat(dataset.compareTab);
  if (dataset.unpin) removePin(dataset.unpin);
  if (dataset.book) openConfirmation(dataset.book, button);
  if (dataset.closeDialog) get(dataset.closeDialog).close();
  if (dataset.compareBack !== undefined || id === "compare-back") returnFromComparison();

  if (id === "mode-map" || id === "mode-list") {
    closePreview();
    state.mapMode = id === "mode-map" ? "map" : "list";
    renderMap();
  }
  if (id === "back-to-map" || id === "flight-back") returnToMap();
  if (id === "preview-pin" && state.preview) togglePin(state.preview.seat.id);
  if (id === "preview-book" && state.preview) openConfirmation(state.preview.seat.id, button);
  if (id === "issue-ticket") issueTicket();
  if (id === "print-ticket") window.print();
  if (id === "open-postcard" && state.ticket) {
    const { seat, session } = state.ticket;
    openDialog(get("postcard-dialog"), button);
    showPostcard({ seat, session }, watchedMoments.get(watchKey(session, seat.id)) ?? "entrance");
  }
  if (id === "seat-question") openQuestion(button, { seat: seatById.get(state.selected), session: state.session });
  if (id === "footer-question") openQuestion(button);
  if (id === "preview-question" && state.preview) openQuestion(button, { seat: state.preview.seat, session: state.session });
  if (id === "clear-context") { clearQuestionContext(); question.elements.message.focus(); }
});

get("seat-map").addEventListener("keydown", event => {
  const seat = seatById.get(event.target.dataset.seat);
  if (!seat || state.mapMode !== "map") return;
  const offsets = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  const offset = offsets[event.key];
  if (!offset) return;
  const id = `r${seat.row + offset[0]}s${seat.number + offset[1]}`;
  const button = get("seat-map").querySelector(`[data-seat="${id}"]`);
  if (button) {
    event.preventDefault();
    get("seat-map").querySelector('[data-seat][tabindex="0"]')?.setAttribute("tabindex", "-1");
    button.tabIndex = 0;
    button.focus({ preventScroll: true });
  }
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
    if (state.preview) returnToMap();
    else if (!get("compare").hidden) returnFromComparison();
  }
});

document.querySelectorAll("dialog").forEach(dialog => {
  dialog.addEventListener("close", () => {
    dialogOpener?.focus({ preventScroll: true });
    dialogOpener = null;
  });
});

get("flight-opt-in").addEventListener("click", toggleFlight);
motion.addEventListener("change", renderFlightPreference);
renderFlightPreference();

question.addEventListener("submit", sendQuestion);
get("session-select").addEventListener("change", event => setSession(event.target.value));

renderSchedule();
renderMap();
renderCard();
document.documentElement.dataset.interfaceReady = "";
