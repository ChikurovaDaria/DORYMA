import { seating } from "./assets/stage/seating.js";

export const production = Object.freeze({
  title: "По ту сторону ширмы",
  duration: "70 минут",
  age: "16+",
});

export const moments = Object.freeze([
  { id: "entrance", name: "Выход" },
  { id: "screen", name: "У ширмы" },
  { id: "finale", name: "Финальный свет" },
]);

export const tiers = Object.freeze({
  aisle: { name: "У настила", price: 2400 },
  center: { name: "Центр", price: 2000 },
  side: { name: "Боковые", price: 1600 },
});

export const seats = seating.map(seat => {
  const tier = seat.nearAisle ? "aisle"
    : [5, 6].includes(seat.number) ? "center" : "side";
  return Object.freeze({ ...seat, tier, price: tiers[tier].price });
});

export const seatById = new Map(seats.map(seat => [seat.id, seat]));

const occupiedDec18 = [
  "r1s1", "r1s4", "r1s6", "r2s2", "r2s4", "r2s6", "r3s2", "r3s5",
  "r4s3", "r4s4", "r4s7", "r5s3", "r5s8", "r6s6",
];
const freeDec19 = ["r1s3", "r2s3", "r3s8", "r4s5", "r5s1", "r6s5"];
const occupiedDec20 = [
  "r1s2", "r1s3", "r1s7", "r2s4", "r2s5", "r2s8", "r3s1", "r3s3",
  "r3s7", "r4s4", "r4s5", "r4s7", "r5s3", "r5s8", "r6s3", "r6s4", "r6s5",
];

function createSession({ id, day, weekday, time, occupied }) {
  return Object.freeze({
    id, day, weekday, time,
    date: `${day} декабря 2026`,
    shortDate: `${day} декабря`,
    datetime: `2026-12-${day}T${time}:00+03:00`,
    occupied: new Set(occupied),
  });
}

export const sessions = [
  createSession({ id: "dec18", day: 18, weekday: "Пятница", time: "19:30", occupied: occupiedDec18 }),
  createSession({ id: "dec19", day: 19, weekday: "Суббота", time: "19:00", occupied: seats
    .filter(seat => !freeDec19.includes(seat.id)).map(seat => seat.id) }),
  createSession({ id: "dec20", day: 20, weekday: "Воскресенье", time: "18:00", occupied: occupiedDec20 }),
  createSession({ id: "dec22", day: 22, weekday: "Вторник", time: "19:30",
    occupied: seats.map(seat => seat.id) }),
];

export function getAvailability(session) {
  return seats.filter(seat => !session.occupied.has(seat.id));
}

const price = new Intl.NumberFormat("ru-RU");

export function rubles(value) {
  return `${price.format(value)} ₽`;
}

export function remaining(count) {
  const forms = new Intl.PluralRules("ru-RU");
  const noun = { one: "место", few: "места", many: "мест", other: "места" };
  return count ? `${count} ${noun[forms.select(count)]}` : "Мест нет";
}

export function seatTitle(seat) {
  return `Ряд ${seat.row} · Кресло ${seat.number}`;
}

export const stageRevision = "kimono-model-4";

export function frameUrl(seat, moment) {
  return `./assets/stage/frames/${seat.id}-${moment}.webp?v=${stageRevision}`;
}

export function describeSeat(seat, moment = "screen") {
  if (moment === "entrance" && seat.nearAisle) {
    return seat.row <= 2 ? "На выходе актёр проходит совсем рядом по настилу."
      : "Отсюда виден выход актёра на настил.";
  }
  if (moment === "finale") {
    return seat.screenBlocked
      ? "Ширма остаётся на переднем плане, а круг света виден за ней, справа."
      : "В финале круг света собирает внимание в глубине сцены.";
  }
  if (seat.screenBlocked) {
    return "Ширма закрывает часть действия. В момент «У ширмы» героиня скрывается за ней.";
  }
  if (seat.nearAisle) {
    return "Настил проходит рядом с креслом. В момент «У ширмы» хорошо видно героиню.";
  }
  if (seat.tier === "center") {
    return "Хорошо видно, как актёр движется от настила вглубь сцены, к ширме.";
  }
  return "Сцену видно под углом. Красные полотна и ширма расходятся по глубине.";
}

