// Umumiy sozlamalar: foydalanuvchi admin bo'lgan barcha guruh va kanallarga birdan
import { InlineKeyboard } from "grammy";
import {
  TIME_CHOICES, GAP_CHOICES, MIN_PLAYERS_CHOICES, WAIT_CHOICES, TOGGLES,
  timeOf, gapOf, minPlayersOf, lobbyWaitOf, accessOf, enabledOf, toggleOf,
  getJSON, setJSON, updateChat, stopQuiz, fmtTime,
} from "./core.js";

// defaults/<userId> — oxirgi umumiy tanlovlar: keyin qo'shilgan guruhlarga ham qo'llanadi
export const defaultsOf = async (uid) => (await getJSON(`defaults/${uid}`)) ?? {};

/** Tugma ma'lumotidan sozlama o'zgarishi; noto'g'ri bo'lsa null */
function patchOf(field, value) {
  const n = Number(value);
  if (field === "en") return { enabled: n === 1 };
  if (field === "t" && TIME_CHOICES.includes(n)) return { time: n };
  if (field === "gp" && GAP_CHOICES.includes(n)) return { gap: n };
  if (field === "mp" && MIN_PLAYERS_CHOICES.includes(n)) return { minPlayers: n };
  if (field === "wt" && WAIT_CHOICES.includes(n)) return { wait: n };
  if (field === "ac" && (value === "admins" || value === "all")) return { access: value };
  const [key, on] = field.split(".");
  if (key === "tg" && TOGGLES[on]) return { [TOGGLES[on][0]]: n === 1 };
  return null;
}

function panel(groups) {
  // hammasida bir xil bo'lsa belgi qo'yiladi
  const same = (get) => (groups.every((g) => get(g) === get(groups[0])) ? get(groups[0]) : undefined);
  const kb = new InlineKeyboard();
  const row = (title, current, choices, field, label) => {
    kb.text(`— ${title} —`, "noop").row();
    for (const v of choices) kb.text(`${current === v ? "✅ " : ""}${label(v)}`, `all:${field}:${v}`);
    kb.row();
  };

  const enabled = same(enabledOf);
  kb.text(`${enabled === true ? "✅ " : ""}🟢 Testlar yoqilgan`, "all:en:1").text(`${enabled === false ? "✅ " : ""}🔴 O'chirilgan`, "all:en:0").row();
  const time = same(timeOf);
  kb.text("— ⏱ Savol vaqti —", "noop").row();
  TIME_CHOICES.forEach((sec, i) => {
    kb.text(`${time === sec ? "✅ " : ""}${sec} soniya`, `all:t:${sec}`);
    if (i % 3 === 2) kb.row();
  });
  kb.row();
  row("⏸ Savollar orasidagi tanaffus", same(gapOf), GAP_CHOICES, "gp", (v) => `${v} s`);
  row("👥 Kamida necha kishi tayyor bo'lsin", same(minPlayersOf), MIN_PLAYERS_CHOICES, "mp", String);
  row("⏳ Yetarli odam yig'ilgach kutish", same(lobbyWaitOf), WAIT_CHOICES, "wt", fmtTime);
  row("👤 Kim boshqaradi", same(accessOf), ["admins", "all"], "ac", (v) => (v === "all" ? "Barcha a'zolar" : "Faqat adminlar"));
  for (const [key, [, label]] of Object.entries(TOGGLES)) {
    const on = same((g) => toggleOf(g, key));
    kb.text(`${on === true ? "✅" : on === false ? "⬜️" : "➖"} ${label}`, `all:tg.${key}:${on === true ? 0 : 1}`).row();
  }
  kb.text("⬅️ Orqaga", "all:back");

  const text =
    `🌐 <b>Barcha guruhlar uchun</b> (${groups.length} ta)\n\n` +
    "Bu yerda tanlaganingiz hamma guruh va kanalingizga birdan qo'llanadi, keyin qo'shganlaringizga ham.\n" +
    "Bitta guruhni boshqacha qilish uchun orqaga qaytib, o'sha guruhni tanlang.\n\n" +
    "<i>Belgi yo'q yoki ➖ bo'lsa, guruhlarda har xil qiymat turibdi.</i>";
  return { text, kb };
}

/** adminGroups(user) — foydalanuvchi admin bo'lgan chatlar; back(ctx) — shaxsiy sozlamalarga qaytish */
export function registerGlobal(bot, adminGroups, back) {
  bot.callbackQuery(/^all(?::([\w.]+)(?::(\w+))?)?$/, async (ctx) => {
    const [, field, value] = ctx.match;
    if (ctx.chat?.type !== "private") return ctx.answerCallbackQuery();
    if (field === "back") {
      await ctx.answerCallbackQuery();
      return back(ctx);
    }
    let groups = await adminGroups(ctx.from);
    if (!groups.length) return ctx.answerCallbackQuery({ text: "Siz admin bo'lgan guruh yo'q.", show_alert: true });

    const patch = field ? patchOf(field, value) : null;
    if (patch) {
      await setJSON(`defaults/${ctx.from.id}`, { ...(await defaultsOf(ctx.from.id)), ...patch });
      for (const g of groups) {
        await updateChat(g.id, patch);
        if (patch.enabled === false) await stopQuiz(g.id);
      }
      groups = groups.map((g) => ({ ...g, ...patch }));
      await ctx.answerCallbackQuery({ text: `${groups.length} ta guruhga qo'llandi` });
    } else {
      await ctx.answerCallbackQuery();
    }
    const view = panel(groups);
    await ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: view.kb }).catch(() => {});
  });
}
