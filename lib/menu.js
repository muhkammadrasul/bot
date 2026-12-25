// Testlar menyusi darslar bo'yicha: avval dars tanlanadi, keyin qismi
import { InlineKeyboard } from "grammy";
import { quizzes } from "./core.js";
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

/** kind: s — /start, q — /quiz, p — /practice. extra: /practice uchun foydalanuvchi testlari */
export async function menuKeyboard(kind, userId, extra = []) {
  const kb = new InlineKeyboard();
  addLessons(kb, kind);
  if (kind === "s") {
    kb.text("📋 Testlarim", "q:l").text("➕ Yangi test", "q:new").row();
    kb.text("📈 Statistika", "ms").text("⚙️ Sozlamalar", `s:${userId}`).row();
    kb.text("👥 Mening guruhlarim", "glist");
  }
  if (kind === "p") {
    for (const q of extra) kb.text(`▶️ ${q.title.slice(0, 32)}`, `start:${q.id}`).row();
    const u = await getUser(userId);
    if (u.wrong.length) kb.text(`🔁 Xatolar ustida ishlash (${Math.min(u.wrong.length, 10)})`, "mx").row();
  }
  return kb;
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
  bot.callbackQuery(/^lb:([sqp])$/, async (ctx) => {
    const kind = ctx.match[1];
    const extra = kind === "p" ? await userQuizzes(ctx.from.id) : [];
    await show(ctx, await menuKeyboard(kind, ctx.from.id, extra));
  });
}
