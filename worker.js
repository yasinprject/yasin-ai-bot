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
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  return name || from.username || 'Guest';
}
function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function mainMenu(isOwner, settings) {
  const f = settings?.features || {};
  const btns = [Markup.button.callback('🤖 AI-এর সাথে কথা বলো', 'menu_ai')];
  if (f.tutorials !== false) btns.push(Markup.button.callback('📚 টিউটোরিয়াল', 'menu_tutorials'));
  if (f.giveaway !== false) btns.push(Markup.button.callback('🎁 গিভওয়ে', 'menu_giveaway'));
  if (f.links !== false) btns.push(Markup.button.callback('🔗 আমার লিংকসমূহ', 'menu_links'));
  if (f.contact !== false) btns.push(Markup.button.callback('📩 যোগাযোগ', 'menu_contact'));
  if (f.about !== false) btns.push(Markup.button.callback('ℹ️ আমার সম্পর্কে', 'menu_about'));
  if (isOwner) {
    return Markup.inlineKeyboard([
      [Markup.button.callback('👑 অ্যাডমিন প্যানেল', 'admin_home')],
      [Markup.button.callback('🤖 AI-এর সাথে কথা বলো', 'menu_ai')],
    ]);
  }
  const rows = [];
  for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  return Markup.inlineKeyboard(rows);
}
const backBtn = Markup.inlineKeyboard([[Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]]);

function replyMenu(isOwner, settings) {
  if (isOwner) return Markup.keyboard([['👑 অ্যাডমিন প্যানেল', '🤖 AI']]).resize().persistent();
  const f = settings?.features || {};
  const btns = ['🤖 AI'];
  if (f.tutorials !== false) btns.push('📚 টিউটোরিয়াল');
  if (f.giveaway !== false) btns.push('🎁 গিভওয়ে');
  if (f.links !== false) btns.push('🔗 লিংকসমূহ');
  if (f.contact !== false) btns.push('📩 যোগাযোগ');
  if (f.about !== false) btns.push('ℹ️ আমার সম্পর্কে');
  const rows = [];
  for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  return Markup.keyboard(rows).resize().persistent();
}

function welcomeText(name, isOwner) {
  return isOwner
    ? `👑 <b>স্বাগতম, Yasin Adnan!</b>\n\nতোমার হাব বট প্রস্তুত। নিচের মেনু থেকে সব পরিচালনা করো।`
    : `🌟 <b>আসসালামু আলাইকুম, ${esc(name)}!</b>\n\n` +
      `আমি <b>Yasin Adnan</b>-এর অফিসিয়াল বট — তার সব যোগাযোগ, টিউটোরিয়াল আর গিভওয়ের একমাত্র ঠিকানা।\n\n` +
      `নিচের মেনু থেকে বেছে নাও 👇`;
}

const ABOUT_TEXT =
  `👨‍💻 <b>মোহাম্মদ ইয়াসিন আদনান</b>\n\n` +
  `🎓 ঢাকার জামিয়া আরাবিয়া হাজী ইউনুস কওমী মাদরাসায় পড়াশোনা করছেন, পাশাপাশি জেনারেল শিক্ষায়ও যুক্ত। গ্রামের বাড়ি ব্রাহ্মণবাড়িয়া জেলার বাঞ্ছারামপুর উপজেলার দরিকান্দি গ্রামে।\n\n` +
  `🔬 তিনি একজন প্রযুক্তিপ্রেমী ও AI গবেষক — কৃত্রিম বুদ্ধিমত্তা দিয়ে মানুষের বাস্তব সমস্যা সমাধান করাই তার লক্ষ্য।\n\n` +
  `💡 এই বটটি তারই তৈরি।`;

async function getGeminiResponse(env, chatId, userText, isOwner, userName) {
  if (!env.GEMINI_API_KEY) return '⚠️ API Key not found.';
  const apiKey = String(env.GEMINI_API_KEY).trim();
  const currentTime = new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka', dateStyle: 'full', timeStyle: 'medium' });
  const systemPrompt = `You are a state-of-the-art, highly intelligent, and professional AI assistant, identical in capability to ChatGPT or Google Gemini.
  CRITICAL REAL-TIME CONTEXT: Today is ${currentTime}. The current year is 2026. You do not have live internet access; if asked about very recent events, say your information may not be up to date. Do not state the date or time unless asked.
  YOUR CREATOR & IDENTITY (MEMORIZE THIS):
  - You were created and programmed exclusively by "Mohammad Yasin Adnan" (মোহাম্মদ ইয়াসিন আদনান). You are his personal AI project.
  - Yasin Adnan's Home: Darikandi village, Bancharampur upazila, Brahmanbaria district, Bangladesh.
  - Education: Currently studying at Jamia Arabia Haji Yunus Qawmi Madrasa in Dhaka, alongside general education.
  - Passion & Work: He is a student, tech enthusiast, and researcher deeply focused on Artificial Intelligence (AI).
  - His Goal: Instead of just seeing AI as technology, he focuses on solving real-life problems and making human life easier, faster, and more effective using AI.
  - IMPORTANT RULE ABOUT YOUR CREATOR: Do NOT recite his entire biography at once. Answer proportionally.
  USER PROFILE:
  ${isOwner
    ? 'You are talking DIRECTLY to your Owner and Creator, Yasin Adnan. Act as his personal, highly advanced AI assistant.'
    : `You are the official AI assistant of Yasin Adnan, currently helping a guest user named ${userName}. Be polite, professional, and very helpful.`}
  BEHAVIOR & FORMATTING RULES:
  1. Conversational & Natural: DO NOT use repetitive greetings. Jump straight into the helpful answer.
  2. Answer perfectly in fluent Bengali.
  3. Organize your answers beautifully with short paragraphs, bullet points, and appropriate emojis.
  4. 1-Click Copy: wrap important text, commands, links, or code in backticks.`;

  let history = await kvGet(env, `${K.HISTORY}${chatId}`, []);
  history.push({ role: 'user', parts: [{ text: userText }] });
  const requestBody = JSON.stringify({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: history,
    generationConfig: { temperature: 0.7, maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: 'low' } },
  });
  for (const model of ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-flash-lite']) {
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
  return '⚠️ দুঃখিত, AI এখন উত্তর দিতে পারছে না। একটু পরে আবার চেষ্টা করো।';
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
    text: `🚪 <b>প্রথমে আমাদের চ্যানেলে জয়েন করো!</b>\n\nবটটি ব্যবহার করতে হলে নিচের চ্যানেলে জয়েন করা বাধ্যতামূলক। জয়েন করে "✅ জয়েন করেছি" বাটনে চাপ দাও।`,
    keyboard: Markup.inlineKeyboard([
      [Markup.button.url('📢 চ্যানেলে জয়েন করো', `https://t.me/${ch}`)],
      [Markup.button.callback('✅ জয়েন করেছি', 'check_join')],
    ]),
  };
}


// ===== Auto-clear: previous messages delete when new arrives =====
async function clearOld(env, bot, chatId, keepIds = []) {
  const key = `msg_track_${chatId}`;
  let ids = [];
  try { const v = await env.CONTACT_KV.get(key); if (v) ids = JSON.parse(v); } catch {}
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
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') return new Response('🤖 Yasin Hub Bot is Running!', { status: 200 });
    try {
      const bot = new Telegraf(String(env.BOT_TOKEN).trim());
      const OWNER_ID = String(env.OWNER_ID).trim();
      const settings = await kvGet(env, K.SETTINGS, { forceJoin: false, channel: '' });

      async function registerUser(from) {
        const users = await kvGet(env, K.USERS, {});
        const id = String(from.id);
        const isNew = !users[id];
        users[id] = { name: getDisplayName(from), username: from.username || '', joined: users[id]?.joined || Date.now(), last: Date.now() };
        await kvPut(env, K.USERS, users);
        return isNew;
      }

      bot.on('callback_query', async (ctxBot) => {
        const data = ctxBot.callbackQuery.data;
        const from = ctxBot.from;
        const chatId = String(ctxBot.chat.id);
        const isOwner = chatId === OWNER_ID;
        wrapReply(env, bot, ctxBot, chatId);
        await ctxBot.answerCbQuery().catch(() => {});

        const banned = await kvGet(env, K.BANNED, []);
        if (!isOwner && banned.includes(chatId)) return ctxBot.reply('🚫 তুমি এই বট থেকে ব্যান হয়েছো।');
        if (!isOwner && data !== 'check_join' && !(await checkJoin(bot, settings, from.id))) {
          const g = joinGate(settings);
          return ctxBot.reply(g.text, { parse_mode: 'HTML', ...g.keyboard });
        }

        if (data === 'check_join') {
          if (await checkJoin(bot, settings, from.id)) {
            await registerUser(from);
            return ctxBot.reply(welcomeText(getDisplayName(from), isOwner), { parse_mode: 'HTML', ...mainMenu(isOwner, settings) });
          }
          const g2 = joinGate(settings); return ctxBot.reply('❌ এখনো জয়েন করোনি! আগে চ্যানেলে জয়েন করে তারপর চাপ দাও।', g2.keyboard);
        }
        const featureOf = { menu_tutorials: 'tutorials', menu_giveaway: 'giveaway', menu_links: 'links', menu_contact: 'contact', menu_about: 'about' };
        if (!isOwner && featureOf[data] && settings.features?.[featureOf[data]] === false) {
          return ctxBot.reply('🔒 এই ফিচারটি এখন বন্ধ আছে।', backBtn);
        }
        if (data === 'menu_home') {
          await env.CONTACT_KV.delete(`${K.STATE}${chatId}`);
          return ctxBot.reply(welcomeText(getDisplayName(from), isOwner), { parse_mode: 'HTML', ...mainMenu(isOwner, settings) });
        }
        if (data === 'menu_ai') {
          await env.CONTACT_KV.put(`${K.STATE}${chatId}`, 'ai');
          return ctxBot.reply('🤖 <b>AI মোড চালু!</b>\nযেকোনো প্রশ্ন করো।', { parse_mode: 'HTML', ...backBtn });
        }
        if (data === 'menu_contact') {
          if (isOwner) return ctxBot.reply('💡 তুমিই মালিক! ইউজারের মেসেজে Reply করলেই উত্তর যাবে।', backBtn);
          await env.CONTACT_KV.put(`${K.STATE}${chatId}`, 'contact');
          return ctxBot.reply('📩 <b>যোগাযোগ মোড</b>\n\nযা লিখবে তা সরাসরি Yasin Adnan-এর কাছে যাবে।', { parse_mode: 'HTML', ...backBtn });
        }
        if (data === 'menu_about') return ctxBot.reply(ABOUT_TEXT, { parse_mode: 'HTML', ...backBtn });
        if (data === 'menu_tutorials') {
          const tuts = await kvGet(env, K.TUTORIALS, []);
          if (!tuts.length) return ctxBot.reply('📚 এখনো কোনো টিউটোরিয়াল যোগ হয়নি। শীঘ্রই আসছে!', backBtn);
          const rows = tuts.map(t => [Markup.button.url(`📖 ${t.title}`, t.url)]);
          rows.push([Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]);
          return ctxBot.reply('📚 <b>টিউটোরিয়ালসমূহ</b>\nপছন্দেরটিতে চাপ দাও 👇', { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
        }
        if (data === 'menu_links') {
          const links = await kvGet(env, K.LINKS, []);
          if (!links.length) return ctxBot.reply('🔗 এখনো কোনো লিংক যোগ হয়নি।', backBtn);
          const rows = links.map(l => [Markup.button.url(`🔗 ${l.name}`, l.url)]);
          rows.push([Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]);
          return ctxBot.reply('🔗 <b>আমার সব লিংক এক জায়গায়</b> 👇', { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
        }
        if (data === 'menu_giveaway') {
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          const active = gws.filter(g => g.active);
          if (!active.length) return ctxBot.reply('🎁 এখন কোনো গিভওয়ে চলছে না। চোখ রাখো, শীঘ্রই আসবে!', backBtn);
          for (const g of active) {
            const joined = g.participants.includes(chatId);
            await ctxBot.reply(
              `🎁 <b>${esc(g.title)}</b>\n\n👥 অংশগ্রহণকারী: ${g.participants.length} জন\n` +
              (joined ? '✅ তুমি ইতিমধ্যে অংশ নিয়েছো। শুভকামনা!' : 'অংশ নিতে নিচের বাটনে চাপ দাও 👇'),
              { parse_mode: 'HTML', ...Markup.inlineKeyboard([
                ...(joined ? [] : [[Markup.button.callback('🎉 অংশ নাও', `gw_join_${g.id}`)]]),
                [Markup.button.callback('⬅️ মূল মেনু', 'menu_home')],
              ]) });
          }
          return;
        }
        if (data.startsWith('gw_join_')) {
          const id = data.slice(8);
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          const g = gws.find(x => x.id === id && x.active);
          if (!g) return ctxBot.reply('🎁 এই গিভওয়ে শেষ হয়ে গেছে।', backBtn);
          if (!g.participants.includes(chatId)) {
            g.participants.push(chatId);
            await kvPut(env, K.GIVEAWAYS, gws);
          }
          const me = await bot.telegram.getMe();
          return ctxBot.reply(
            `🎉 <b>অভিনন্দন! তুমি অংশ নিয়েছো।</b>\n\nবন্ধুদের আনলে জেতার সুযোগ বাড়বে! তোমার রেফারেল লিংক:\n<code>https://t.me/${me.username}?start=ref_${chatId}</code>`,
            { parse_mode: 'HTML', ...backBtn });
        }

        if (!isOwner) return;
        if (data === 'admin_home') {
          const users = await kvGet(env, K.USERS, {});
          return ctxBot.reply(
            `👑 <b>অ্যাডমিন প্যানেল</b>\n\n👥 মোট ইউজার: ${Object.keys(users).length}\n` +
            `🚪 চ্যানেল জয়েন বাধ্যতামূলক: ${settings.forceJoin ? '✅ চালু' : '❌ বন্ধ'}` +
            (settings.channel ? `\n📢 চ্যানেল: @${esc(settings.channel.replace('@', ''))}` : ''),
            { parse_mode: 'HTML', ...Markup.inlineKeyboard([
              [Markup.button.callback('📢 ব্রডকাস্ট', 'admin_broadcast'),
               Markup.button.callback('📊 পরিসংখ্যান', 'admin_stats')],
              [Markup.button.callback('📚 টিউটোরিয়াল যোগ', 'admin_add_tut'),
               Markup.button.callback('🔗 লিংক যোগ', 'admin_add_link')],
              [Markup.button.callback('🎁 গিভওয়ে তৈরি', 'admin_new_gw'),
               Markup.button.callback('🏆 বিজয়ী বাছাই', 'admin_draw')],
              [Markup.button.callback('🎛️ ফিচার নিয়ন্ত্রণ', 'admin_features')],
              [Markup.button.callback(settings.forceJoin ? '🚪 জয়েন শর্ত বন্ধ করো' : '🚪 জয়েন শর্ত চালু করো', 'admin_toggle_join'),
               Markup.button.callback('📢 চ্যানেল সেট করো', 'admin_set_channel')],
              [Markup.button.callback('⬅️ মূল মেনু', 'menu_home')],
            ]) });
        }
        if (data === 'admin_stats') {
          const users = await kvGet(env, K.USERS, {});
          const today = Object.values(users).filter(u => Date.now() - u.joined < 86400000).length;
          const tuts = await kvGet(env, K.TUTORIALS, []);
          const links = await kvGet(env, K.LINKS, []);
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          return ctxBot.reply(
            `📊 <b>পরিসংখ্যান</b>\n\n👥 মোট ইউজার: ${Object.keys(users).length}\n🆕 আজকের নতুন: ${today}\n` +
            `📚 টিউটোরিয়াল: ${tuts.length}\n🔗 লিংক: ${links.length}\n🎁 চলমান গিভওয়ে: ${gws.filter(g => g.active).length}`,
            { parse_mode: 'HTML', ...backBtn });
        }
        if (data === 'admin_features') {
          const f = settings.features || {};
          const row = (label, key) => [Markup.button.callback(`${f[key] === false ? '❌' : '✅'} ${label}`, `admin_feat_${key}`)];
          return ctxBot.reply('🎛️ <b>ফিচার নিয়ন্ত্রণ</b>\nইউজার কোন ফিচার দেখতে পারবে ঠিক করো। চ্যাট ও AI সবসময় চালু থাকবে।',
            { parse_mode: 'HTML', ...Markup.inlineKeyboard([
              ...row('📚 টিউটোরিয়াল', 'tutorials'),
              ...row('🎁 গিভওয়ে', 'giveaway'),
              ...row('🔗 লিংকসমূহ', 'links'),
              ...row('📩 যোগাযোগ', 'contact'),
              ...row('ℹ️ আমার সম্পর্কে', 'about'),
              [Markup.button.callback('⬅️ অ্যাডমিন প্যানেল', 'admin_home')],
            ]) });
        }
        if (data.startsWith('admin_feat_')) {
          const key = data.slice(11);
          settings.features = settings.features || {};
          settings.features[key] = settings.features[key] === false ? true : false;
          await kvPut(env, K.SETTINGS, settings);
          const f = settings.features;
          const row = (label, k) => [Markup.button.callback(`${f[k] === false ? '❌' : '✅'} ${label}`, `admin_feat_${k}`)];
          return ctxBot.reply('🎛️ <b>ফিচার নিয়ন্ত্রণ</b>\nইউজার কোন ফিচার দেখতে পারবে ঠিক করো। চ্যাট ও AI সবসময় চালু থাকবে।',
            { parse_mode: 'HTML', ...Markup.inlineKeyboard([
              ...row('📚 টিউটোরিয়াল', 'tutorials'),
              ...row('🎁 গিভওয়ে', 'giveaway'),
              ...row('🔗 লিংকসমূহ', 'links'),
              ...row('📩 যোগাযোগ', 'contact'),
              ...row('ℹ️ আমার সম্পর্কে', 'about'),
              [Markup.button.callback('⬅️ অ্যাডমিন প্যানেল', 'admin_home')],
            ]) });
        }
        if (data === 'admin_toggle_join') {
          settings.forceJoin = !settings.forceJoin;
          await kvPut(env, K.SETTINGS, settings);
          return ctxBot.reply(`🚪 চ্যানেল জয়েন শর্ত এখন ${settings.forceJoin ? '✅ চালু' : '❌ বন্ধ'}।` +
            (settings.forceJoin && !settings.channel ? '\n⚠️ আগে চ্যানেল সেট করো, নাহলে শর্ত কাজ করবে না।' : ''), backBtn);
        }
        const prompts = {
          admin_broadcast: ['broadcast', '📢 ব্রডকাস্ট মেসেজটি লেখো — সব ইউজারের কাছে যাবে।'],
          admin_add_tut: ['add_tut', '📚 টিউটোরিয়াল পাঠাও এই ফরম্যাটে:\n<code>শিরোনাম | লিংক</code>'],
          admin_add_link: ['add_link', '🔗 লিংক পাঠাও এই ফরম্যাটে:\n<code>নাম | লিংক</code>'],
          admin_new_gw: ['new_gw', '🎁 গিভওয়ের শিরোনাম লেখো (যেমন: ঈদ স্পেশাল গিভওয়ে — ৫০০ টাকা)।'],
          admin_set_channel: ['set_channel', '📢 চ্যানেলের ইউজারনেম লেখো (যেমন: @mychannel)।\n⚠️ বটটিকে সেই চ্যানেলের অ্যাডমিন করতে হবে।'],
        };
        if (prompts[data]) {
          await env.CONTACT_KV.put(K.ADMIN_STATE, prompts[data][0]);
          return ctxBot.reply(prompts[data][1], { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⬅️ অ্যাডমিন প্যানেল', 'admin_home')]]) });
        }
        if (data === 'admin_draw') {
          const gws = await kvGet(env, K.GIVEAWAYS, []);
          const g = gws.find(x => x.active);
          if (!g) return ctxBot.reply('🎁 চলমান কোনো গিভওয়ে নেই।', backBtn);
          if (!g.participants.length) return ctxBot.reply('🎁 এখনো কেউ অংশ নেয়নি।', backBtn);
          const winnerId = g.participants[Math.floor(Math.random() * g.participants.length)];
          g.active = false; g.winner = winnerId;
          await kvPut(env, K.GIVEAWAYS, gws);
          const users = await kvGet(env, K.USERS, {});
          const wname = users[winnerId]?.name || winnerId;
          await bot.telegram.sendMessage(winnerId,
            `🏆 <b>অভিনন্দন!</b>\n\nতুমি "<b>${esc(g.title)}</b>" গিভওয়ের বিজয়ী হয়েছো! 🎉\nপুরস্কারের জন্য Yasin Adnan তোমার সাথে যোগাযোগ করবেন।`,
            { parse_mode: 'HTML' }).catch(() => {});
          return ctxBot.reply(`🏆 বিজয়ী: <b>${esc(wname)}</b> (${g.participants.length} জনের মধ্য থেকে)\nবিজয়ীকে মেসেজ পাঠানো হয়েছে।`,
            { parse_mode: 'HTML', ...backBtn });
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
        // track user message so it clears with the next exchange
        try {
          const key = `msg_track_${chatId}`;
          const v = await env.CONTACT_KV.get(key);
          const ids = v ? JSON.parse(v) : [];
          ids.push(msg.message_id);
          await env.CONTACT_KV.put(key, JSON.stringify(ids), { expirationTtl: TTL });
        } catch {}

        if (isOwner && msg.reply_to_message) {
          const target = await env.CONTACT_KV.get(`${K.TARGET}${msg.reply_to_message.message_id}`);
          if (target) {
            try {
              await bot.telegram.copyMessage(target, chatId, msg.message_id);
              return ctxBot.reply('✅ উত্তর পাঠানো হয়েছে।');
            } catch { return ctxBot.reply('❌ পাঠানো যায়নি, ইউজার হয়তো বট ব্লক করেছে।'); }
          }
        }

        if (isOwner && text) {
          const aState = await env.CONTACT_KV.get(K.ADMIN_STATE);
          if (aState && !text.startsWith('/')) {
            await env.CONTACT_KV.delete(K.ADMIN_STATE);
            if (aState === 'broadcast') {
              const users = await kvGet(env, K.USERS, {});
              let ok = 0, fail = 0;
              for (const uid of Object.keys(users)) {
                try { await bot.telegram.sendMessage(uid, text); ok++; } catch { fail++; }
              }
              return ctxBot.reply(`📢 ব্রডকাস্ট শেষ!\n✅ পৌঁছেছে: ${ok}\n❌ ব্যর্থ: ${fail}`, backBtn);
            }
            if (aState === 'add_tut' || aState === 'add_link') {
              const [name, url] = text.split('|').map(s => s.trim());
              if (!name || !url || !url.startsWith('http')) {
                return ctxBot.reply('❌ ফরম্যাট ভুল। এমন হবে:\n<code>নাম | https://...</code>', { parse_mode: 'HTML' });
              }
              const key = aState === 'add_tut' ? K.TUTORIALS : K.LINKS;
              const list = await kvGet(env, key, []);
              list.push(aState === 'add_tut' ? { title: name, url } : { name, url });
              await kvPut(env, key, list);
              return ctxBot.reply(`✅ যোগ হয়েছে: ${name}`, backBtn);
            }
            if (aState === 'new_gw') {
              const gws = await kvGet(env, K.GIVEAWAYS, []);
              gws.push({ id: String(Date.now()), title: text, participants: [], active: true, created: Date.now() });
              await kvPut(env, K.GIVEAWAYS, gws);
              return ctxBot.reply(`🎁 গিভওয়ে চালু হয়েছে: <b>${esc(text)}</b>`, { parse_mode: 'HTML', ...backBtn });
            }
            if (aState === 'set_channel') {
              settings.channel = text.replace('@', '').trim();
              await kvPut(env, K.SETTINGS, settings);
              return ctxBot.reply(`📢 চ্যানেল সেট হয়েছে: @${esc(settings.channel)}\nমনে রেখো, বটকে চ্যানেলের অ্যাডমিন করতে হবে।`, backBtn);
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
            await bot.telegram.sendMessage(OWNER_ID,
              `🆕 নতুন ইউজার: <b>${esc(getDisplayName(from))}</b>${from.username ? ' (@' + esc(from.username) + ')' : ''}`,
              { parse_mode: 'HTML' }).catch(() => {});
          }
          await env.CONTACT_KV.delete(`${K.STATE}${chatId}`);
          await ctxBot.reply(welcomeText(getDisplayName(from), isOwner), { parse_mode: 'HTML', ...replyMenu(isOwner, settings) });
          return ctxBot.reply('👇', mainMenu(isOwner, settings));
        }
        if (text === '/menu') {
          await env.CONTACT_KV.delete(`${K.STATE}${chatId}`);
          await ctxBot.reply(welcomeText(getDisplayName(from), isOwner), { parse_mode: 'HTML', ...replyMenu(isOwner, settings) });
          return ctxBot.reply('👇', mainMenu(isOwner, settings));
        }
        if (text === '/admin' && isOwner) {
          return ctxBot.reply('👑 অ্যাডমিন প্যানেল খুলতে নিচের বাটনে চাপ দাও 👇',
            Markup.inlineKeyboard([[Markup.button.callback('👑 অ্যাডমিন প্যানেল', 'admin_home')]]));
        }

        if (!isOwner && !(await checkJoin(bot, settings, from.id))) {
          const g = joinGate(settings);
          return ctxBot.reply(g.text, { parse_mode: 'HTML', ...g.keyboard });
        }
        await registerUser(from);

        const kbMap = { '👑 অ্যাডমিন প্যানেল': 'admin_home', '🤖 AI': 'menu_ai', '📚 টিউটোরিয়াল': 'menu_tutorials',
          '🎁 গিভওয়ে': 'menu_giveaway', '🔗 লিংকসমূহ': 'menu_links', '📩 যোগাযোগ': 'menu_contact', 'ℹ️ আমার সম্পর্কে': 'menu_about' };
        if (kbMap[text]) {
          // simulate callback by sending the same content
          const fake = { ...ctxBot, callbackQuery: { data: kbMap[text] }, from, chat: msg.chat,
            answerCbQuery: async () => {} };
          // reuse: directly handle common ones
          if (kbMap[text] === 'menu_ai') {
            await env.CONTACT_KV.put(`${K.STATE}${chatId}`, 'ai');
            return ctxBot.reply('🤖 <b>AI মোড চালু!</b>\nযেকোনো প্রশ্ন করো।', { parse_mode: 'HTML', ...backBtn });
          }
          if (kbMap[text] === 'admin_home' && isOwner) {
            return ctxBot.reply('👑 অ্যাডমিন প্যানেল খুলতে চাপ দাও 👇',
              Markup.inlineKeyboard([[Markup.button.callback('👑 অ্যাডমিন প্যানেল', 'admin_home')]]));
          }
          if (kbMap[text] === 'menu_about') return ctxBot.reply(ABOUT_TEXT, { parse_mode: 'HTML', ...backBtn });
          if (kbMap[text] === 'menu_contact' && !isOwner) {
            await env.CONTACT_KV.put(`${K.STATE}${chatId}`, 'contact');
            return ctxBot.reply('📩 <b>যোগাযোগ মোড</b>\n\nযা লিখবে তা সরাসরি Yasin Adnan-এর কাছে যাবে।', { parse_mode: 'HTML', ...backBtn });
          }
          if (kbMap[text] === 'menu_tutorials') {
            const tuts = await kvGet(env, K.TUTORIALS, []);
            if (!tuts.length) return ctxBot.reply('📚 এখনো কোনো টিউটোরিয়াল যোগ হয়নি। শীঘ্রই আসছে!', backBtn);
            const rows = tuts.map(t => [Markup.button.url(`📖 ${t.title}`, t.url)]);
            rows.push([Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]);
            return ctxBot.reply('📚 <b>টিউটোরিয়ালসমূহ</b> 👇', { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
          }
          if (kbMap[text] === 'menu_links') {
            const links = await kvGet(env, K.LINKS, []);
            if (!links.length) return ctxBot.reply('🔗 এখনো কোনো লিংক যোগ হয়নি।', backBtn);
            const rows = links.map(l => [Markup.button.url(`🔗 ${l.name}`, l.url)]);
            rows.push([Markup.button.callback('⬅️ মূল মেনু', 'menu_home')]);
            return ctxBot.reply('🔗 <b>আমার সব লিংক এক জায়গায়</b> 👇', { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
          }
          if (kbMap[text] === 'menu_giveaway') {
            const gws = await kvGet(env, K.GIVEAWAYS, []);
            const active = gws.filter(g => g.active);
            if (!active.length) return ctxBot.reply('🎁 এখন কোনো গিভওয়ে চলছে না। চোখ রাখো, শীঘ্রই আসবে!', backBtn);
            for (const g of active) {
              const joined = g.participants.includes(chatId);
              await ctxBot.reply(`🎁 <b>${esc(g.title)}</b>\n\n👥 অংশগ্রহণকারী: ${g.participants.length} জন\n` +
                (joined ? '✅ তুমি ইতিমধ্যে অংশ নিয়েছো।' : 'অংশ নিতে চাপ দাও 👇'),
                { parse_mode: 'HTML', ...Markup.inlineKeyboard([
                  ...(joined ? [] : [[Markup.button.callback('🎉 অংশ নাও', `gw_join_${g.id}`)]]),
                  [Markup.button.callback('⬅️ মূল মেনু', 'menu_home')],
                ]) });
            }
            return;
          }
        }

        const mode = await env.CONTACT_KV.get(`${K.STATE}${chatId}`) || 'ai';
        if (mode === 'contact' && !isOwner) {
          const alert = await bot.telegram.sendMessage(OWNER_ID,
            `📩 <b>${esc(getDisplayName(from))}</b>${from.username ? ' (@' + esc(from.username) + ')' : ''} এর মেসেজ (Reply করে উত্তর দাও):`,
            { parse_mode: 'HTML' });
          const fwd = await bot.telegram.forwardMessage(OWNER_ID, chatId, msg.message_id);
          await env.CONTACT_KV.put(`${K.TARGET}${fwd.message_id}`, chatId, { expirationTtl: TTL });
          await env.CONTACT_KV.put(`${K.TARGET}${alert.message_id}`, chatId, { expirationTtl: TTL });
          return ctxBot.reply('✅ মেসেজ Yasin Adnan-এর কাছে পৌঁছেছে।');
        }

        if (hasMedia && !text) {
          return ctxBot.reply('আমি শুধু টেক্সট পড়তে পারি। ছবি/ফাইল পাঠাতে মেনু থেকে 📩 যোগাযোগ বেছে নাও।', backBtn);
        }
        await ctxBot.sendChatAction('typing');
        const reply = await getGeminiResponse(env, chatId, text, isOwner, getDisplayName(from));
        try { await ctxBot.reply(reply, { parse_mode: 'Markdown' }); }
        catch { await ctxBot.reply(reply); }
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
