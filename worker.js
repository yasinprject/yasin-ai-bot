import { Telegraf, Markup } from 'telegraf';

const CONFIG = {
  KV_STATE: 'state_',
  KV_HISTORY: 'history_',
  KV_TARGET: 'target_',
  KV_MSG_TRACK: 'msg_track_', 
  KV_LAST_MSG: 'last_msg_',   
  KV_OWNER_TARGET: 'owner_target_', 
  EXPIRATION_TTL: 7 * 24 * 60 * 60,
};

// ==========================================
// প্রিমিয়াম কীবোর্ড মেনু
// ==========================================
const MAIN_MENU = Markup.keyboard([
  ['🤖 AI Mode', '📞 Contact Mode'],
  ['🔄 Reset Bot', 'ℹ️ About Developer'] // About বাটনটি আপডেট করা হয়েছে
]).resize();

function getDisplayName(from) {
  if (!from) return 'Guest';
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  return name || from.username || 'Guest';
}

// স্ক্রিন ক্লিয়ার করার জন্য মেসেজ ট্র্যাকার
async function trackMessages(env, chatId, newIds) {
  try {
    const key = `${CONFIG.KV_MSG_TRACK}${chatId}`;
    let listStr = await env.CONTACT_KV.get(key);
    let list = listStr ? JSON.parse(listStr) : [];
    list.push(...newIds);
    list = [...new Set(list)];
    if (list.length > 500) list = list.slice(-500); 
    await env.CONTACT_KV.put(key, JSON.stringify(list), { expirationTtl: CONFIG.EXPIRATION_TTL });
  } catch (e) {}
}

// ==========================================
// AI (Yasin's Persona) — FreeGG primary, Gemini fallback
// ==========================================
async function getAIResponse(env, chatId, userText, isOwner, userName) {
  if (env.FREEGG_API_KEY) {
    const reply = await getFreeGGResponse(env, chatId, userText, isOwner, userName);
    if (reply) return reply;
  }
  return getGeminiResponse(env, chatId, userText, isOwner, userName);
}


function buildSystemPrompt(isOwner, userName) {
  const currentTime = new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka', dateStyle: 'full', timeStyle: 'medium' });
  return `You are a state-of-the-art, highly intelligent, and professional AI assistant, identical in capability to ChatGPT or Google Gemini. You are connected to the live internet.

  CRITICAL REAL-TIME CONTEXT: Today is ${currentTime}. The current year is 2026. Use your Google Search tool for current events. Do not state the date or time unless asked.

  YOUR CREATOR & IDENTITY (MEMORIZE THIS):
  - You were created and programmed exclusively by "Mohammad Yasin Adnan" (মোহাম্মদ ইয়াসিন আদনান). You are his personal AI project.
  - Yasin Adnan's Home: Darikandi village, Bancharampur upazila, Brahmanbaria district, Bangladesh.
  - Education: Currently studying at Jamia Arabia Haji Yunus Qawmi Madrasa in Dhaka, alongside general education.
  - Passion & Work: He is a student, tech enthusiast, and researcher deeply focused on Artificial Intelligence (AI).
  - His Goal: Instead of just seeing AI as technology, he focuses on solving real-life problems and making human life easier, faster, and more effective using AI. He combines technology, digital creativity, and human welfare.
  - Fun Fact: You (this AI bot) are a live example of his AI projects and dedication.
  - IMPORTANT RULE ABOUT YOUR CREATOR: Do NOT recite his entire biography at once. Answer proportionally. If the user asks "Who made you?", just say Yasin Adnan. If they ask about his education, only mention his education. Be conversational, proud to be his creation, and natural.

  USER PROFILE:
  ${isOwner ?
    `You are talking DIRECTLY to your Owner and Creator, Yasin Adnan. Act as his personal, highly advanced AI assistant. Speak naturally, respectfully, and be highly productive.` :
    `You are the official AI assistant of Yasin Adnan, currently helping a guest user named ${userName}. Be polite, professional, and very helpful.`}

  BEHAVIOR & FORMATTING RULES:
  1. Conversational & Natural: DO NOT use repetitive greetings (like saying "Hello" or "Assalamualaikum" in every response). Jump straight into the helpful answer.
  2. Answer perfectly in fluent Bengali.
  3. Organize your answers beautifully with short paragraphs, bullet points, and appropriate emojis.
  4. 1-Click Copy: If there is any important text, command, link, or code, ALWAYS wrap it in backticks (\`text\`) for 1-click copying.`;
}

async function getFreeGGResponse(env, chatId, userText, isOwner, userName) {
  try {
    let history = [];
    try {
      const histStr = await env.CONTACT_KV.get(`${CONFIG.KV_HISTORY}${chatId}`);
      if (histStr) history = JSON.parse(histStr);
    } catch (e) {}

    const input = history.map(h => ({
      role: h.role === 'model' ? 'assistant' : 'user',
      content: h.parts?.[0]?.text || ''
    })).filter(m => m.content);
    input.push({ role: 'user', content: userText });

    const response = await fetch('https://freegg.app/v1/responses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${String(env.FREEGG_API_KEY).trim()}`,
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      body: JSON.stringify({
        model: env.FREEGG_MODEL || 'gpt-6.1-sol',
        instructions: buildSystemPrompt(isOwner, userName),
        input,
        max_output_tokens: 2048
      })
    });

    if (!response.ok) return null;
    const data = await response.json();
    let aiReply = data.output_text || '';
    if (!aiReply && Array.isArray(data.output)) {
      for (const item of data.output) {
        for (const part of (item.content || [])) {
          if (part.type === 'output_text' && part.text) aiReply += part.text;
        }
      }
    }
    if (!aiReply) return null;

    history.push({ role: "user", parts: [{ text: userText }] });
    history.push({ role: "model", parts: [{ text: aiReply }] });
    if (history.length > 20) history = history.slice(-20);
    await env.CONTACT_KV.put(`${CONFIG.KV_HISTORY}${chatId}`, JSON.stringify(history), { expirationTtl: CONFIG.EXPIRATION_TTL });
    return aiReply;
  } catch (e) {
    return null;
  }
}

async function getGeminiResponse(env, chatId, userText, isOwner, userName) {
  if (!env.GEMINI_API_KEY) return "⚠️ API Key not found.";

  const apiKey = String(env.GEMINI_API_KEY).trim();
  const currentTime = new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka', dateStyle: 'full', timeStyle: 'medium' });

  // =====================================================================
  // ম্যাজিক প্রম্পট: এখানে এআইকে আপনার সম্পর্কে সবকিছু শেখানো হয়েছে
  // =====================================================================
  const systemPrompt = `You are a state-of-the-art, highly intelligent, and professional AI assistant, identical in capability to ChatGPT or Google Gemini. You are connected to the live internet.

  CRITICAL REAL-TIME CONTEXT: Today is ${currentTime}. The current year is 2026. Use your Google Search tool for current events. Do not state the date or time unless asked.

  YOUR CREATOR & IDENTITY (MEMORIZE THIS):
  - You were created and programmed exclusively by "Mohammad Yasin Adnan" (মোহাম্মদ ইয়াসিন আদনান). You are his personal AI project.
  - Yasin Adnan's Home: Darikandi village, Bancharampur upazila, Brahmanbaria district, Bangladesh.
  - Education: Currently studying at Jamia Arabia Haji Yunus Qawmi Madrasa in Dhaka, alongside general education.
  - Passion & Work: He is a student, tech enthusiast, and researcher deeply focused on Artificial Intelligence (AI). 
  - His Goal: Instead of just seeing AI as technology, he focuses on solving real-life problems and making human life easier, faster, and more effective using AI. He combines technology, digital creativity, and human welfare.
  - Fun Fact: You (this AI bot) are a live example of his AI projects and dedication.
  - IMPORTANT RULE ABOUT YOUR CREATOR: Do NOT recite his entire biography at once. Answer proportionally. If the user asks "Who made you?", just say Yasin Adnan. If they ask about his education, only mention his education. Be conversational, proud to be his creation, and natural.

  USER PROFILE:
  ${isOwner ? 
    `You are talking DIRECTLY to your Owner and Creator, Yasin Adnan. Act as his personal, highly advanced AI assistant. Speak naturally, respectfully, and be highly productive.` : 
    `You are the official AI assistant of Yasin Adnan, currently helping a guest user named ${userName}. Be polite, professional, and very helpful.`}

  BEHAVIOR & FORMATTING RULES:
  1. Conversational & Natural: DO NOT use repetitive greetings (like saying "Hello" or "Assalamualaikum" in every response). Jump straight into the helpful answer.
  2. Answer perfectly in fluent Bengali.
  3. Organize your answers beautifully with short paragraphs, bullet points, and appropriate emojis.
  4. 1-Click Copy: If there is any important text, command, link, or code, ALWAYS wrap it in backticks (\`text\`) for 1-click copying.`;

  let history = [];
  try {
    const histStr = await env.CONTACT_KV.get(`${CONFIG.KV_HISTORY}${chatId}`);
    if (histStr) history = JSON.parse(histStr);
  } catch (e) {}

  history.push({ role: "user", parts: [{ text: userText }] });

  const requestBody = JSON.stringify({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: history,
    tools: [{ googleSearch: {} }], // লাইভ ইন্টারনেট যুক্ত
    generationConfig: { temperature: 0.7 }
  });

  const modelsToTry = [
    'gemini-flash-latest',
    'gemini-flash-lite-latest',
    'gemini-2.0-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash'
  ];

  let lastError = "";

  for (const model of modelsToTry) {
    const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody
      });

      if (response.ok) {
        const data = await response.json();
        const aiReply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        
        if (aiReply) {
          history.push({ role: "model", parts: [{ text: aiReply }] });
          if (history.length > 20) history = history.slice(-20);
          await env.CONTACT_KV.put(`${CONFIG.KV_HISTORY}${chatId}`, JSON.stringify(history), { expirationTtl: CONFIG.EXPIRATION_TTL });
          return aiReply;
        }
      } else {
        lastError = await response.text();
        continue; 
      }
    } catch (error) {
      lastError = error.message;
      continue;
    }
  }

  return `⚠️ **Google AI Error (All fallback models failed):**\n\n${lastError}`;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') return new Response('🤖 Yasin AI Bot is Running!', { status: 200 });

    try {
      const botToken = String(env.BOT_TOKEN).trim();
      const bot = new Telegraf(botToken);
      const OWNER_ID = String(env.OWNER_ID).trim();

      bot.on('message', async (ctxBot) => {
        const msg = ctxBot.message;
        const chat = msg.chat;
        const from = msg.from;

        if (chat.type !== 'private') return;

        const chatId = String(chat.id);
        const msgId = msg.message_id;
        const text = msg.text || '';
        const isOwner = (chatId === OWNER_ID);
        const hasMedia = !!(msg.photo || msg.video || msg.document || msg.audio || msg.voice || msg.sticker || msg.animation);
        const displayName = getDisplayName(from);

        await trackMessages(env, chatId, [msgId]);

        // ==========================================
        // ১. Owner Forward & Reply Logic
        // ==========================================
        if (isOwner) {
          let targetUserId = null;
          const isReply = !!msg.reply_to_message;
          const isForward = !!(msg.forward_origin || msg.forward_date || msg.forward_from || msg.forward_from_chat);

          if (isReply) {
            const repliedId = msg.reply_to_message.message_id;
            targetUserId = await env.CONTACT_KV.get(`${CONFIG.KV_TARGET}${repliedId}`);
            if (targetUserId) {
              await env.CONTACT_KV.put(CONFIG.KV_OWNER_TARGET, targetUserId, { expirationTtl: CONFIG.EXPIRATION_TTL });
            }
          } else if (isForward) {
            targetUserId = await env.CONTACT_KV.get(CONFIG.KV_OWNER_TARGET);
          }

          if (isReply || isForward) {
            if (!targetUserId) {
              const warn = await ctxBot.reply('⚠️ ফরোয়ার্ড করার আগে ইউজারের কোনো মেসেজে একবার Reply করে টার্গেট সেট করুন।', MAIN_MENU);
              await trackMessages(env, chatId, [warn.message_id]);
              return;
            }
            try {
              await ctxBot.telegram.copyMessage(targetUserId, chatId, msgId);
              const sent = await ctxBot.reply('✅ মেসেজটি ইউজারের কাছে পাঠানো হয়েছে।', MAIN_MENU);
              await trackMessages(env, chatId, [sent.message_id]);
              return;
            } catch (err) {
              const fail = await ctxBot.reply('❌ মেসেজ পাঠানো যায়নি। সম্ভবত User বটটি ব্লক করেছেন।', MAIN_MENU);
              await trackMessages(env, chatId, [fail.message_id]);
              return;
            }
          }
        }

        // ==========================================
        // ২. Powerful Reset (Clear Screen)
        // ==========================================
        if (text === '🔄 Reset Bot') {
          await ctxBot.sendChatAction('typing');
          
          const trackKey = `${CONFIG.KV_MSG_TRACK}${chatId}`;
          let msgIds = [];
          try {
            const listStr = await env.CONTACT_KV.get(trackKey);
            if (listStr) msgIds = JSON.parse(listStr);
          } catch (e) {}

          msgIds.push(msg.message_id);
          
          if (msgIds.length > 0) {
            for (let i = 0; i < msgIds.length; i += 100) {
              const chunk = msgIds.slice(i, i + 100);
              try {
                await ctxBot.telegram.deleteMessages(chatId, chunk);
              } catch (e) {
                for (const id of chunk) {
                  try { await ctxBot.telegram.deleteMessage(chatId, id); } catch (err) {}
                }
              }
            }
          }

          await env.CONTACT_KV.delete(`${CONFIG.KV_STATE}${chatId}`);
          await env.CONTACT_KV.delete(`${CONFIG.KV_HISTORY}${chatId}`);
          await env.CONTACT_KV.delete(`${CONFIG.KV_LAST_MSG}${chatId}`);
          await env.CONTACT_KV.delete(trackKey);

          const welcomeMsg = isOwner
            ? `Hello **Owner** (Yasin Adnan)! 👋\n\nScreen completely cleared. Your Owner panel is active.`
            : `Hello **${displayName}**! 👋\n\nScreen completely cleared. I am the official bot of Yasin Adnan.\nPlease select a mode below:`;

          const sent = await ctxBot.reply(welcomeMsg, { parse_mode: 'Markdown', ...MAIN_MENU });
          await trackMessages(env, chatId, [sent.message_id]);
          return;
        }

        // ==========================================
        // ৩. Commands & Premium About Section
        // ==========================================
        if (text === '/start') {
          await env.CONTACT_KV.delete(`${CONFIG.KV_STATE}${chatId}`);
          await env.CONTACT_KV.delete(`${CONFIG.KV_HISTORY}${chatId}`);
          
          const welcomeMsg = isOwner
            ? `Hello **Owner** (Yasin Adnan)! 👋\n\nYour Owner panel is active.`
            : `Hello **${displayName}**! 👋\n\nI am the official bot of Yasin Adnan.\nPlease select a mode below:`;

          const sent = await ctxBot.reply(welcomeMsg, { parse_mode: 'Markdown', ...MAIN_MENU });
          await trackMessages(env, chatId, [sent.message_id]);
          return;
        }

        if (text === 'ℹ️ About Developer') {
          const aboutText = `👨‍💻 **About the Developer**\n\n` +
            `এই চমৎকার AI বটটি সম্পূর্ণ নিজস্ব উদ্যোগে তৈরি করেছেন **মোহাম্মদ ইয়াসিন আদনান**।\n\n` +
            `🎓 **শিক্ষাজীবন ও পরিচয়:**\nতিনি ঢাকার জামিয়া আরাবিয়া হাজী ইউনুস কওমী মাদরাসায় পড়াশোনা করছেন এবং পাশাপাশি জেনারেল শিক্ষায়ও যুক্ত আছেন। তাঁর গ্রামের বাড়ি ব্রাহ্মণবাড়িয়া জেলার বাঞ্ছারামপুর উপজেলার দরিকান্দি গ্রামে।\n\n` +
            `🔬 **লক্ষ্য ও ভিশন:**\nতিনি একজন অনুসন্ধিৎসু শিক্ষার্থী, প্রযুক্তিপ্রেমী ও AI গবেষক। কৃত্রিম বুদ্ধিমত্তাকে কাজে লাগিয়ে মানুষের বাস্তব জীবনের সমস্যা সমাধান করা এবং ডিজিটাল জগৎকে মানুষের কল্যাণে ব্যবহার করাই তাঁর মূল লক্ষ্য।\n\n` +
            `💡 *এই বটটি তাঁর সৃজনশীলতা, প্রযুক্তি জ্ঞান ও AI নিয়ে গবেষণার একটি অনন্য নিদর্শন।*`;

          const sent = await ctxBot.reply(aboutText, { parse_mode: 'Markdown', ...MAIN_MENU });
          await trackMessages(env, chatId, [sent.message_id]);
          return;
        }

        if (text === '🤖 AI Mode') {
          await env.CONTACT_KV.put(`${CONFIG.KV_STATE}${chatId}`, 'ai');
          const sent = await ctxBot.reply('🤖 **AI Mode Active!**\nAsk me anything you want. I can also tell you about my creator, Yasin Adnan!', { parse_mode: 'Markdown', ...MAIN_MENU });
          await trackMessages(env, chatId, [sent.message_id]);
          return;
        }

        if (text === '📞 Contact Mode') {
          if (isOwner) {
            const sent = await ctxBot.reply('💡 You are the Owner! No need to forward messages. You can use AI directly.', MAIN_MENU);
            await trackMessages(env, chatId, [sent.message_id]);
            return;
          }
          await env.CONTACT_KV.put(`${CONFIG.KV_STATE}${chatId}`, 'contact');
          const sent = await ctxBot.reply('📞 **Contact Mode Active!**\n\nWhatever you send here will be directly forwarded to Yasin Adnan. *(Previous messages will auto-delete to keep the chat clean)*.', { parse_mode: 'Markdown', ...MAIN_MENU });
          await trackMessages(env, chatId, [sent.message_id]);
          return;
        }

        // ==========================================
        // ৪. Message Processing
        // ==========================================
        const currentMode = await env.CONTACT_KV.get(`${CONFIG.KV_STATE}${chatId}`) || 'ai';
        await ctxBot.sendChatAction('typing');

        if (currentMode === 'ai' || isOwner) {
          if (hasMedia && !text) {
             const sent = await ctxBot.reply('আমি শুধু টেক্সট পড়তে পারি। ছবি বা ফাইল পাঠাতে "📞 Contact Mode" ব্যবহার করুন।', MAIN_MENU);
             await trackMessages(env, chatId, [sent.message_id]);
             return;
          }

          const aiResponse = await getAIResponse(env, chatId, text || "(Media with text)", isOwner, displayName);
          let sentBotMsg;
          try {
            sentBotMsg = await ctxBot.reply(aiResponse, { parse_mode: 'Markdown', ...MAIN_MENU });
          } catch (e) {
            sentBotMsg = await ctxBot.reply(aiResponse, MAIN_MENU);
          }
          await trackMessages(env, chatId, [sentBotMsg.message_id]);
          return;
        }

        if (currentMode === 'contact') {
          const lastMsgStr = await env.CONTACT_KV.get(`${CONFIG.KV_LAST_MSG}${chatId}`);
          if (lastMsgStr) {
            try {
              const lastMsg = JSON.parse(lastMsgStr);
              await ctxBot.telegram.deleteMessage(chatId, lastMsg.userMsgId).catch(() => {});
              await ctxBot.telegram.deleteMessage(chatId, lastMsg.botReplyId).catch(() => {});
            } catch (err) {}
          }

          const ownerAlertText = `📩 <b>Message from User:</b> ${displayName}`;
          const alertMsg = await ctxBot.telegram.sendMessage(OWNER_ID, ownerAlertText, { parse_mode: 'HTML' });
          const fwdMsg = await ctxBot.telegram.forwardMessage(OWNER_ID, chatId, msgId);

          await env.CONTACT_KV.put(`${CONFIG.KV_TARGET}${fwdMsg.message_id}`, chatId, { expirationTtl: CONFIG.EXPIRATION_TTL });
          await env.CONTACT_KV.put(`${CONFIG.KV_TARGET}${alertMsg.message_id}`, chatId, { expirationTtl: CONFIG.EXPIRATION_TTL });

          const botReply = await ctxBot.reply('✅ Message sent to Yasin Adnan successfully.', MAIN_MENU);
          
          await env.CONTACT_KV.put(`${CONFIG.KV_LAST_MSG}${chatId}`, JSON.stringify({
            userMsgId: msgId,
            botReplyId: botReply.message_id
          }));
          
          await trackMessages(env, chatId, [botReply.message_id]);
        }
      });

      const update = await request.json();
      await bot.handleUpdate(update);
      return new Response('OK', { status: 200 });
    } catch (error) {
      console.error(error);
      return new Response('Error', { status: 500 });
    }
  }
};
