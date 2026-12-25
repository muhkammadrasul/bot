// Testlar menyusi darslar bo'yicha: avval dars tanlanadi, keyin qismi
import { InlineKeyboard } from "grammy";
import { quizzes, OWNER_ID, getJSON, listKeys } from "./core.js";
import { getUser } from "./stats.js";

/** "order" = dars * 10 + qism. Darsi ko'rsatilmagan test alohida tugma bo'lib qoladi */
const lessonOf = (q) => (q.order < 9999 ? Math.floor(q.order / 10) : null);

/** Darslar ro'yxati: qatorda ikkitadan */
function addLessons(kb, kind) {
  const seen = new Set();
  let inRow = 0;
  for (const q of quizzes.values()) {
    const lesson = lessonOf(q);
    if (seen.has(lesson)) continue;
    if (lesson !== null) seen.add(lesson);
    const title = q.title.replace(/\s*\(\d+\)$/, "");
    kb.text(title, lesson === null ? `start:${q.id}` : `ls:${kind}:${lesson}`);
    if (++inRow % 2 === 0) kb.row();
  }
  if (inRow % 2) kb.row();
}

/** Bot egasi qo'shgan va yashirilmagan testlar: hammaning menyusida ko'rinadi */
async function publicQuizzes() {
  if (!OWNER_ID) return [];
  const keys = await listKeys(`uq/${OWNER_ID}/`);
  const items = await Promise.all(keys.map(async (k) => ({ id: k.split("/")[2], ...(await getJSON(k)) })));
  return items.filter((q) => q.title && !q.hidden).sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
}

/** kind: s — /start, q — /quiz, p — /practice. extra: /practice uchun foydalanuvchi testlari */
export async function menuKeyboard(kind, userId, extra = []) {
  const kb = new InlineKeyboard();
  addLessons(kb, kind);
  const shared = await publicQuizzes();
  for (const q of shared) kb.text(`📝 ${q.title.slice(0, 40)}`, `pq:${kind}:${q.id}`).row();
  if (kind === "s") {
    kb.text("📋 Testlarim", "q:l").text("➕ Yangi test", "q:new").row();
    kb.text("📈 Statistika", "ms").text("⚙️ Sozlamalar", `s:${userId}`).row();
    kb.text("👥 Mening guruhlarim", "glist");
  }
  if (kind === "p") {
    const listed = new Set(shared.map((q) => q.id));
    for (const q of extra.filter((x) => !listed.has(x.id))) kb.text(`▶️ ${q.title.slice(0, 32)}`, `start:${q.id}`).row();
    const u = await getUser(userId);
    if (u.wrong.length) kb.text(`🔁 Xatolar ustida ishlash (${Math.min(u.wrong.length, 10)})`, "mx").row();
  }
  return kb;
}

/** Umumiy test: shu yerda yoki guruhda boshlash */
async function sharedKeyboard(kind, id, uname) {
  const q = (await publicQuizzes()).find((x) => x.id === id);
  if (!q) return null;
  const kb = new InlineKeyboard().text(`▶️ ${q.title.slice(0, 40)} (${q.n} ta savol)`, `start:${id}`).row();
  if (kind === "s") kb.url("👥 Guruhda", `https://t.me/${uname}?startgroup=${id}`).row();
  return kb.text("⬅️ Orqaga", `lb:${kind}`);
}

/** Bitta darsning qismlari */
function partsKeyboard(kind, lesson, uname) {
  const parts = [...quizzes.values()].filter((q) => lessonOf(q) === lesson);
  if (!parts.length) return null;
  const kb = new InlineKeyboard();
  for (const q of parts) {
    const part = q.order % 10;
    kb.text(`▶️ ${q.title.replace(/\s*\(\d+\)$/, "")} — ${part}-qism`, `start:${q.id}`);
    if (kind === "s") kb.row().url(`👥 ${part}-qism guruhda`, `https://t.me/${uname}?startgroup=${q.id}`);
    kb.row();
  }
  kb.text("⬅️ Orqaga", `lb:${kind}`);
  return kb;
}

export function registerMenu(bot, userQuizzes) {
  const show = async (ctx, kb) => {
    await ctx.answerCallbackQuery();
    if (kb) await ctx.editMessageReplyMarkup({ reply_markup: kb }).catch(() => {});
  };
  bot.callbackQuery(/^ls:([sqp]):(\d+)$/, (ctx) => show(ctx, partsKeyboard(ctx.match[1], Number(ctx.match[2]), ctx.me.username)));
  bot.callbackQuery(/^pq:([sqp]):([\w-]+)$/, async (ctx) => {
    const kb = await sharedKeyboard(ctx.match[1], ctx.match[2], ctx.me.username);
    if (!kb) return ctx.answerCallbackQuery({ text: "Bu test o'chirilgan yoki yashirilgan.", show_alert: true });
    await show(ctx, kb);
  });
  bot.callbackQuery(/^lb:([sqp])$/, async (ctx) => {
    const kind = ctx.match[1];
    const extra = kind === "p" ? await userQuizzes(ctx.from.id) : [];
    await show(ctx, await menuKeyboard(kind, ctx.from.id, extra));
  });
}
