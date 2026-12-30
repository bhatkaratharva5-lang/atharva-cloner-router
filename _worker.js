/**
 * AtharvaBotClonerHub — Full-Depth 16-Template Webhook Router
 * Worker Name: atharva-cloner-router
 * KV Binding:  CLONER_KV
 * URL Format:  https://atharva-cloner-router.bhatkaratharva5.workers.dev/<tpl_id>/<bot_token>/<owner_id>
 */

const FOOTER = "\n\n━━━━━━━━━━━━━━━\n⚡ Powered By: @AtharvaBotClonerBot";
const DEFAULT_MAIN_FSUB = []; // Optional: ["@PrimeVault_Official"] agar mandatory rakhna ho

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // --- Proxy route for TBC (bypasses TBC's block on api.telegram.org/setWebhook) ---
    if (url.pathname === "/register") {
      const rTpl = url.searchParams.get("tpl_id");
      const rToken = url.searchParams.get("token");
      const rOwner = url.searchParams.get("owner_id");
      if (!rTpl || !rToken || !rOwner) {
        return Response.json(
          { ok: false, description: "Missing tpl_id, token, or owner_id" },
          { status: 400 }
        );
      }
      const webhookUrl = `${url.origin}/${rTpl}/${rToken}/${rOwner}`;
      const res = await fetch(
        `https://api.telegram.org/bot${rToken}/setWebhook?url=${encodeURIComponent(webhookUrl)}`
      );
      const result = await res
        .json()
        .catch(() => ({ ok: false, description: "Invalid Telegram response" }));
      return Response.json(result);
    }

    if (request.method !== "POST") {
      return new Response("atharva-cloner-router v2 (Full-Depth 16 Templates + KV) Running ✅", {
        status: 200,
      });
    }

    const parts = url.pathname.split("/").filter(Boolean);
    const [tplId, token, ownerId] = parts;
    if (!tplId || !token) return new Response("OK");

    let update;
    try {
      update = await request.json();
    } catch {
      return new Response("OK");
    }

    const kv = env.CLONER_KV;
    const botId = token.split(":")[0]; // Isolated KV namespace per cloned bot

    // --- Telegram API Helper ---
    const tg = async (method, body) => {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return res.json().catch(() => ({ ok: false }));
    };

    // --- KV Helpers (Isolated per cloned bot) ---
    const getJSON = async (key, fallback = null) => {
      if (!kv) return fallback;
      const val = await kv.get(`${botId}:${key}`);
      return val ? JSON.parse(val) : fallback;
    };
    const putJSON = async (key, val) => {
      if (!kv) return;
      await kv.put(`${botId}:${key}`, JSON.stringify(val));
    };

    const msg = update.message || update.channel_post;
    const cb = update.callback_query;
    const chatId = msg?.chat?.id || cb?.message?.chat?.id;
    const msgId = msg?.message_id || cb?.message?.message_id;
    const userId = String(msg?.from?.id || cb?.from?.id || "");
    const firstName = msg?.from?.first_name || cb?.from?.first_name || "User";
    const text = (msg?.text || msg?.caption || "").trim();
    const data = cb?.data || "";
    const isPrivate = (msg?.chat?.type || cb?.message?.chat?.type) === "private";
    const isOwner = ownerId && userId === String(ownerId);

    const send = (t, extra = {}) =>
      tg("sendMessage", {
        chat_id: chatId,
        text: t + FOOTER,
        parse_mode: "Markdown",
        disable_web_page_preview: true,
        ...extra,
      });

    const editOrSend = (t, extra = {}) => {
      if (cb?.message?.message_id) {
        return tg("editMessageText", {
          chat_id: chatId,
          message_id: cb.message.message_id,
          text: t + FOOTER,
          parse_mode: "Markdown",
          disable_web_page_preview: true,
          ...extra,
        });
      }
      return send(t, extra);
    };

    const answerCb = (t = "", alert = false) =>
      cb ? tg("answerCallbackQuery", { callback_query_id: cb.id, text: t, show_alert: alert }) : null;

    // Cache bot username once
    const getBotUsername = async () => {
      let uname = await getJSON("bot_username", "");
      if (!uname) {
        const me = await tg("getMe", {});
        if (me.ok && me.result?.username) {
          uname = me.result.username;
          await putJSON("bot_username", uname);
        }
      }
      return uname;
    };

    // Track Users (Private Chats)
    if (userId && isPrivate && !update.channel_post) {
      const users = await getJSON("users", []);
      if (!users.includes(userId)) {
        users.push(userId);
        await putJSON("users", users);
      }
    }

    // Load Bot Config
    const cfg = await getJSON("config", {
      maint: false,
      fsub: [],
      welcome: "",
      reactions: ["🔥", "❤️", "👍", "⚡", "🎉", "😍", "🤩"],
      antiLink: true,
      antiFwd: false,
      bonusAmt: tplId === "tpl_adv_upi" ? 1 : 2,
      refAmt: tplId === "tpl_adv_upi" ? 2 : 5,
      minWithdraw: tplId === "tpl_adv_upi" ? 10 : 15,
    });

    // Check Force-Sub (combines Main Hub optional + Cloned Bot owner channels)
    const checkFsub = async (uid) => {
      if (isOwner) return [];
      const channels = [...new Set([...DEFAULT_MAIN_FSUB, ...(cfg.fsub || [])])];
      if (!channels.length) return [];
      const missing = [];
      for (const ch of channels) {
        const res = await tg("getChatMember", { chat_id: ch, user_id: Number(uid) });
        const status = res?.result?.status;
        if (!res?.ok || status === "left" || status === "kicked") {
          missing.push(ch);
        }
      }
      return missing;
    };

    // Maintenance Mode Block (for non-owners)
    if (cfg.maint && !isOwner && isPrivate && !data.startsWith("adm_")) {
      await answerCb();
      return send("🔧 *Bot is currently under maintenance.*\nKripya thodi der baad try karein.");
    }

    // =========================================================================
    // UNIVERSAL JOIN REQUEST HANDLER (for Request Accept Bot)
    // =========================================================================
    if (update.chat_join_request && tplId === "tpl_free_reqaccept") {
      const r = update.chat_join_request;
      await tg("approveChatJoinRequest", { chat_id: r.chat.id, user_id: r.from.id });
      const users = await getJSON("users", []);
      const rid = String(r.from.id);
      if (!users.includes(rid)) {
        users.push(rid);
        await putJSON("users", users);
      }
      const wText =
        cfg.welcome ||
        `✅ *Welcome ${r.from.first_name}!*\nTumhari join request *${r.chat.title}* ke liye approve ho gayi hai.`;
      await tg("sendMessage", {
        chat_id: r.from.id,
        text: wText + FOOTER,
        parse_mode: "Markdown",
      });
      return new Response("OK");
    }

    // =========================================================================
    // UNIVERSAL OWNER ADMIN PANEL (Works on ALL 16 Cloned Bots)
    // =========================================================================
    if (isOwner && isPrivate) {
      const state = await getJSON(`state_${userId}`, null);
      if (text === "/cancel") {
        await putJSON(`state_${userId}`, null);
        return send("❌ Cancelled.");
      }
      if (state && !text.startsWith("/") && !cb) {
        if (state === "broadcast") {
          await putJSON(`state_${userId}`, null);
          const users = await getJSON("users", []);
          let sent = 0;
          for (const uid of users.slice(0, 100)) {
            const r = await tg("sendMessage", {
              chat_id: uid,
              text: text + FOOTER,
              parse_mode: "Markdown",
            });
            if (r?.ok) sent++;
          }
          return send(`📣 *Broadcast Complete!*\nDelivered: *${sent}/${Math.min(users.length, 100)}* users.`);
        }
        if (state === "add_fsub") {
          await putJSON(`state_${userId}`, null);
          const ch = text.startsWith("@") ? text.split(" ")[0] : "@" + text.split(" ")[0];
          cfg.fsub = [...new Set([...(cfg.fsub || []), ch])];
          await putJSON("config", cfg);
          return send(`✅ Force-Sub added: \`${ch}\`\n*(Bot ko channel mein Admin banana zaroori hai.)*`);
        }
        if (state === "set_welcome") {
          await putJSON(`state_${userId}`, null);
          cfg.welcome = text;
          await putJSON("config", cfg);
          return send("✅ Welcome message updated!");
        }
        if (state === "set_reactions") {
          await putJSON(`state_${userId}`, null);
          const list = text.split(/\s+/).filter(Boolean);
          if (list.length) {
            cfg.reactions = list;
            await putJSON("config", cfg);
            return send(`✅ Reactions updated: ${list.join(" ")}`);
          }
        }
      }

      if (text === "/admin" || data === "adm_home") {
        await answerCb();
        const users = await getJSON("users", []);
        return editOrSend(
          `👑 *Bot Admin Panel*\nTemplate: \`${tplId}\`\n\n` +
            `👥 Total Users: *${users.length}*\n` +
            `📢 Force-Sub: *${(cfg.fsub || []).length} channels*\n` +
            `🔧 Maintenance: *${cfg.maint ? "ON" : "OFF"}*`,
          {
            reply_markup: {
              inline_keyboard: [
                [
                  { text: "📣 Broadcast", callback_data: "adm_bc" },
                  { text: "📢 Force-Sub", callback_data: "adm_fsub" },
                ],
                [
                  { text: `🔧 Maint: ${cfg.maint ? "ON" : "OFF"}`, callback_data: "adm_maint" },
                  { text: "📊 Stats", callback_data: "adm_stats" },
                ],
                [{ text: "✏️ Set Welcome", callback_data: "adm_welcome" }],
              ],
            },
          }
        );
      }

      if (data === "adm_bc") {
        await answerCb();
        await putJSON(`state_${userId}`, "broadcast");
        return send("📣 Apna broadcast message bhejo (Markdown allowed).\nCancel karne ke liye `/cancel` bhejo.");
      }
      if (data === "adm_welcome") {
        await answerCb();
        await putJSON(`state_${userId}`, "set_welcome");
        return send("✏️ Naya welcome message bhejo.\nCancel karne ke liye `/cancel` bhejo.");
      }
      if (data === "adm_maint") {
        cfg.maint = !cfg.maint;
        await putJSON("config", cfg);
        await answerCb(`Maintenance ${cfg.maint ? "ON" : "OFF"}`, true);
        return editOrSend(`🔧 Maintenance mode ab *${cfg.maint ? "ON" : "OFF"}* hai.`, {
          reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "adm_home" }]] },
        });
      }
      if (data === "adm_stats") {
        await answerCb();
        const users = await getJSON("users", []);
        return editOrSend(`📊 *Live Stats*\n\n• Users: *${users.length}*\n• Template: \`${tplId}\`\n• Bot ID: \`${botId}\``, {
          reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "adm_home" }]] },
        });
      }
      if (data === "adm_fsub") {
        await answerCb();
        const list = cfg.fsub || [];
        const kb = list.map((ch, i) => [{ text: `❌ Remove ${ch}`, callback_data: `adm_fsub_del_${i}` }]);
        kb.push([{ text: "➕ Add Channel", callback_data: "adm_fsub_add" }]);
        kb.push([{ text: "⬅️ Back", callback_data: "adm_home" }]);
        return editOrSend(`📢 *Force-Sub Channels*\n\n${list.length ? list.join("\n") : "No channels set."}`, {
          reply_markup: { inline_keyboard: kb },
        });
      }
      if (data === "adm_fsub_add") {
        await answerCb();
        await putJSON(`state_${userId}`, "add_fsub");
        return send("📢 Channel username bhejo (example: `@MyChannel`).\nCancel: `/cancel`");
      }
      if (data.startsWith("adm_fsub_del_")) {
        const idx = Number(data.replace("adm_fsub_del_", ""));
        cfg.fsub = (cfg.fsub || []).filter((_, i) => i !== idx);
        await putJSON("config", cfg);
        await answerCb("Channel removed!");
        return editOrSend("✅ Channel removed. `/admin` se wapas check karo.");
      }
    }

    // Force-Sub Gate on Private /start or Verify
    if (isPrivate && (text.startsWith("/start") || data === "verify_fsub")) {
      const missing = await checkFsub(userId);
      if (missing.length > 0) {
        await answerCb("Pehle sab channels join karo!", true);
        const kb = missing.map((ch) => [
          { text: `Join ${ch}`, url: `https://t.me/${ch.replace("@", "")}` },
        ]);
        kb.push([{ text: "🔄 Verify Joined", callback_data: "verify_fsub" }]);
        return editOrSend("🔒 *Access Locked!*\nBot use karne ke liye niche diye gaye channels join karo:", {
          reply_markup: { inline_keyboard: kb },
        });
      }
      if (data === "verify_fsub") {
        await answerCb("Verified! ✅");
        return editOrSend("✅ *Verified!* Ab `/start` bhejo aur bot use karo.");
      }
    }

    // =========================================================================
    // ALL 16 TEMPLATES — FULL DEPTH ROUTER
    // =========================================================================
    switch (tplId) {
      // -----------------------------------------------------------------------
      // 1. FILE STORE BOT (tpl_free_filestore)
      // -----------------------------------------------------------------------
      case "tpl_free_filestore": {
        if (text.startsWith("/start f_")) {
          const code = text.split(" ")[1];
          const files = await getJSON("files", {});
          const f = files[code];
          if (!f) return send("❌ Yeh file link invalid ya delete ho chuka hai.");
          const method = f.type === "video" ? "sendVideo" : f.type === "photo" ? "sendPhoto" : "sendDocument";
          const field = f.type === "video" ? "video" : f.type === "photo" ? "photo" : "document";
          return tg(method, {
            chat_id: chatId,
            [field]: f.id,
            caption: (f.cap || "📂 File Delivered") + FOOTER,
          });
        }
        if (text.startsWith("/start")) {
          return send(
            cfg.welcome ||
              "📂 *File Store Bot Active!*\n\nMujhe koi bhi file, APK, video ya photo bhejo — main use KV mein save karke permanent shareable link dunga." +
                (isOwner ? "\n\n👑 Admin Panel: `/admin`" : "")
          );
        }
        if (msg?.document || msg?.video || msg?.photo) {
          const type = msg.video ? "video" : msg.photo ? "photo" : "document";
          const fid = msg.document?.file_id || msg.video?.file_id || msg.photo?.at(-1)?.file_id;
          const code = "f_" + Math.random().toString(36).slice(2, 8);
          const files = await getJSON("files", {});
          files[code] = { type, id: fid, cap: msg.caption || "" };
          await putJSON("files", files);
          const uname = await getBotUsername();
          const link = uname ? `https://t.me/${uname}?start=${code}` : `/start ${code}`;
          return send(`✅ *File Saved!*\n\n🔗 Share Link:\n${link}`, {
            reply_markup: uname
              ? { inline_keyboard: [[{ text: "📤 Share Link", url: `https://t.me/share/url?url=${encodeURIComponent(link)}` }]] }
              : undefined,
          });
        }
        break;
      }

      // -----------------------------------------------------------------------
      // 2. AUTO REACTS BOT (tpl_free_react)
      // -----------------------------------------------------------------------
      case "tpl_free_react": {
        if (update.channel_post || (msg && !isPrivate)) {
          const pool = cfg.reactions?.length ? cfg.reactions : ["🔥", "❤️", "👍", "⚡", "🎉"];
          const emoji = pool[Math.floor(Math.random() * pool.length)];
          return tg("setMessageReaction", {
            chat_id: chatId,
            message_id: msg.message_id,
            reaction: [{ type: "emoji", emoji }],
          });
        }
        if (text === "/setreactions" && isOwner) {
          await putJSON(`state_${userId}`, "set_reactions");
          return send("😀 Space se alag karke emojis bhejo (e.g. `🔥 ❤️ ⚡ 😍`):");
        }
        if (text.startsWith("/start")) {
          return send(
            cfg.welcome ||
              `😀 *Auto Reacts Bot Active!*\n\nMujhe apne channel/group mein **Admin** banao — har post par automatic reaction!\nActive emojis: ${(cfg.reactions || []).join(" ")}` +
                (isOwner ? "\n\n👑 Owner: `/setreactions` | `/admin`" : "")
          );
        }
        break;
      }

      // -----------------------------------------------------------------------
      // 3. REQUEST ACCEPT BOT (tpl_free_reqaccept)
      // -----------------------------------------------------------------------
      case "tpl_free_reqaccept": {
        if (text.startsWith("/start")) {
          return send(
            cfg.welcome ||
              "✅ *Auto Request Accept Bot Active!*\n\nMujhe apne private channel/group mein **Admin (Invite Users via Link)** permission do — main har join request ko turant approve karunga aur welcome DM bhejunga." +
                (isOwner ? "\n\n👑 Admin Panel: `/admin`" : "")
          );
        }
        break;
      }

      // -----------------------------------------------------------------------
      // 4. GROUP PROTECTION BOT (tpl_free_protect)
      // -----------------------------------------------------------------------
      case "tpl_free_protect": {
        if (!isPrivate && msg) {
          if (text === "/antilink" && isOwner) {
            cfg.antiLink = !cfg.antiLink;
            await putJSON("config", cfg);
            return send(`🛡 Anti-Link: *${cfg.antiLink ? "ON" : "OFF"}*`);
          }
          if (text === "/antifwd" && isOwner) {
            cfg.antiFwd = !cfg.antiFwd;
            await putJSON("config", cfg);
            return send(`🛡 Anti-Forward: *${cfg.antiFwd ? "ON" : "OFF"}*`);
          }
          if (text === "/ban" && isOwner && msg.reply_to_message?.from?.id) {
            await tg("banChatMember", { chat_id: chatId, user_id: msg.reply_to_message.from.id });
            return send("🔨 User banned from group.");
          }
          if (cfg.antiLink && /https?:\/\/|t\.me\/|www\./i.test(text) && !isOwner) {
            await tg("deleteMessage", { chat_id: chatId, message_id: msgId });
            return send(`⚠️ ${firstName}, links allowed nahi hain!`);
          }
          if (cfg.antiFwd && (msg.forward_from || msg.forward_from_chat) && !isOwner) {
            await tg("deleteMessage", { chat_id: chatId, message_id: msgId });
            return send(`⚠️ ${firstName}, forwarded messages allowed nahi hain!`);
          }
        }
        if (text.startsWith("/start") && isPrivate) {
          return send(
            "🛡 *Group Protection Bot Active!*\n\nMujhe group mein **Admin (Delete & Ban)** banao.\n\n*Group Commands (Owner):*\n`/antilink` — Toggle link blocker\n`/antifwd` — Toggle forward blocker\n`/ban` — Reply karke ban karo" +
              (isOwner ? "\n\n👑 Admin Panel: `/admin`" : "")
          );
        }
        break;
      }

      // -----------------------------------------------------------------------
      // 5. LIVEGRAM / FEEDBACK BOT (tpl_free_livegram)
      // -----------------------------------------------------------------------
      case "tpl_free_livegram": {
        if (text.startsWith("/start")) {
          return send(
            cfg.welcome ||
              "💬 *Livegram / Feedback Bot*\n\nApna message ya photo bhejo — main use seedha owner tak pahuncha dunga." +
                (isOwner ? "\n\n👑 Owner: Kisi bhi forwarded user message par **Reply** karke seedha jawab bhej sakte ho | `/admin`" : "")
          );
        }
        if (isOwner && msg?.reply_to_message) {
          const map = await getJSON("lg_map", {});
          const targetUid = map[String(msg.reply_to_message.message_id)];
          if (targetUid) {
            await tg("sendMessage", { chat_id: targetUid, text: `📩 *Owner Reply:*\n${text}` + FOOTER, parse_mode: "Markdow
