// Testlar menyusi: daraja -> dars yoki to'plam -> test
import { createHash } from "node:crypto";
import { InlineKeyboard } from "grammy";
import { quizzes, OWNER_ID, getJSON, listKeys } from "./core.js";
import { getUser } from "./stats.js";
import { isAllowed } from "./access.js";

export const LEVELS = [
  ["b", "Beginner"],
  ["e", "Elementary"],
  ["p", "Pre-Intermediate"],
  ["i", "Intermediate"],
  ["u", "Upper-Intermediate"],
  ["a", "Advanced"],
];
export const levelName = (code) => LEVELS.find(([c]) => c === code)?.[1];
// koddagi tayyor darslar shu darajaga tegishli
const BUILTIN_LEVEL = "b";

/** "order" = dars * 10 + qism. Darsi ko'rsatilmagan test alohida tugma bo'lib qoladi */
const lessonOf = (q) => (q.order < 9999 ? Math.floor(q.order / 10) : null);
const baseTitle = (q) => q.title.replace(/\s*\(\d+\)$/, "");
const setId = (name) => createHash("md5").update(name).digest("hex").slice(0, 8);

/** Ruxsatli foydalanuvchilarning yashirilmagan testlari: hammaning menyusida ko'rinadi */
export async function publicQuizzes() {
  if (!OWNER_ID) return [];
  const all = await listKeys("uq/");
  const owners = [...new Set(all.map((k) => Number(k.split("/")[1])))];
  const allowed = new Set((await Promise.all(owners.map(async (u) => ((await isAllowed(u)) ? u : null)))).filter(Boolean));
  const keys = all.filter((k) => allowed.has(Number(k.split("/")[1])));
  const items = await Promise.all(keys.map(async (k) => ({ id: k.split("/")[2], ...(await getJSON(k)) })));
  return items.filter((q) => q.title && !q.hidden).sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
}

const testButtons = (kb, kind, list) => {
  for (const q of list) kb.text(`📝 ${q.title.slice(0, 40)}`, `pq:${kind}:${q.id}`).row();
};

/** Ikkitadan qilib joylaydi */
function grid(kb, buttons) {
  buttons.forEach(([text, data], i) => {
    kb.text(text, data);
    if (i % 2) kb.row();
  });
  if (buttons.length % 2) kb.row();
}

/**
 * Bosh menyu: darajalar va darajasi tanlanmagan testlar.
 * kind: s — /start, q — /quiz, p — /practice, m — "Testlarim" ichidagi ommaviy testlar.
 * extra: /practice uchun foydalanuvchining o'z testlari
 */
export async function menuKeyboard(kind, userId, extra = []) {
  const kb = new InlineKeyboard();
  grid(kb, LEVELS.map(([code, name]) => [`📚 ${name}`, `lv:${kind}:${code}`]));
  const shared = await publicQuizzes();
  testButtons(kb, kind, shared.filter((q) => !levelName(q.level)));
  if (kind === "s") {
    kb.text("📋 Testlarim", "q:l").text("➕ Yangi test", "q:new").row();
    kb.text("📈 Statistika", "ms").text("⚙️ Sozlamalar", `s:${userId}`).row();
    kb.text("👥 Mening guruhlarim", "glist");
  }
  if (kind === "m") kb.text("⬅️ Testlarim", "q:l");
  if (kind === "p") {
    const listed = new Set(shared.map((q) => q.id));
    for (const q of extra.filter((x) => !listed.has(x.id))) kb.text(`▶️ ${q.title.slice(0, 32)}`, `start:${q.id}`).row();
    const u = await getUser(userId);
    if (u.wrong.length) kb.text(`🔁 Xatolar ustida ishlash (${Math.min(u.wrong.length, 10)})`, "mx").row();
  }
  return kb;
}

/** Daraja ichi: tayyor darslar, to'plamlar va to'plamsiz testlar. Bo'sh bo'lsa null */
async function levelKeyboard(kind, code) {
  const kb = new InlineKeyboard();
  const buttons = [];
  if (code === BUILTIN_LEVEL) {
    const seen = new Set();
    for (const q of quizzes.values()) {
      const lesson = lessonOf(q);
      if (lesson === null) buttons.push([baseTitle(q), `start:${q.id}`]);
      else if (!seen.has(lesson)) {
        seen.add(lesson);
        buttons.push([baseTitle(q), `ls:${kind}:${lesson}`]);
      }
    }
  }
  grid(kb, buttons);
  const shared = (await publicQuizzes()).filter((q) => q.level === code);
  const sets = [...new Set(shared.map((q) => q.group).filter(Boolean))];
  for (const name of sets) {
    const n = shared.filter((q) => q.group === name).length;
    kb.text(`📂 ${name.slice(0, 40)} (${n})`, `st:${kind}:${code}:${setId(name)}`).row();
  }
  testButtons(kb, kind, shared.filter((q) => !q.group));
  if (!buttons.length && !shared.length) return null;
  return kb.text("⬅️ Darajalar", `lb:${kind}`);
}

async function setKeyboard(kind, code, id) {
  const list = (await publicQuizzes()).filter((q) => q.level === code && q.group && setId(q.group) === id);
  if (!list.length) return null;
  const kb = new InlineKeyboard();
  testButtons(kb, kind, list);
  return kb.text("⬅️ Orqaga", `lv:${kind}:${code}`);
}

/** Umumiy test: shu yerda yoki guruhda boshlash */
async function sharedKeyboard(kind, id, uname, userId) {
  const q = (await publicQuizzes()).find((x) => x.id === id);
  if (!q) return null;
  const kb = new InlineKeyboard().text(`▶️ ${q.title.slice(0, 40)} (${q.n} ta savol)`, `start:${id}`).row();
  if (kind === "s" || kind === "m") kb.url("👥 Guruhda", `https://t.me/${uname}?startgroup=${id}`).row();
  if (userId === OWNER_ID || (await getJSON(`uq/${userId}/${id}`))) kb.text("⚙️ Boshqarish", `q:${id}`).row();
  const back = !levelName(q.level) ? `lb:${kind}` : q.group ? `st:${kind}:${q.level}:${setId(q.group)}` : `lv:${kind}:${q.level}`;
  return kb.text("⬅️ Orqaga", back);
}

/** Bitta darsning qismlari */
function partsKeyboard(kind, lesson, uname) {
  const parts = [...quizzes.values()].filter((q) => lessonOf(q) === lesson);
  if (!parts.length) return null;
  const kb = new InlineKeyboard();
  for (const q of parts) {
    const part = q.order % 10;
    kb.text(`▶️ ${baseTitle(q)} — ${part}-qism`, `start:${q.id}`);
    if (kind === "s" || kind === "m") kb.row().url(`👥 ${part}-qism guruhda`, `https://t.me/${uname}?startgroup=${q.id}`);
    kb.row();
  }
  kb.text("⬅️ Orqaga", `lv:${kind}:${BUILTIN_LEVEL}`);
  return kb;
}

export function registerMenu(bot, userQuizzes) {
  const show = async (ctx, kb, empty = "Bu test o'chirilgan yoki yashirilgan.") => {
    if (!kb) return ctx.answerCallbackQuery({ text: empty, show_alert: true });
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup({ reply_markup: kb }).catch(() => {});
  };
  bot.callbackQuery(/^lv:([sqpm]):([a-z])$/, async (ctx) => show(ctx, await levelKeyboard(ctx.match[1], ctx.match[2]), "Bu darajada hali test yo'q."));
  bot.callbackQuery(/^ls:([sqpm]):(\d+)$/, (ctx) => show(ctx, partsKeyboard(ctx.match[1], Number(ctx.match[2]), ctx.me.username)));
  bot.callbackQuery(/^st:([sqpm]):([a-z]):([0-9a-f]{8})$/, async (ctx) => show(ctx, await setKeyboard(ctx.match[1], ctx.match[2], ctx.match[3])));
  bot.callbackQuery(/^pq:([sqpm]):([\w-]+)$/, async (ctx) => show(ctx, await sharedKeyboard(ctx.match[1], ctx.match[2], ctx.me.username, ctx.from.id)));
  bot.callbackQuery(/^lb:([sqpm])$/, async (ctx) => {
    const kind = ctx.match[1];
    const extra = kind === "p" ? await userQuizzes(ctx.from.id) : [];
    await show(ctx, await menuKeyboard(kind, ctx.from.id, extra));
  });
  bot.callbackQuery("pub", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText("🌍 <b>Ommaviy testlar</b>\n\nDarajani tanlang:", { parse_mode: "HTML", reply_markup: await menuKeyboard("m", ctx.from.id) }).catch(() => {});
  });
}
