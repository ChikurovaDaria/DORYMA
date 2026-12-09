import { frameUrl, moments, production } from "./data.js";

const dialog = document.getElementById("postcard-dialog");
const canvas = dialog.querySelector("canvas");
const controls = document.getElementById("postcard-moments");
const status = document.getElementById("postcard-status");
const download = document.getElementById("download-postcard");
const red = "#b32621";
let ticket;
let revision = 0;

controls.innerHTML = moments.map(({ id, name }) =>
  `<button type="button" aria-pressed="false" data-postcard-moment="${id}">${name}</button>`
).join("");

async function loadImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

function cover(context, image, x, y, width, height) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  context.drawImage(image, (image.naturalWidth - sourceWidth) / 2,
    (image.naturalHeight - sourceHeight) / 2, sourceWidth, sourceHeight, x, y, width, height);
}

function drawPostcard(frame, paper, seat, session, moment) {
  const context = canvas.getContext("2d");
  context.fillStyle = "#eee7da";
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (paper) {
    context.globalAlpha = 0.3;
    context.fillStyle = context.createPattern(paper, "repeat");
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalAlpha = 1;
  }
  context.fillStyle = red;
  context.fillRect(1015, 0, 65, 1350);
  context.font = "700 30px Golos, sans-serif";
  context.fillText("ОТКРЫТКА DORUMA", 68, 76);
  context.strokeStyle = red;
  context.lineWidth = 2;
  context.font = "700 170px Oswald, sans-serif";
  context.strokeText("DORUMA", 61, 242, 895);
  context.globalAlpha = 0.38;
  context.strokeText("DORUMA", 61, 326, 895);
  context.globalAlpha = 1;
  cover(context, frame, 68, 310, 887, 523);
  context.fillStyle = red;
  context.font = "700 25px Golos, sans-serif";
  context.fillText(moment.name.toLocaleUpperCase("ru"), 68, 888);
  context.fillStyle = "#241f1d";
  context.font = "700 130px Oswald, sans-serif";
  for (const [index, line] of ["ПО ТУ СТОРОНУ", "ШИРМЫ"].entries()) {
    context.fillText(line, 64, 1018 + index * 129, 891);
  }
  context.strokeStyle = "#241f1d";
  context.beginPath();
  context.moveTo(68, 1196);
  context.lineTo(955, 1196);
  context.stroke();
  context.font = "600 34px Golos, sans-serif";
  context.fillText(`${session.date} · ${session.time}`, 68, 1268);
  context.textAlign = "right";
  context.fillText(`Ряд ${seat.row} · Кресло ${seat.number}`, 955, 1268);
  context.textAlign = "left";
  canvas.setAttribute("aria-label", `Открытка DORUMA. ${production.title}. ${session.date}, ${session.time}. Ряд ${seat.row}, кресло ${seat.number}. ${moment.name}.`);
}

async function render(moment) {
  const job = ++revision;
  const { seat, session } = ticket;
  for (const button of controls.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.postcardMoment === moment.id));
  }
  download.disabled = true;
  canvas.hidden = canvas.dataset.seat !== seat.id;
  status.textContent = "Загружаем кадр";
  try {
    const [frame, paper] = await Promise.all([
      loadImage(frameUrl(seat, moment.id)),
      loadImage(new URL("./assets/paper-grain.webp", import.meta.url)).catch(() => null),
      document.fonts.load('700 130px Oswald', "ПО ТУ СТОРОНУ ШИРМЫ DORUMA").catch(() => []),
      document.fonts.load('700 30px Golos', "ОТКРЫТКА DORUMA").catch(() => []),
      document.fonts.load('600 34px Golos', "18 декабря · Ряд · Кресло").catch(() => []),
    ]);
    if (job !== revision) return;
    drawPostcard(frame, paper, seat, session, moment);
    canvas.dataset.seat = seat.id;
    canvas.dataset.moment = moment.id;
    canvas.hidden = false;
    status.textContent = "";
    download.disabled = false;
  } catch {
    if (job !== revision) return;
    canvas.hidden = true;
    delete canvas.dataset.moment;
    status.textContent = "Кадр недоступен. Выберите другой момент.";
  }
}

controls.addEventListener("click", event => {
  const momentId = event.target.closest("[data-postcard-moment]")?.dataset.postcardMoment;
  const moment = moments.find(({ id }) => id === momentId);
  if (moment && ticket) void render(moment);
});

dialog.addEventListener("close", () => { revision++; });

download.addEventListener("click", () => {
  const job = revision;
  const filename = `doruma-${canvas.dataset.seat}-${canvas.dataset.moment}.png`;
  download.disabled = true;
  canvas.toBlob(blob => {
    if (job !== revision) return;
    download.disabled = false;
    if (!blob) {
      status.textContent = "Не удалось создать PNG. Попробуйте ещё раз.";
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    status.textContent = "Открытка готова к скачиванию";
  }, "image/png");
});

export function showPostcard(data, momentId) {
  ticket = data;
  canvas.hidden = true;
  delete canvas.dataset.seat;
  delete canvas.dataset.moment;
  void render(moments.find(({ id }) => id === momentId) ?? moments[0]);
}
