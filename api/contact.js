const limits = { name: 60, email: 120, phone: 25, play: 160, session: 100, row: 8, seat: 8, message: 1500, website: 200 };
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Vary": "Origin" };
const githubPagesOrigins = new Set([
  "https://alexsandrachikurova.github.io",
  "https://chikurovadaria.github.io",
]);
const isEmail = value => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value);

async function readForm(request) {
  const stream = request.body?.getReader();
  if (!stream) throw new Error("Missing body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, raw = "";
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16000) throw new Error("Body exceeds limit");
      raw += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await stream.cancel().catch(() => {});
    throw error;
  }
  const input = JSON.parse(raw + decoder.decode());
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid body");
  const data = {};
  for (const [field, max] of Object.entries(limits)) {
    const value = input[field] ?? "";
    if (typeof value !== "string" || value.trim().length > max) throw new Error("Invalid field");
    data[field] = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  }
  data.consent = input.consent === true;
  return data;
}

export default {
  async fetch(request) {
    const origin = request.headers.get("origin");
    const sameOrigin = new URL(request.url).origin;
    // Allow the public GitHub Pages interface to use this Vercel function.
    // The Resend secret and recipient always remain on the server.
    const fromGithubPages = githubPagesOrigins.has(origin);
    const responseHeaders = fromGithubPages
      ? { ...headers, "Access-Control-Allow-Origin": origin }
      : headers;
    const json = (data, status = 200) => Response.json(data, { status, headers: responseHeaders });
    if (origin && origin !== sameOrigin && !fromGithubPages) {
      return json({ error: "Запрос с другого сайта запрещён." }, 403);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: {
        ...responseHeaders,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Idempotency-Key",
        "Access-Control-Max-Age": "600",
      } });
    }
    if (request.method !== "POST") return json({ error: "Используйте POST-запрос." }, 405);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return json({ error: "Ожидается JSON." }, 415);

    let data;
    try {
      data = await readForm(request);
    } catch {
      return json({ error: "Некорректные данные формы." }, 400);
    }
    // Простая ловушка для ботов: заполненное скрытое поле не отправляется.
    if (data.website) return json({ ok: true });
    if (data.name.length < 2) return json({ error: "Имя должно содержать не менее 2 символов." }, 400);
    if (!isEmail(data.email)) return json({ error: "Проверьте адрес электронной почты." }, 400);
    if (data.phone && !/^[0-9+() -]{7,25}$/.test(data.phone)) return json({ error: "Проверьте формат телефона." }, 400);
    if (data.message.length < 10) return json({ error: "Сообщение должно содержать не менее 10 символов." }, 400);
    if (!data.consent) return json({ error: "Подтвердите согласие на передачу данных." }, 400);

    const requestId = request.headers.get("Idempotency-Key") ?? "";
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId)) {
      return json({ error: "Не удалось определить обращение. Обновите страницу." }, 400);
    }
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const recipient = process.env.FEEDBACK_TO_EMAIL?.trim();
    const sender = process.env.FEEDBACK_FROM_EMAIL?.trim() || "DORUMA <onboarding@resend.dev>";
    if (!apiKey || !recipient || !isEmail(recipient)) {
      console.error("Email configuration missing or invalid");
      return json({ error: "Сервис отправки пока не настроен." }, 503);
    }
    const text = [
      "Новое обращение с сайта DORUMA",
      "",
      `Имя: ${data.name}`,
      `Email: ${data.email}`,
      `Телефон: ${data.phone || "не указан"}`,
      ...(data.play || data.session || data.row || data.seat ? [
        "", "Информация о месте:",
        ...(data.play ? [`Спектакль: ${data.play}`] : []),
        ...(data.session ? [`Сеанс: ${data.session}`] : []),
        ...(data.row ? [`Ряд: ${data.row}`] : []),
        ...(data.seat ? [`Кресло: ${data.seat}`] : []),
      ] : []),
      "", "Сообщение:", data.message,
    ].join("\n");
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `doruma-feedback/${requestId}`,
        },
        body: JSON.stringify({
          from: sender,
          to: [recipient],
          reply_to: data.email,
          subject: "DORUMA — новое обращение с сайта",
          text,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.id !== "string" || !result.id) {
        // Не записываем в логи ключ, текст обращения или контакты посетителя.
        console.error("Email request rejected, status:", response.status);
        return json({ error: "Не удалось подтвердить отправку письма." }, 502);
      }
    } catch {
      console.error("Email request failed");
      return json({ error: "Сервис отправки временно недоступен." }, 502);
    }
    return json({ ok: true, message: "Сообщение принято к отправке." });
  },
};
