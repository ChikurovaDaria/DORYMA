import { getAvailability, seatTitle } from "./data.js";

let layout;
let mode;
let activeSession;
let layoutRequest;

const panel = document.getElementById("audience-preferences");
const summary = document.getElementById("audience-results");
const hall = document.getElementById("seat-map");
const distance = ([x, , z], [otherX, , otherZ]) => Math.hypot(x - otherX, z - otherZ);

export function recommendSeats(data, session, preference) {
  const opening = data.moments.find(moment => moment.id === "entrance").actor;
  const screen = data.moments.find(moment => moment.id === "screen").actor;
  const finale = data.moments.find(moment => moment.id === "finale").actor;
  const layoutById = new Map(data.seats.map(seat => [seat.id, seat]));

  return getAvailability(session).map(seat => {
    const { position, target, path } = layoutById.get(seat.id);
    const runwayX = path[0][0];
    const distanceToRunway = Math.abs(position[0] - runwayX);
    const angle = Math.atan2(Math.abs(position[0] - target[0]), position[2] - target[2]);
    const proximity = .84 * distance(position, opening) + .11 * distance(position, screen)
      + .05 * distance(position, finale) + .48 * distanceToRunway;
    // The following seats have enough distance from the curtain and scenery to see
    // the set together. The side angle and occlusion are penalized independently.
    const perspective = 4.2 * angle + .27 * Math.abs(position[2] - 4.49)
      + (seat.screenBlocked ? 6 : 0);
    const scores = { close: proximity, wide: perspective, balanced: .66 * proximity + .8 * perspective };
    const positionText = distanceToRunway < 1 ? "Кресло у настила" : "Из этого кресла виден выход на настил";
    const viewText = seat.screenBlocked
      ? "в момент «У ширмы» фигура частично скрыта"
      : preference === "wide" && angle < .22
        ? "видны настил, ширма и световой круг"
        : "при появлении у ширмы героиню видно";
    const prefix = preference === "wide"
      ? (angle < .22 ? "Ракурс ближе к центру" : "Сцена видна под углом")
      : preference === "close" && distance(position, opening) < 3
        ? "Героиня выходит близко к этому креслу"
        : positionText;
    return { seat, score: scores[preference], reason: `${prefix}, ${viewText}.` };
  }).sort((a, b) => a.score - b.score || a.seat.row - b.seat.row || a.seat.number - b.seat.number)
    .slice(0, 3);
}

export function renderRecommendations(session) {
  activeSession = session;
  const recs = layout && mode ? recommendSeats(layout, session, mode) : [];
  const byId = new Map(recs.map(entry => [entry.seat.id, entry]));
  const listMode = document.getElementById("mode-list").getAttribute("aria-pressed") === "true";
  for (const button of hall.querySelectorAll("[data-seat]")) {
    if (!button.dataset.originalLabel) {
      button.dataset.originalLabel = button.getAttribute("aria-label");
      button.dataset.originalTitle = button.title;
    }
    const match = byId.get(button.dataset.seat);
    button.classList.toggle("seat-recommended", Boolean(match));
    button.querySelector(".seat-recommendation-note")?.remove();
    button.setAttribute("aria-label", match
      ? `${button.dataset.originalLabel}. Рекомендация. ${match.reason}`
      : button.dataset.originalLabel);
    button.title = match ? `${button.dataset.originalTitle}. ${match.reason}` : button.dataset.originalTitle;
    if (match && listMode) {
      const note = document.createElement("span");
      note.className = "seat-recommendation-note";
      note.textContent = `Рекомендуем · ${match.reason}`;
      button.append(note);
    }
  }
  if (listMode) {
    const list = hall.querySelector(".seat-list");
    const rank = new Map(recs.map(({ seat }, index) => [seat.id, index]));
    const ordered = [...list.children].sort((a, b) => {
      const first = rank.get(a.dataset.seat) ?? 3;
      const second = rank.get(b.dataset.seat) ?? 3;
      return first - second || a.dataset.seat.localeCompare(b.dataset.seat);
    });
    if (ordered.some((button, index) => button !== list.children[index])) list.append(...ordered);
  }
  summary.hidden = !mode;
  summary.replaceChildren();
  if (!mode) return;
  if (!layout) {
    summary.textContent = layoutRequest ? "Подбираем места…" : "Подбор сейчас недоступен. Выберите любое свободное кресло.";
    return;
  }
  if (!recs.length) {
    summary.textContent = "На этот сеанс свободных мест нет.";
    return;
  }
  const heading = document.createElement("p");
  heading.className = "audience-recommendation-label";
  heading.textContent = "Рекомендуем";
  summary.append(heading);
  const items = document.createElement("ul");
  for (const { seat, reason } of recs) {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = seatTitle(seat);
    item.append(name, document.createTextNode(` · ${reason}`));
    items.append(item);
  }
  summary.append(items);
}

panel.addEventListener("click", async event => {
  const button = event.target.closest("button[data-audience]");
  if (!button || !activeSession) return;
  mode = button.dataset.audience || undefined;
  for (const option of panel.querySelectorAll("[aria-pressed]")) {
    option.setAttribute("aria-pressed", String(Boolean(mode) && option.dataset.audience === mode));
  }
  panel.querySelector("[data-audience='']").disabled = !mode;
  if (mode && !layout) {
    layoutRequest ??= fetch(new URL("./assets/stage/layout.json", import.meta.url)).then(response => {
      if (!response.ok) throw new Error("Схема зала недоступна");
      return response.json();
    });
    renderRecommendations(activeSession);
    try {
      layout = await layoutRequest;
    } catch {
      layoutRequest = undefined;
    }
  }
  renderRecommendations(activeSession);
});
