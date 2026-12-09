import { test } from "node:test";
import assert from "node:assert/strict";
import contact from "../api/contact.js";

const origin = "https://doruma.example";
const requestId = "6a2616d8-c279-4a59-9ec0-e279665e23a1";
const payload = {
  name: "Александра",
  email: "student@example.test",
  phone: "+7 900 000-00-00",
  message: "Подскажите, хорошо ли видно героиню у ширмы?",
  play: "По ту сторону ширмы",
  session: "18 декабря 2026 · 19:30",
  row: "1",
  seat: "3",
  website: "",
  consent: true,
};
function request(data, options = {}) {
  const { headers = {}, ...rest } = options;
  return new Request(origin + "/api/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, "Idempotency-Key": requestId, ...headers },
    body: JSON.stringify(data),
    ...rest,
  });
}
test("DORUMA: validation, email payload, idempotency, errors and configuration", async t => {
  const oldFetch = globalThis.fetch;
  const oldKey = process.env.RESEND_API_KEY;
  const oldRecipient = process.env.FEEDBACK_TO_EMAIL;
  const oldSender = process.env.FEEDBACK_FROM_EMAIL;
  const attempts = [];
  let mockMode = "ok";
  process.env.RESEND_API_KEY = "test-key";
  process.env.FEEDBACK_TO_EMAIL = "owner@example.test";
  delete process.env.FEEDBACK_FROM_EMAIL;
  globalThis.fetch = async (url, opts) => {
    attempts.push({ url, opts, data: JSON.parse(opts.body) });
    if (mockMode === "failure") return Response.json({ ok: false }, { status: 400 });
    if (mockMode === "network") throw new Error("offline");
    return Response.json({ id: "fake-email-id" });
  };
  t.after(() => {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldRecipient === undefined) delete process.env.FEEDBACK_TO_EMAIL; else process.env.FEEDBACK_TO_EMAIL = oldRecipient;
    if (oldSender === undefined) delete process.env.FEEDBACK_FROM_EMAIL; else process.env.FEEDBACK_FROM_EMAIL = oldSender;
  });
  assert.equal((await contact.fetch(new Request(origin + "/api/contact"))).status, 405);
  const githubOrigin = "https://alexsandrachikurova.github.io";
  const preflight = originHeader => new Request(origin + "/api/contact", {
    method: "OPTIONS",
    headers: {
      Origin: originHeader,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,idempotency-key",
    },
  });
  const cors = await contact.fetch(preflight(githubOrigin));
  assert.equal(cors.status, 204);
  assert.equal(cors.headers.get("Access-Control-Allow-Origin"), githubOrigin);
  assert.match(cors.headers.get("Access-Control-Allow-Methods"), /POST/);
  assert.match(cors.headers.get("Access-Control-Allow-Headers"), /Idempotency-Key/i);
  assert.match(cors.headers.get("Vary"), /Origin/);
  const dariaOrigin = "https://chikurovadaria.github.io";
  const dariaCors = await contact.fetch(preflight(dariaOrigin));
  assert.equal(dariaCors.status, 204);
  assert.equal(dariaCors.headers.get("Access-Control-Allow-Origin"), dariaOrigin);
  const invalidFromDaria = await contact.fetch(request({ ...payload, consent: false }, { headers: { Origin: dariaOrigin } }));
  assert.equal(invalidFromDaria.status, 400);
  assert.equal(invalidFromDaria.headers.get("Access-Control-Allow-Origin"), dariaOrigin);
  const blockedPreflight = await contact.fetch(preflight("https://other.example"));
  assert.equal(blockedPreflight.status, 403);
  assert.equal(blockedPreflight.headers.get("Access-Control-Allow-Origin"), null);
  const denied = await contact.fetch(request(payload, { headers: { Origin: "https://other.example" } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
  const invalidFromGithub = await contact.fetch(request({ ...payload, consent: false }, { headers: { Origin: githubOrigin } }));
  assert.equal(invalidFromGithub.status, 400);
  assert.equal(invalidFromGithub.headers.get("Access-Control-Allow-Origin"), githubOrigin);
  assert.equal((await contact.fetch(request(payload, { headers: { "Content-Type": "text/plain" } }))).status, 415);
  assert.equal((await contact.fetch(request(payload, { headers: { "Idempotency-Key": "invalid" } }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, email: "someone@example.com,another@example.com" }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, consent: false }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, email: "bad" }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, name: " " }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, message: "short" }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, message: "x".repeat(1501) }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, phone: "bad" }))).status, 400);
  assert.equal((await contact.fetch(request(null))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, garbage: "x".repeat(17000) }))).status, 400);
  assert.equal((await contact.fetch(request({ ...payload, website: "spam" }))).status, 200);
  assert.equal(attempts.length, 0);
  let result = await contact.fetch(request(payload));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).ok, true);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].url, "https://api.resend.com/emails");
  assert.deepEqual(attempts[0].data.to, ["owner@example.test"]);
  assert.equal(attempts[0].data.from, "DORUMA <onboarding@resend.dev>");
  assert.equal(attempts[0].data.reply_to, payload.email);
  assert.equal(attempts[0].opts.headers.Authorization, "Bearer test-key");
  assert.equal(attempts[0].opts.headers["Idempotency-Key"], "doruma-feedback/" + requestId);
  assert.match(attempts[0].data.text, /Ряд: 1\nКресло: 3/);
  assert.match(attempts[0].data.text, /Подскажите, хорошо ли видно героиню у ширмы\?/);
  assert.equal(attempts[0].data.html, undefined);
  // Retrying the identical request uses the exact same body and key.
  const githubResult = await contact.fetch(request(payload, { headers: { Origin: githubOrigin } }));
  assert.equal(githubResult.status, 200);
  assert.equal(githubResult.headers.get("Access-Control-Allow-Origin"), githubOrigin);
  assert.equal((await githubResult.json()).ok, true);
  assert.deepEqual(attempts[1].data, attempts[0].data);
  assert.equal(attempts[1].opts.headers["Idempotency-Key"], attempts[0].opts.headers["Idempotency-Key"]);
  const generic = { ...payload, play: "", session: "", row: "", seat: "", phone: "" };
  process.env.FEEDBACK_FROM_EMAIL = "DORUMA <feedback@example.test>";
  assert.equal((await contact.fetch(request(generic, { headers: { "Idempotency-Key": "e37d32ae-2f66-45a6-8d81-5fff6d061239" } }))).status, 200);
  assert.equal(attempts[2].data.from, "DORUMA <feedback@example.test>");
  assert.deepEqual(attempts[2].data.to, ["owner@example.test"]);
  assert.doesNotMatch(attempts[2].data.text, /Информация о месте/);
  mockMode = "failure";
  assert.equal((await contact.fetch(request(payload))).status, 502);
  mockMode = "network";
  assert.equal((await contact.fetch(request(payload))).status, 502);
  delete process.env.RESEND_API_KEY;
  assert.equal((await contact.fetch(request(payload))).status, 503);
  assert.equal(attempts.length, 5);
});
