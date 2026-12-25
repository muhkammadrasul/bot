// Yopiq bot: faqat bot egasi (admin) ruxsat bergan odamlar ishlata oladi
import { InlineKeyboard } from "grammy";
import { defaultsOf } from "./global.js";
import { bot, OWNER_ID, getJSON, setJSON, listKeys, esc, userName, isGroupType, trunc, getChat, updateChat } from "./core.js";

// access/<userId> — { status: "pending" | "allowed" | "denied", name, username, ts }
const key = (uid) => `access/${uid}`;
const PER_PAGE = 8;

export async function isAllowed(uid) {
  // OWNER_ID sozlanmagan bo'lsa bot ochiq qoladi
  if (!OWNER_ID || uid === OWNER_ID) return true;
  return (await getJSON(key(uid)))?.status === "allowed";
}

const who = (r, uid) => `<b>${esc(r.name ?? String(uid))}</b>${r.username ? ` @${esc(r.username)}` : ""}\nID: <code>${uid}</code>`;

async function requestAccess(user) {
  if (await getJSON(key(user.id))) return; // so'rov faqat bir marta yuboriladi
  const rec = { status: "pending", name: userName(user), username: user.username, ts: Date.now() };
  await setJSON(key(user.id), rec);
  const kb = new InlineKeyboard().text("✅ Ruxsat berish", `ac:y:${user.id}`).text("⛔ Rad etish", `ac:n:${user.id}`);
  await bot.api.sendMessage(OWNER_ID, `🔔 <b>Yangi so'rov</b>\n\n${who(rec, user.id)}`, { parse_mode: "HTML", reply_markup: kb });
}

/**
 * Guruh yoki kanal "ochiq": botni ruxsatli odam qo'shgan yoki adminlaridan biri ruxsatli.
 * Ochiq chatda hech kimdan shaxsiy ruxsat so'ralmaydi (boshqarish huquqi guruh sozlamalariga qarab)
 */
async function isOpenChat(chatId) {
  const { addedBy } = await getChat(chatId);
  if (addedBy && (await isAllowed(addedBy))) return true;
  const admins = await bot.api.getChatAdministrators(chatId).catch(() => []);
  for (const a of admins) if (!a.user.is_bot && (await isAllowed(a.user.id))) return true;
  return false;
}

/** true — so'rovni davom ettirish mumkin. Ruxsatsizlarga hech qanday javob yuborilmaydi */
async function passes(ctx) {
  if (ctx.pollAnswer) return true; // guruhdagi test ishtirokchilari
  if (ctx.myChatMember) {
    const { old_chat_member: was, new_chat_member: now } = ctx.myChatMember;
    const added = ["left", "kicked"].includes(was.status) && ["member", "administrator"].includes(now.status);
    if (added && ctx.chat.type !== "private") await updateChat(ctx.chat.id, { ...(await defaultsOf(ctx.from.id)), addedBy: ctx.from.id });
    return true;
  }
  if (ctx.channelPost) return !ctx.channelPost.text?.startsWith("/") || isOpenChat(ctx.chat.id);
  if (!ctx.from) return true;

  const msg = ctx.message;
  const group = ctx.chat && isGroupType(ctx.chat.type);
  if (group) {
    // yopiq guruhda ham har kim testda qatnasha oladi
    if (ctx.callbackQuery?.data === "lobby:join") return true;
    if (!ctx.callbackQuery && !msg?.text?.startsWith("/")) return true;
    return (await isAllowed(ctx.from.id)) || isOpenChat(ctx.chat.id);
  }

  // kanalda bosilgan tugmalar
  if (ctx.chat?.type === "channel") return (await isAllowed(ctx.from.id)) || isOpenChat(ctx.chat.id);
  if (await isAllowed(ctx.from.id)) return true;
  if (msg) await requestAccess(ctx.from); // har kimdan faqat bir marta
  return false;
}

async function accessPage(page) {
  const keys = await listKeys("access/");
  const users = await Promise.all(keys.map(async (k) => ({ id: Number(k.slice(7)), ...(await getJSON(k)) })));
  users.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
  const pages = Math.max(1, Math.ceil(users.length / PER_PAGE));
  page = Math.min(Math.max(page, 0), pages - 1);
  const kb = new InlineKeyboard();
  for (const u of users.slice(page * PER_PAGE, (page + 1) * PER_PAGE)) {
    const mark = u.status === "allowed" ? "✅" : u.status === "denied" ? "⛔" : "⏳";
    const next = u.status === "allowed" ? "n" : "y";
    kb.text(`${mark} ${trunc(u.name ?? String(u.id), 24)}${u.username ? ` @${u.username}` : ""}`, `ac:${next}:${u.id}:${page}`).row();
  }
  if (page > 0) kb.text("⬅️", `al:${page - 1}`);
  if (page < pages - 1) kb.text("➡️", `al:${page + 1}`);
  kb.row().text("⬅️ Admin panel", "ad:rf");
  const text = users.length
    ? `🔐 <b>Ruxsatlar</b> (${page + 1}/${pages})\n\n✅ ruxsat berilgan · ⛔ rad etilgan · ⏳ kutmoqda\nHolatni o'zgartirish uchun ismni bosing.`
    : "🔐 <b>Ruxsatlar</b>\n\nHozircha so'rov yo'q.";
  return { text, kb };
}

/** Boshqa barcha handlerlardan oldin ulanishi kerak */
export function registerAccess() {
  bot.use(async (ctx, next) => {
    if (await passes(ctx)) return next();
    if (ctx.callbackQuery) await ctx.answerCallbackQuery().catch(() => {});
  });

  const adminOnly = (ctx) => ctx.from.id === OWNER_ID;

  bot.callbackQuery(/^al:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!adminOnly(ctx)) return;
    const { text, kb } = await accessPage(Number(ctx.match[1]));
    await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb }).catch(() => {});
  });

  // admin uchun hamma testlar, yashirilganlari ham
  bot.callbackQuery(/^at:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!adminOnly(ctx)) return;
    const keys = await listKeys("uq/");
    const pages = Math.max(1, Math.ceil(keys.length / PER_PAGE));
    const page = Math.min(Number(ctx.match[1]), pages - 1);
    const kb = new InlineKeyboard();
    for (const k of keys.slice(page * PER_PAGE, (page + 1) * PER_PAGE)) {
      const q = await getJSON(k);
      if (q) kb.text(`${q.hidden ? "🙈" : "👁"} ${trunc(q.title, 32)} (${q.n})`, `q:${k.split("/")[2]}`).row();
    }
    if (page > 0) kb.text("⬅️", `at:${page - 1}`);
    if (page < pages - 1) kb.text("➡️", `at:${page + 1}`);
    kb.row().text("⬅️ Admin panel", "ad:rf");
    await ctx.editMessageText(`🧪 <b>Barcha testlar</b> (${keys.length})`, { parse_mode: "HTML", reply_markup: kb }).catch(() => {});
  });

  bot.callbackQuery(/^ac:([yn]):(\d+)(?::(\d+))?$/, async (ctx) => {
    if (!adminOnly(ctx)) return ctx.answerCallbackQuery();
    const [, choice, id, page] = ctx.match;
    const uid = Number(id);
    const rec = (await getJSON(key(uid))) ?? { name: id, ts: Date.now() };
    const before = rec.status;
    rec.status = choice === "y" ? "allowed" : "denied";
    await setJSON(key(uid), rec);
    await ctx.answerCallbackQuery({ text: choice === "y" ? "Ruxsat berildi" : "Ruxsat yopildi" });
    if (rec.status === "allowed" && before !== "allowed") {
      await bot.api.sendMessage(uid, "✅ Sizga botdan foydalanishga ruxsat berildi. /start").catch(() => {});
    }
    if (page !== undefined) {
      const view = await accessPage(Number(page));
      return ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: view.kb }).catch(() => {});
    }
    const result = rec.status === "allowed" ? "✅ Ruxsat berildi" : "⛔ Rad etildi";
    await ctx.editMessageText(`${result}\n\n${who(rec, uid)}`, { parse_mode: "HTML" }).catch(() => {});
  });
}
