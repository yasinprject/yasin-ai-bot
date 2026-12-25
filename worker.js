import { Telegraf, Markup } from 'telegraf';

const K = {
  STATE: 'state_', HISTORY: 'history_', TARGET: 'target_',
  SETTINGS: 'hub_settings', USERS: 'hub_users', TUTORIALS: 'hub_tutorials',
  LINKS: 'hub_links', GIVEAWAYS: 'hub_giveaways', BANNED: 'hub_banned',
  ADMIN_STATE: 'hub_admin_state', REF: 'hub_ref_',
};
const TTL = 7 * 24 * 60 * 60;

async function kvGet(env, key, fallback) {
  try { const v = await env.CONTACT_KV.get(key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
async function kvPut(env, key, val) { await env.CONTACT_KV.put(key, JSON.stringify(val)); }
function getDisplayName(from) {
  if (!from) return 'Guest';
  return [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || from.username || 'Guest';
}
function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

const backBtn = Markup.inlineKeyboard([[Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]]);
const adminBackBtn = Markup.inlineKeyboard([[Markup.button.callback('⬅️ অ্যাডমিন প্যানেল', 'admin_home')]]);

function replyMenu(isOwner, settings) {
  if (isOwner) return Markup.keyboard([['👑 অ্যাডমিন প্যানেল', '🤖 AI']]).resize();
  const f = settings?.features || {};
  const btns = ['🤖 AI'];
  if (f.tutorials !== false) btns.push('📚 টিউটোরিয়াল');
  if (f.giveaway !== false) btns.push('🎁 গিভওয়ে');
  if (f.links !== false) btns.push('🔗 লিংকসমূহ');
  if (f.contact !== false) btns.push('📩 যোগাযোগ');
  if (f.about !== false) btns.push('ℹ️ আমার সম্পর্কে');
  const rows = [];
  for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  return Markup.keyboard(rows).resize();
}

function welcomeText(name, isOwner) {
  return isOwner
    ? `👑 <b>Yasin Adnan</b>`
    : `🌟 <b>আসসালামু আলাইকুম, ${esc(name)}!</b>\nYasin Adnan-এর অফিসিয়াল বট। মেনু থেকে বেছে নাও 👇`;
}

const ABOUT_TEXT =
  `👨‍💻 <b>মোহাম্মদ ইয়াসিন আদনান</b>\n\n` +
  `🎓 ঢাকার জামিয়া আরাবিয়া হাজী ইউনুস কওমী মাদরাসায় পড়াশোনা করছেন, পাশাপাশি জেনারেল শিক্ষায়ও যুক্ত। বাড়ি ব্রাহ্মণবাড়িয়া, বাঞ্ছারামপুর, দরিকান্দি।\n\n` +
  `🔬 প্রযুক্তিপ্রেমী ও AI গবেষক — AI দিয়ে বাস্তব সমস্যা সমাধান করাই তার লক্ষ্য।`;

async function getGeminiResponse(env, chatId, userText, isOwner, userName) {
  if (!env.GEMINI_API_KEY) return '⚠️ API Key নেই।';
  const apiKey = String(env.GEMINI_API_KEY).trim();
  const currentTime = new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka', dateStyle: 'full', timeStyle: 'medium' });
  const systemPrompt = `You are a highly intelligent AI assistant created by Mohammad Yasin Adnan (মোহাম্মদ ইয়াসিন আদনান).
Time: ${currentTime}. Do not state date/time unless asked.
${isOwner ? 'Talking to Owner Yasin Adnan.' : `Helping guest user ${userName}.`}
Rules: Reply concisely in fluent Bengali. No repetitive greetings. Use backticks for copyable text/code.`;

  let history = await kvGet(env, `${K.HISTORY}${chatId}`, []);
  history.push({ role: 'user', parts: [{ text: userText }] });
  const requestBody = JSON.stringify({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: history,
    generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
  });

  for (const model of ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: requestBody,
      });
      if (res.ok) {
        const data = await res.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (reply) {
          history.push({ role: 'model', parts: [{ text: reply }] });
          if (history.length > 12) history = history.slice(-12);
          await env.CONTACT_KV.put(`${K.HISTORY}${chatId}`, JSON.stringify(history), { expirationTtl: TTL });
          return reply;
        }
      }
    } catch {}
  }
  return '⚠️ AI এখন উত্তর দিতে পারছে না। পরে চেষ্টা করো।';
}

async function checkJoin(bot, settings, userId) {
  if (!settings.forceJoin || !settings.channel) return true;
  try {
    const m = await bot.telegram.getChatMember('@' + settings.channel.replace('@', ''), userId);
    return ['member', 'administrator', 'creator'].includes(m.status);
  } catch { return true; }
}

function joinGate(settings) {
  const ch = settings.channel.replace('@', '');
  return {
    text: `🚪 <b>প্রথমে চ্যানেলে জয়েন করো!</b>\n\nজয়েন করে "✅ জয়েন করেছি" বাটনে চাপ দাও।`,
    keyboard: Markup.inlineKeyboard([
      [Markup.button.url('📢 চ্যানেলে জয়েন করো', `https://t.me/${ch}`)],
      [Markup.button.callback('✅ জয়েন করেছি', 'check_join')],
    ]),
  };
}

// ===== Auto-clear =====
async function clearOld(env, bot, chatId, keepIds = []) {
  const key = `msg_track_${chatId}`;
  let ids = await kvGet(env, key, []);
  const toDelete = ids.filter(id => !keepIds.includes(id));
  for (let i = 0; i < toDelete.length; i += 100) {
    const chunk = toDelete.slice(i, i + 100);
    try { await bot.telegram.deleteMessages(chatId, chunk); }
    catch { for (const id of chunk) { try { await bot.telegram.deleteMessage(chatId, id); } catch {} } }
  }
  await env.CONTACT_KV.put(key, JSON.stringify(keepIds), { expirationTtl: TTL });
}

function wrapReply(env, bot, ctxBot, chatId) {
  const orig = ctxBot.reply.bind(ctxBot);
  ctxBot.reply = async (...args) => {
    const sent = await orig(...args);
    await clearOld(env, bot, chatId, [sent.message_id]);
    return sent;
  };
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('🤖 Yasin Hub Bot Running!', { status: 200 });
    try {
      const bot = new Telegraf(String(env.BOT_TOKEN).trim());
      const OWNER_ID = String(env.OWNER_ID).trim();
      const settings = await kvGet(env, K.SETTINGS, { forceJoin: false, channel: '', features: {} });

      async function registerUser(from) {
        const users = await kvGet(env, K.USERS, {});
        const id = String(from.id);
        const isNew = !users[id];
        users[id] = { name: getDisplayName(from), username: from.username || '', joined: users[id]?.joined || Date.now(), last: Date.now() };
        await kvPut(env, K.USERS, users);
        return isNew;
      }

      async function sendAdminPanel(ctxBot) {
        await env.CONTACT_KV.delete(K.ADMIN_STATE);
        const users = await kvGet(env, K.USERS, {});
        return ctxBot.reply(
          `👑 <b>অ্যাডমিন প্যানেল</b>\n👥 ইউজার: ${Object.keys(users).length} | 🚪 জয়েন শর্ত: ${settings.forceJoin ? '✅' : '❌'}` +
          (settings.channel ? `\n📢 @${esc(settings.channel.replace('@', ''))}` : ''),
          {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('📢 ব্রডকাস্ট', 'admin_broadcast'), Markup.button.callback('📊 পরিসংখ্যান', 'admin_stats')],
              [Markup.button.callback('📚 টিউটোরিয়াল যোগ', 'admin_add_tut'), Markup.button.callback('🔗 লিংক যোগ', 'admin_add_link')],
              [Markup.button.callback('🎁 গিভওয়ে তৈরি', 'admin_new_gw'), Markup.button.callback('🏆 বিজয়ী বাছাই', 'admin_draw')],
              [Markup.button.callback('🎛️ ফিচার নিয়ন্ত্রণ', 'admin_features')],
              [Markup.button.callback(settings.forceJoin ? '🚪 জয়েন শর্ত বন্ধ' : '🚪 জয়েন শর্ত চালু', 'admin_toggle_join'),
               Markup.button.callback('📢 চ্যানেল সেট', 'admin_set_channel')],
              [Markup.button.callback('⬅️ মূল মেনু', 'menu_home')],
            ]),
          }
        );
      }

      function featuresKeyboard() {
        const f = settings.features || {};
        const row = (label, key) => [Markup.button.callback(`${f[key] === false ? '❌' : '✅'} ${label}`, `admin_feat_${key}`)];
        return Markup.inlineKeyboard([
          row('📚 টিউটোরিয়াল', 'tutorials'),
          row('🎁 গিভওয়ে', 'giveaway'),
          row('🔗 লিংকসমূহ', 'links'),
          row('📩 যোগাযোগ', 'contact'),
          row('ℹ️ আমার সম্পর্কে', 'about'),
          [Markup.button.callback('⬅️ অ্যাডমিন প্যানেল', 'admin_home')],
        ]);
      }

      async function handleAction(ctxBot, action, chatId, from, isOwner) {
        const featureOf = { menu_tutorials: 'tutorials', menu_giveaway: 'giveaway', menu_links: 'links', menu_contact: 'contact', menu_about: 'about' };
        if (!isOwner && featureOf[action] && settings.features?.[featureOf[action]] === false) {
          return ctxBot.reply('🔒 ফিচারটি এখন বন্ধ আছে।', backBtn);
        }

        if (action === 'menu_home') {
          await env.CONTACT_KV.delete(`${K.STATE}${chatId}`);
          if (isOwner) await env.CONTACT_KV.delete(K.ADMIN_STATE);
          return ctxBot.reply(welcomeText(getDisplayName(from), isOwner), { parse_mode: 'HTML', ...replyMenu(isOwner, settings) });
        }
        if (action === 'menu_ai') {
          await env.CONTACT_KV.put(`${K.STATE}${chatId}`, 'ai');
          return ctxBot.reply('🤖 প্রশ্ন করো।', { parse_mode: 'HTML', ...backBtn });
        }
        if (action === 'admin_home') {
          return isOwner ? sendAdminPanel(ctxBot) : null;
        }
        if (action === 'menu_contact') {
          if (isOwner) return ctxBot.reply('💡 ইউজারের মেসেজে Reply করলেই উত্তর যাবে।', backBtn);
          await env.CONTACT_KV.put(`${K.STATE}${chatId}`, 'contact');
          return ctxBot.reply('📩 মেসেজ লেখো, Yasin-এর কাছে যাবে।', { parse_mode: 'HTML', ...backBtn });
        }
        if (action === 'menu_about') {
          return ctxBot.reply(ABOUT_TEXT, { parse_mode: 'HTML', ...backBtn });
        }
        if (action === 'menu_tutorials') {
          const tuts = await kvGet(env, K.TUTORIALS, []);
          if (!tuts.length) return ctxBot.reply('📚 কোনো টিউটোরিয়াল নেই।', backBtn);
          const rows = tuts.map(t => [Markup.button.url(`📖 ${t.title}`, t.url)]);
          rows.push([Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]);
          return ctxBot.reply('📚 <b>টিউটোরিয়ালসমূহ</b> 👇', { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
        }
        if (action === 'menu_links') {
          const links = await kvGet(env, K.LINKS, []);
          if (!links.length) return ctxBot.reply('🔗 কোনো লিংক নেই।', backBtn);
          const rows = links.map(l => [Markup.button.url(`🔗 ${l.name}`, l.url)]);
          rows.push([Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]);
          return ctxBot.reply('🔗 <b>লিংকসমূহ</b> 👇', { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
        }
        if (action === 'menu_giveaway') {
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          const active = gws.filter(g => g.active);
          if (!active.length) return ctxBot.reply('🎁 এখন কোনো গিভওয়ে চলছে না।', backBtn);
          const textLines = active.map(g => {
            const joined = g.participants.includes(chatId);
            return `🎁 <b>${esc(g.title)}</b>\n👥 অংশগ্রহণকারী: ${g.participants.length} জন ${joined ? '(✅ যুক্ত আছো)' : ''}`;
          }).join('\n\n');
          const rows = active
            .filter(g => !g.participants.includes(chatId))
            .map(g => [Markup.button.callback(`🎉 অংশ নাও: ${g.title.slice(0, 20)}`, `gw_join_${g.id}`)]);
          rows.push([Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]);
          return ctxBot.reply(textLines, { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
        }
      }

      bot.on('callback_query', async (ctxBot) => {
        const data = ctxBot.callbackQuery.data || '';
        const from = ctxBot.from;
        const chatId = String(ctxBot.chat?.id || from.id);
        const isOwner = chatId === OWNER_ID;
        wrapReply(env, bot, ctxBot, chatId);
        await ctxBot.answerCbQuery().catch(() => {});

        const banned = await kvGet(env, K.BANNED, []);
        if (!isOwner && banned.includes(chatId)) return ctxBot.reply('🚫 তুমি ব্যান হয়েছো।');
        if (!isOwner && data !== 'check_join' && !(await checkJoin(bot, settings, from.id))) {
          const g = joinGate(settings);
          return ctxBot.reply(g.text, { parse_mode: 'HTML', ...g.keyboard });
        }

        if (data === 'check_join') {
          if (await checkJoin(bot, settings, from.id)) {
            await registerUser(from);
            return ctxBot.reply(welcomeText(getDisplayName(from), isOwner), { parse_mode: 'HTML', ...replyMenu(isOwner, settings) });
          }
          const g = joinGate(settings);
          return ctxBot.reply('❌ এখনো জয়েন করোনি!', g.keyboard);
        }

        if (data.startsWith('menu_')) {
          return handleAction(ctxBot, data, chatId, from, isOwner);
        }

        if (data.startsWith('gw_join_')) {
          const id = data.slice(8);
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          const g = gws.find(x => x.id === id && x.active);
          if (!g) return ctxBot.reply('🎁 গিভওয়ে শেষ হয়ে গেছে।', backBtn);
          if (!g.participants.includes(chatId)) {
            g.participants.push(chatId);
            await kvPut(env, K.GIVEAWAYS, gws);
          }
          const me = await bot.telegram.getMe();
          return ctxBot.reply(
            `🎉 <b>অংশগ্রহণ সফল!</b>\nরেফারেল লিংক:\n<code>https://t.me/${me.username}?start=ref_${chatId}</code>`,
            { parse_mode: 'HTML', ...backBtn }
          );
        }

        if (!isOwner) return;

        if (data === 'admin_home') return sendAdminPanel(ctxBot);

        if (data === 'admin_stats') {
          const users = await kvGet(env, K.USERS, {});
          const today = Object.values(users).filter(u => Date.now() - u.joined < 86400000).length;
          const tuts = await kvGet(env, K.TUTORIALS, []);
          const links = await kvGet(env, K.LINKS, []);
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          return ctxBot.reply(
            `📊 <b>পরিসংখ্যান</b>\n👥 মোট: ${Object.keys(users).length} | 🆕 আজ: ${today}\n📚 টিউটোরিয়াল: ${tuts.length} | 🔗 লিংক: ${links.length}\n🎁 চলমান গিভওয়ে: ${gws.filter(g => g.active).length}`,
            { parse_mode: 'HTML', ...adminBackBtn }
          );
        }

        if (data === 'admin_features') {
          return ctxBot.reply('🎛️ <b>ফিচার নিয়ন্ত্রণ</b>', { parse_mode: 'HTML', ...featuresKeyboard() });
        }

        if (data.startsWith('admin_feat_')) {
          const key = data.slice(11);
          settings.features = settings.features || {};
          settings.features[key] = settings.features[key] === false ? true : false;
          await kvPut(env, K.SETTINGS, settings);
          return ctxBot.reply('🎛️ <b>ফিচার নিয়ন্ত্রণ</b>', { parse_mode: 'HTML', ...featuresKeyboard() });
        }

        if (data === 'admin_toggle_join') {
          settings.forceJoin = !settings.forceJoin;
          await kvPut(env, K.SETTINGS, settings);
          return ctxBot.reply(
            `🚪 জয়েন শর্ত: ${settings.forceJoin ? '✅ চালু' : '❌ বন্ধ'}` +
            (settings.forceJoin && !settings.channel ? '\n⚠️ আগে চ্যানেল সেট করো।' : ''),
            adminBackBtn
          );
        }

        const prompts = {
          admin_broadcast: ['broadcast', '📢 ব্রডকাস্ট মেসেজ লেখো।'],
          admin_add_tut: ['add_tut', '📚 ফরম্যাট: <code>শিরোনাম | https://...</code>'],
          admin_add_link: ['add_link', '🔗 ফরম্যাট: <code>নাম | https://...</code>'],
          admin_new_gw: ['new_gw', '🎁 গিভওয়ের শিরোনাম লেখো।'],
          admin_set_channel: ['set_channel', '📢 চ্যানেল ইউজারনেম লেখো (@channel)। বটকে অ্যাডমিন করো।'],
        };
        if (prompts[data]) {
          await env.CONTACT_KV.put(K.ADMIN_STATE, prompts[data][0]);
          return ctxBot.reply(prompts[data][1], { parse_mode: 'HTML', ...adminBackBtn });
        }

        if (data === 'admin_draw') {
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          const g = gws.find(x => x.active);
          if (!g) return ctxBot.reply('🎁 চলমান গিভওয়ে নেই।', adminBackBtn);
          if (!g.participants.length) return ctxBot.reply('🎁 কেউ অংশ নেয়নি।', adminBackBtn);
          const winnerId = g.participants[Math.floor(Math.random() * g.participants.length)];
          g.active = false;
          g.winner = winnerId;
          await kvPut(env, K.GIVEAWAYS, gws);
          const users = await kvGet(env, K.USERS, {});
          const wname = users[winnerId]?.name || winnerId;
          await bot.telegram.sendMessage(
            winnerId,
            `🏆 <b>অভিনন্দন!</b>\nতুমি "<b>${esc(g.title)}</b>" গিভওয়ের বিজয়ী! 🎉`,
            { parse_mode: 'HTML' }
          ).catch(() => {});
          return ctxBot.reply(
            `🏆 বিজয়ী: <b>${esc(wname)}</b> (${g.participants.length} জনের মধ্যে)`,
            { parse_mode: 'HTML', ...adminBackBtn }
          );
        }
      });

      bot.on('message', async (ctxBot) => {
        const msg = ctxBot.message;
        if (msg.chat.type !== 'private') return;
        const chatId = String(msg.chat.id);
        const from = msg.from;
        const text = msg.text || '';
        const isOwner = chatId === OWNER_ID;
        const hasMedia = !!(msg.photo || msg.video || msg.document || msg.audio || msg.voice || msg.sticker || msg.animation);

        const banned = await kvGet(env, K.BANNED, []);
        if (!isOwner && banned.includes(chatId)) return;

        wrapReply(env, bot, ctxBot, chatId);

        // Track user message for auto-clear
        try {
          const key = `msg_track_${chatId}`;
          const ids = await kvGet(env, key, []);
          ids.push(msg.message_id);
          await env.CONTACT_KV.put(key, JSON.stringify(ids), { expirationTtl: TTL });
        } catch {}

        // Owner reply to relayed user message
        if (isOwner && msg.reply_to_message) {
          const target = await env.CONTACT_KV.get(`${K.TARGET}${msg.reply_to_message.message_id}`);
          if (target) {
            try {
              await bot.telegram.copyMessage(target, chatId, msg.message_id);
              return ctxBot.reply('✅ উত্তর পাঠানো হয়েছে।', backBtn);
            } catch {
              return ctxBot.reply('❌ পাঠানো যায়নি।', backBtn);
            }
          }
        }

        const kbMap = isOwner
          ? { '👑 অ্যাডমিন প্যানেল': 'admin_home', '🤖 AI': 'menu_ai' }
          : {
              '🤖 AI': 'menu_ai', '📚 টিউটোরিয়াল': 'menu_tutorials', '🎁 গিভওয়ে': 'menu_giveaway',
              '🔗 লিংকসমূহ': 'menu_links', '📩 যোগাযোগ': 'menu_contact', 'ℹ️ আমার সম্পর্কে': 'menu_about',
            };

        // Admin input states
        if (isOwner && text && !text.startsWith('/') && !kbMap[text]) {
          const aState = await env.CONTACT_KV.get(K.ADMIN_STATE);
          if (aState) {
            if (aState === 'broadcast') {
              await env.CONTACT_KV.delete(K.ADMIN_STATE);
              const users = await kvGet(env, K.USERS, {});
              let ok = 0, fail = 0;
              for (const uid of Object.keys(users)) {
                try { await bot.telegram.sendMessage(uid, text); ok++; } catch { fail++; }
              }
              return ctxBot.reply(`📢 ব্রডকাস্ট শেষ!\n✅ ${ok} | ❌ ${fail}`, adminBackBtn);
            }
            if (aState === 'add_tut' || aState === 'add_link') {
              const [name, url] = text.split('|').map(s => s.trim());
              if (!name || !url || !url.startsWith('http')) {
                return ctxBot.reply('❌ ফরম্যাট ভুল। আবার পাঠাও:\n<code>নাম | https://...</code>', { parse_mode: 'HTML', ...adminBackBtn });
              }
              await env.CONTACT_KV.delete(K.ADMIN_STATE);
              const key = aState === 'add_tut' ? K.TUTORIALS : K.LINKS;
              const list = await kvGet(env, key, []);
              list.push(aState === 'add_tut' ? { title: name, url } : { name, url });
              await kvPut(env, key, list);
              return ctxBot.reply(`✅ যোগ হয়েছে: ${esc(name)}`, { parse_mode: 'HTML', ...adminBackBtn });
            }
            if (aState === 'new_gw') {
              await env.CONTACT_KV.delete(K.ADMIN_STATE);
              const gws = await kvGet(env, K.GIVEAWAYS, []);
              gws.push({ id: String(Date.now()), title: text, participants: [], active: true, created: Date.now() });
              await kvPut(env, K.GIVEAWAYS, gws);
              return ctxBot.reply(`🎁 গিভওয়ে চালু: <b>${esc(text)}</b>`, { parse_mode: 'HTML', ...adminBackBtn });
            }
            if (aState === 'set_channel') {
              const uname = text.replace('@', '').trim();
              if (!/^[A-Za-z0-9_]{5,}$/.test(uname)) {
                return ctxBot.reply('❌ সঠিক ইউজারনেম দাও (যেমন: @mychannel)।', adminBackBtn);
              }
              await env.CONTACT_KV.delete(K.ADMIN_STATE);
              settings.channel = uname;
              await kvPut(env, K.SETTINGS, settings);
              return ctxBot.reply(`📢 চ্যানেল সেট: @${esc(uname)}`, adminBackBtn);
            }
          }
        }

        if (text.startsWith('/start')) {
          const param = text.split(' ')[1] || '';
          if (!isOwner && param.startsWith('ref_')) {
            const refId = param.slice(4);
            if (refId !== chatId) {
              const refs = await kvGet(env, `${K.REF}${refId}`, []);
              if (!refs.includes(chatId)) { refs.push(chatId); await kvPut(env, `${K.REF}${refId}`, refs); }
            }
          }
          if (!isOwner && !(await checkJoin(bot, settings, from.id))) {
            const g = joinGate(settings);
            return ctxBot.reply(g.text, { parse_mode: 'HTML', ...g.keyboard });
          }
          const isNew = await registerUser(from);
          if (isNew && !isOwner) {
            await bot.telegram.sendMessage(
              OWNER_ID,
              `🆕 নতুন ইউজার: <b>${esc(getDisplayName(from))}</b>${from.username ? ' (@' + esc(from.username) + ')' : ''}`,
              { parse_mode: 'HTML' }
            ).catch(() => {});
          }
          return handleAction(ctxBot, 'menu_home', chatId, from, isOwner);
        }

        if (text === '/menu') return handleAction(ctxBot, 'menu_home', chatId, from, isOwner);
        if (text === '/admin' && isOwner) return sendAdminPanel(ctxBot);

        if (!isOwner && !(await checkJoin(bot, settings, from.id))) {
          const g = joinGate(settings);
          return ctxBot.reply(g.text, { parse_mode: 'HTML', ...g.keyboard });
        }
        await registerUser(from);

        if (kbMap[text]) {
          return handleAction(ctxBot, kbMap[text], chatId, from, isOwner);
        }

        const mode = (await env.CONTACT_KV.get(`${K.STATE}${chatId}`)) || 'ai';
        if (mode === 'contact' && !isOwner) {
          const alert = await bot.telegram.sendMessage(
            OWNER_ID,
            `📩 <b>${esc(getDisplayName(from))}</b>${from.username ? ' (@' + esc(from.username) + ')' : ''} (Reply করে উত্তর দাও):`,
            { parse_mode: 'HTML' }
          );
          const fwd = await bot.telegram.forwardMessage(OWNER_ID, chatId, msg.message_id);
          await env.CONTACT_KV.put(`${K.TARGET}${fwd.message_id}`, chatId, { expirationTtl: TTL });
          await env.CONTACT_KV.put(`${K.TARGET}${alert.message_id}`, chatId, { expirationTtl: TTL });
          return ctxBot.reply('✅ মেসেজ পৌঁছেছে।', backBtn);
        }

        if (hasMedia && !text) {
          return ctxBot.reply('ছবি/ফাইল পাঠাতে 📩 যোগাযোগ বেছে নাও।', backBtn);
        }

        await ctxBot.sendChatAction('typing');
        const reply = await getGeminiResponse(env, chatId, text, isOwner, getDisplayName(from));
        try { await ctxBot.reply(reply, { parse_mode: 'Markdown', ...backBtn }); }
        catch { await ctxBot.reply(reply, backBtn); }
      });

      const update = await request.json();
      await bot.handleUpdate(update);
      return new Response('OK', { status: 200 });
    } catch (error) {
      console.error(error);
      return new Response('Error', { status: 500 });
    }
  },
};
