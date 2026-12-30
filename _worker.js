/**
 * AtharvaBotClonerHub — v5 (Anti-Repeat + Fixed Commands + Premium + Low KV)
 * Worker: atharva-cloner-router | KV: CLONER_KV
 */

const FOOTER = "\n\n━━━━━━━━━━━━━━━\n✦ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝 𝐁𝐲: @AtharvaBotClonerBot";
const DEFAULT_MAIN_FSUB = [];

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      // TBC Proxy Route (bypasses api.telegram.org/setWebhook block)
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
          `https://api.telegram.org/bot${rToken}/setWebhook?url=${encodeURIComponent(webhookUrl)}&drop_pending_updates=true`
        );
        const result = await res
          .json()
          .catch(() => ({ ok: false, description: "Invalid Telegram response" }));
        return Response.json(result);
      }

      if (request.method !== "POST") {
        return new Response("✦ atharva-cloner-router v5 (Anti-Repeat + Commands Fixed) Live ✅", {
          status: 200,
        });
      }

      const parts = url.pathname.split("/").filter(Boolean);
      const [tplId, token, ownerId] = parts;
      if (!tplId || !token) return new Response("OK", { status: 200 });

      const update = await request.json().catch(() => null);
      if (!update) return new Response("OK", { status: 200 });

      const kv = env.CLONER_KV;
      const botId = token.split(":")[0];

      // --- 1. ANTI-REPEAT: Deduplicate Telegram update_id ---
      if (kv && update.update_id) {
        const dedupKey = `${botId}:last_uid`;
        const lastUid = Number((await kv.get(dedupKey)) || 0);
        if (update.update_id <= lastUid) {
          return new Response("OK", { status: 200 });
        }
        await kv.put(dedupKey, String(update.update_id));
      }

      // --- Safe Telegram API Helper (auto-fallback if Markdown fails) ---
      const tg = async (method, body) => {
        try {
          const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          const json = await res.json().catch(() => ({ ok: false }));
          if (!json.ok && body.parse_mode && /parse entities/i.test(json.description || "")) {
            const plain = { ...body };
            delete plain.parse_mode;
            const r2 = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(plain),
            });
            return r2.json().catch(() => ({ ok: false }));
          }
          return json;
        } catch {
          return { ok: false };
        }
      };

      const getJSON = async (key, fallback = null) => {
        if (!kv) return fallback;
        try {
          const val = await kv.get(`${botId}:${key}`);
          return val ? JSON.parse(val) : fallback;
        } catch {
          return fallback;
        }
      };
      const putJSON = async (key, val) => {
        if (!kv) return;
        try {
          await kv.put(`${botId}:${key}`, JSON.stringify(val));
        } catch {}
      };

      const msg = update.message || update.channel_post;
      const cb = update.callback_query;
      const chatId = msg?.chat?.id || cb?.message?.chat?.id;
      const msgId = msg?.message_id || cb?.message?.message_id;
      const userId = String(msg?.from?.id || cb?.from?.id || "");
      const firstName = msg?.from?.first_name || cb?.from?.first_name || "User";

      // --- 2. COMMAND NORMALIZER: Strips @BotUsername from /cmd@BotUsername ---
      const rawText = (msg?.text || msg?.caption || "").trim();
      const text = rawText.replace(/^(\/[a-zA-Z0-9_]+)@[a-zA-Z0-9_]+/, "$1");

      const data = cb?.data || "";
      const isPrivate = (msg?.chat?.type || cb?.message?.chat?.type) === "private";
      const isOwner = Boolean(ownerId && userId && String(userId) === String(ownerId));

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

      // Low-KV User Tracking (ONLY on /start)
      if (isPrivate && text.startsWith("/start") && userId) {
        const users = await getJSON("users", []);
        if (!users.includes(userId)) {
          users.push(userId);
          await putJSON("users", users);
        }
      }

      const cfg = await getJSON("config", {
        maint: false,
        fsub: [],
        welcome: "",
        reactions: ["🔥", "❤️", "⚡", "👑", "✨", "🎯"],
        antiLink: true,
        antiFwd: false,
        bonusAmt: tplId === "tpl_adv_upi" ? 1 : 2,
        refAmt: tplId === "tpl_adv_upi" ? 2 : 5,
        minWithdraw: tplId === "tpl_adv_upi" ? 10 : 15,
      });

      const checkFsub = async (uid) => {
        if (isOwner) return [];
        const channels = [...new Set([...DEFAULT_MAIN_FSUB, ...(cfg.fsub || [])])];
        if (!channels.length) return [];
        const missing = [];
        for (const ch of channels) {
          const res = await tg("getChatMember", { chat_id: ch, user_id: Number(uid) });
          const status = res?.result?.status;
          if (!res?.ok || status === "left" || status === "kicked") missing.push(ch);
        }
        return missing;
      };

      // Maintenance block (only on commands / button clicks)
      if (cfg.maint && !isOwner && isPrivate && (text.startsWith("/") || data)) {
        await answerCb("Under maintenance", true);
        return send("🛠️ *𝐌𝐚𝐢𝐧𝐭𝐞𝐧𝐚𝐧𝐜𝐞 𝐌𝐨𝐝𝐞*\n\nʙᴏᴛ ɪꜱ ᴄᴜʀʀᴇɴᴛʟʏ ᴜɴᴅᴇʀ ᴍᴀɪɴᴛᴇɴᴀɴᴄᴇ. ᴘʟᴇᴀꜱᴇ ᴛʀʏ ᴀɢᴀɪɴ ʟᴀᴛᴇʀ.");
      }

      // Join Request Auto-Approve (tpl_free_reqaccept)
      if (update.chat_join_request && tplId === "tpl_free_reqaccept") {
        const r = update.chat_join_request;
        await tg("approveChatJoinRequest", { chat_id: r.chat.id, user_id: r.from.id });
        const wText =
          cfg.welcome ||
          `✦ *𝐖𝐞𝐥𝐜𝐨𝐦𝐞, ${r.from.first_name}!*\n\nʏᴏᴜʀ ᴊᴏɪɴ ʀᴇQᴜᴇꜱᴛ ꜰᴏʀ *${r.chat.title}* ʜᴀꜱ ʙᴇᴇɴ ᴀᴘᴘʀᴏᴠᴇᴅ.`;
        await tg("sendMessage", { chat_id: r.from.id, text: wText + FOOTER, parse_mode: "Markdown" });
        return new Response("OK", { status: 200 });
      }

      // =========================================================================
      // UNIVERSAL OWNER ADMIN PANEL (All 16 Cloned Bots)
      // =========================================================================
      if (isOwner && isPrivate) {
        const state = await getJSON(`state_${userId}`, null);
        if (text === "/cancel") {
          await putJSON(`state_${userId}`, null);
          return send("✕ *𝐂𝐚𝐧𝐜𝐞𝐥𝐥𝐞𝐝.*");
        }
        if (state && !text.startsWith("/") && !cb) {
          if (state === "broadcast") {
            await putJSON(`state_${userId}`, null);
            const users = await getJSON("users", []);
            let sent = 0;
            for (const uid of users.slice(0, 100)) {
              const r = await tg("sendMessage", { chat_id: uid, text: text + FOOTER, parse_mode: "Markdown" });
              if (r?.ok) sent++;
            }
            return send(`📢 *𝐁𝐫𝐨𝐚𝐝𝐜𝐚𝐬𝐭 𝐂𝐨𝐦𝐩𝐥𝐞𝐭𝐞*\n\n✦ ᴅᴇʟɪᴠᴇʀᴇᴅ: *${sent}/${Math.min(users.length, 100)}*`);
          }
          if (state === "add_fsub") {
            await putJSON(`state_${userId}`, null);
            const ch = text.startsWith("@") ? text.split(" ")[0] : "@" + text.split(" ")[0];
            cfg.fsub = [...new Set([...(cfg.fsub || []), ch])];
            await putJSON("config", cfg);
            return send(`✦ *𝐅𝐨𝐫𝐜𝐞-𝐒𝐮𝐛 𝐀𝐝𝐝𝐞𝐝:* \`${ch}\`\n_ᴍᴀᴋᴇ ᴛʜᴇ ʙᴏᴛ ᴀɴ ᴀᴅᴍɪɴ ɪɴ ᴛʜᴀᴛ ᴄʜᴀɴɴᴇʟ._`);
          }
          if (state === "set_welcome") {
            await putJSON(`state_${userId}`, null);
            cfg.welcome = text;
            await putJSON("config", cfg);
            return send("✦ *𝐖𝐞𝐥𝐜𝐨𝐦𝐞 𝐌𝐞𝐬𝐬𝐚𝐠𝐞 𝐔𝐩𝐝𝐚𝐭𝐞𝐝.*");
          }
          if (state === "set_reactions") {
            await putJSON(`state_${userId}`, null);
            const list = text.split(/\s+/).filter(Boolean);
            if (list.length) {
              cfg.reactions = list;
              await putJSON("config", cfg);
              return send(`✦ *𝐑𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬 𝐔𝐩𝐝𝐚𝐭𝐞𝐝:* ${list.join(" ")}`);
            }
          }
        }

        if (text.startsWith("/admin") || data === "adm_home") {
          await answerCb();
          const users = await getJSON("users", []);
          const extraLine =
            tplId === "tpl_free_filestore"
              ? `\n✦ ꜱᴀᴠᴇᴅ ꜰɪʟᴇꜱ: *${Object.keys(await getJSON("files", {})).length}*`
              : "";
          return editOrSend(
            `👑 *𝐀𝐝𝐦𝐢𝐧 𝐂𝐨𝐧𝐭𝐫𝐨𝐥 𝐏𝐚𝐧𝐞𝐥*\n` +
              `ᴛᴇᴍᴘʟᴀᴛᴇ: \`${tplId}\`\n\n` +
              `✦ ᴛᴏᴛᴀʟ ᴜꜱᴇʀꜱ: *${users.length}*${extraLine}\n` +
              `✦ ꜰᴏʀᴄᴇ-ꜱᴜʙ: *${(cfg.fsub || []).length}*\n` +
              `✦ ᴍᴀɪɴᴛᴇɴᴀɴᴄᴇ: *${cfg.maint ? "𝐎𝐍" : "𝐎𝐅𝐅"}*`,
            {
              reply_markup: {
                inline_keyboard: [
                  [
                    { text: "📢 𝐁𝐫𝐨𝐚𝐝𝐜𝐚𝐬𝐭", callback_data: "adm_bc" },
                    { text: "🔐 𝐅𝐨𝐫𝐜𝐞-𝐒𝐮𝐛", callback_data: "adm_fsub" },
                  ],
                  [
                    { text: `🛠️ 𝐌𝐚𝐢𝐧𝐭: ${cfg.maint ? "𝐎𝐍" : "𝐎𝐅𝐅"}`, callback_data: "adm_maint" },
                    { text: "📊 𝐒𝐭𝐚𝐭𝐬", callback_data: "adm_stats" },
                  ],
                  [{ text: "✍️ 𝐒𝐞𝐭 𝐖𝐞𝐥𝐜𝐨𝐦𝐞", callback_data: "adm_welcome" }],
                ],
              },
            }
          );
        }

        if (data === "adm_bc") {
          await answerCb();
          await putJSON(`state_${userId}`, "broadcast");
          return send("📢 *𝐒𝐞𝐧𝐝 𝐁𝐫𝐨𝐚𝐝𝐜𝐚𝐬𝐭 𝐌𝐞𝐬𝐬𝐚𝐠𝐞*\nᴍᴀʀᴋᴅᴏᴡɴ ꜱᴜᴘᴘᴏʀᴛᴇᴅ. `/cancel` ᴛᴏ ᴀʙᴏʀᴛ.");
        }
        if (data === "adm_welcome") {
          await answerCb();
          await putJSON(`state_${userId}`, "set_welcome");
          return send("✍️ *𝐒𝐞𝐧𝐝 𝐍𝐞𝐰 𝐖𝐞𝐥𝐜𝐨𝐦𝐞 𝐌𝐞𝐬𝐬𝐚𝐠𝐞*\n`/cancel` ᴛᴏ ᴀʙᴏʀᴛ.");
        }
        if (data === "adm_maint") {
          cfg.maint = !cfg.maint;
          await putJSON("config", cfg);
          await answerCb(`Maintenance ${cfg.maint ? "ON" : "OFF"}`, true);
          return editOrSend(`🛠️ ᴍᴀɪɴᴛᴇɴᴀɴᴄᴇ ᴍᴏᴅᴇ: *${cfg.maint ? "𝐎𝐍" : "𝐎𝐅𝐅"}*`, {
            reply_markup: { inline_keyboard: [[{ text: "← 𝐁𝐚𝐜𝐤", callback_data: "adm_home" }]] },
          });
        }
        if (data === "adm_stats") {
          await answerCb();
          const users = await getJSON("users", []);
          return editOrSend(
            `📊 *𝐋𝐢𝐯𝐞 𝐒𝐭𝐚𝐭𝐬*\n\n✦ ᴜꜱᴇʀꜱ: *${users.length}*\n✦ ᴛᴇᴍᴘʟᴀᴛᴇ: \`${tplId}\`\n✦ ʙᴏᴛ ɪᴅ: \`${botId}\``,
            { reply_markup: { inline_keyboard: [[{ text: "← 𝐁𝐚𝐜𝐤", callback_data: "adm_home" }]] } }
          );
        }
        if (data === "adm_fsub") {
          await answerCb();
          const list = cfg.fsub || [];
          const kb = list.map((ch, i) => [{ text: `✕ 𝐑𝐞𝐦𝐨𝐯𝐞 ${ch}`, callback_data: `adm_fsub_del_${i}` }]);
          kb.push([{ text: "+ 𝐀𝐝𝐝 𝐂𝐡𝐚𝐧𝐧𝐞𝐥", callback_data: "adm_fsub_add" }]);
          kb.push([{ text: "← 𝐁𝐚𝐜𝐤", callback_data: "adm_home" }]);
          return editOrSend(`🔐 *𝐅𝐨𝐫𝐜𝐞-𝐒𝐮𝐛 𝐂𝐡𝐚𝐧𝐧𝐞𝐥𝐬*\n\n${list.length ? list.join("\n") : "_ɴᴏ ᴄʜᴀɴɴᴇʟꜱ ꜱᴇᴛ._"}`, {
            reply_markup: { inline_keyboard: kb },
          });
        }
        if (data === "adm_fsub_add") {
          await answerCb();
          await putJSON(`state_${userId}`, "add_fsub");
          return send("🔐 ꜱᴇɴᴅ ᴄʜᴀɴɴᴇʟ ᴜꜱᴇʀɴᴀᴍᴇ (ᴇ.ɢ. `@MyChannel`).\n`/cancel` ᴛᴏ ᴀʙᴏʀᴛ.");
        }
        if (data.startsWith("adm_fsub_del_")) {
          const idx = Number(data.replace("adm_fsub_del_", ""));
          cfg.fsub = (cfg.fsub || []).filter((_, i) => i !== idx);
          await putJSON("config", cfg);
          await answerCb("Removed");
          return editOrSend("✦ *𝐂𝐡𝐚𝐧𝐧𝐞𝐥 𝐑𝐞𝐦𝐨𝐯𝐞𝐝.* `/admin` ꜱᴇ ᴡᴀᴘᴀꜱ ᴅᴇᴋʜᴏ.");
        }
      }

      // Force-Sub Gate
      if (isPrivate && (text.startsWith("/start") || data === "verify_fsub")) {
        const missing = await checkFsub(userId);
        if (missing.length > 0) {
          await answerCb("Join required channels first", true);
          const kb = missing.map((ch) => [
            { text: `✦ 𝐉𝐨𝐢𝐧 ${ch}`, url: `https://t.me/${ch.replace("@", "")}` },
          ]);
          kb.push([{ text: "↻ 𝐕𝐞𝐫𝐢𝐟𝐲", callback_data: "verify_fsub" }]);
          return editOrSend("🔒 *𝐀𝐜𝐜𝐞𝐬𝐬 𝐋𝐨𝐜𝐤𝐞𝐝*\n\nᴊᴏɪɴ ᴛʜᴇ ᴄʜᴀɴɴᴇʟꜱ ʙᴇʟᴏᴡ ᴛᴏ ᴄᴏɴᴛɪɴᴜᴇ:", {
            reply_markup: { inline_keyboard: kb },
          });
        }
        if (data === "verify_fsub") {
          await answerCb("Verified ✦");
          return editOrSend("✦ *𝐕𝐞𝐫𝐢𝐟𝐢𝐞𝐝!* ꜱᴇɴᴅ `/start` ᴛᴏ ᴄᴏɴᴛɪɴᴜᴇ.");
        }
      }

      // =========================================================================
      // ALL 16 TEMPLATES
      // =========================================================================
      switch (tplId) {
        // 1. FILE STORE BOT
        case "tpl_free_filestore": {
          if (text.startsWith("/start f_")) {
            const code = text.split(" ")[1];
            const files = await getJSON("files", {});
            const f = files[code];
            if (!f) return send("✕ *𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐨𝐫 𝐄𝐱𝐩𝐢𝐫𝐞𝐝 𝐋𝐢𝐧𝐤.*");
            const method = f.type === "video" ? "sendVideo" : f.type === "photo" ? "sendPhoto" : "sendDocument";
            const field = f.type === "video" ? "video" : f.type === "photo" ? "photo" : "document";
            return tg(method, { chat_id: chatId, [field]: f.id, caption: (f.cap || "📁 𝐅𝐢𝐥𝐞 𝐃𝐞𝐥𝐢𝐯𝐞𝐫𝐞𝐝") + FOOTER });
          }
          if (text.startsWith("/del ") && isOwner) {
            const code = text.split(" ")[1];
            const files = await getJSON("files", {});
            if (files[code]) {
              delete files[code];
              await putJSON("files", files);
              return send(`✦ *𝐃𝐞𝐥𝐞𝐭𝐞𝐝:* \`${code}\``);
            }
            return send("✕ *𝐅𝐢𝐥𝐞 𝐍𝐨𝐭 𝐅𝐨𝐮𝐧𝐝.*");
          }
          if (text.startsWith("/start")) {
            return send(
              cfg.welcome ||
                "📁 *𝐅𝐢𝐥𝐞 𝐒𝐭𝐨𝐫𝐞 𝐁𝐨𝐭*\n\nꜱᴇɴᴅ ᴀɴʏ ꜰɪʟᴇ, ᴀᴘᴋ, ᴠɪᴅᴇᴏ ᴏʀ ᴘʜᴏᴛᴏ ᴛᴏ ɢᴇɴᴇʀᴀᴛᴇ ᴀ ᴘᴇʀᴍᴀɴᴇɴᴛ ꜱʜᴀʀᴇ ʟɪɴᴋ." +
                  (isOwner ? "\n\n👑 `/admin` · `/del <code>`" : "")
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
            return send(`✦ *𝐅𝐢𝐥𝐞 𝐒𝐚𝐯𝐞𝐝*\n\nᴄᴏᴅᴇ: \`${code}\`\n🔗 *𝐒𝐡𝐚𝐫𝐞 𝐋𝐢𝐧𝐤:*\n${link}`, {
              reply_markup: uname
                ? { inline_keyboard: [[{ text: "↗ 𝐒𝐡𝐚𝐫𝐞 𝐋𝐢𝐧𝐤", url: `https://t.me/share/url?url=${encodeURIComponent(link)}` }]] }
                : undefined,
            });
          }
          break;
        }

        // 2. AUTO REACTS BOT
        case "tpl_free_react": {
          if (update.channel_post || (msg && !isPrivate)) {
            const pool = cfg.reactions?.length ? cfg.reactions : ["🔥", "❤️", "⚡", "👑"];
            const emoji = pool[Math.floor(Math.random() * pool.length)];
            return tg("setMessageReaction", { chat_id: chatId, message_id: msg.message_id, reaction: [{ type: "emoji", emoji }] });
          }
          if (text === "/setreactions" && isOwner) {
            await putJSON(`state_${userId}`, "set_reactions");
            return send("✨ ꜱᴇɴᴅ ᴇᴍᴏᴊɪꜱ ꜱᴇᴘᴀʀᴀᴛᴇᴅ ʙʏ ꜱᴘᴀᴄᴇ (ᴇ.ɢ. `🔥 ❤️ ⚡ 👑`):");
          }
          if (text.startsWith("/start")) {
            return send(
              cfg.welcome ||
                `✨ *𝐀𝐮𝐭𝐨 𝐑𝐞𝐚𝐜𝐭𝐬 𝐁𝐨𝐭*\n\nᴀᴅᴅ ᴍᴇ ᴀꜱ *ᴀᴅᴍɪɴ* ɪɴ ʏᴏᴜʀ ᴄʜᴀɴɴᴇʟ/ɢʀᴏᴜᴘ.\nᴀᴄᴛɪᴠᴇ: ${(cfg.reactions || []).join(" ")}` +
                  (isOwner ? "\n\n👑 `/setreactions` | `/admin`" : "")
            );
          }
          break;
        }

        // 3. REQUEST ACCEPT BOT
        case "tpl_free_reqaccept": {
          if (text.startsWith("/start")) {
            return send(
              cfg.welcome ||
                "✦ *𝐀𝐮𝐭𝐨 𝐑𝐞𝐪𝐮𝐞𝐬𝐭 𝐀𝐜𝐜𝐞𝐩𝐭*\n\nɢɪᴠᴇ ᴍᴇ *ᴀᴅᴍɪɴ (ɪɴᴠɪᴛᴇ ᴜꜱᴇʀꜱ)* ᴘᴇʀᴍɪꜱꜱɪᴏɴ — ɪ ᴡɪʟʟ ᴀᴘᴘʀᴏᴠᴇ ᴊᴏɪɴ ʀᴇQᴜᴇꜱᴛꜱ ɪɴꜱᴛᴀɴᴛʟʏ." +
                  (isOwner ? "\n\n👑 `/admin`" : "")
            );
          }
          break;
        }

        // 4. GROUP PROTECTION BOT
        case "tpl_free_protect": {
          if (!isPrivate && msg) {
            if (text === "/antilink" && isOwner) {
              cfg.antiLink = !cfg.antiLink;
              await putJSON("config", cfg);
              return send(`🛡️ ᴀɴᴛɪ-ʟɪɴᴋ: *${cfg.antiLink ? "𝐎𝐍" : "𝐎𝐅𝐅"}*`);
            }
            if (text === "/antifwd" && isOwner) {
              cfg.antiFwd = !cfg.antiFwd;
              await putJSON("config", cfg);
              return send(`🛡️ ᴀɴᴛɪ-ꜰᴏʀᴡᴀʀᴅ: *${cfg.antiFwd ? "𝐎𝐍" : "𝐎𝐅𝐅"}*`);
            }
            if (text === "/ban" && isOwner && msg.reply_to_message?.from?.id) {
              await tg("banChatMember", { chat_id: chatId, user_id: msg.reply_to_message.from.id });
              return send("🔨 *𝐔𝐬𝐞𝐫 𝐁𝐚𝐧𝐧𝐞𝐝.*");
            }
            if (cfg.antiLink && /https?:\/\/|t\.me\/|www\./i.test(text) && !isOwner) {
              await tg("deleteMessage", { chat_id: chatId, message_id: msgId });
              return new Response("OK", { status: 200 });
            }
            if (cfg.antiFwd && (msg.forward_from || msg.forward_from_chat) && !isOwner) {
              await tg("deleteMessage", { chat_id: chatId, message_id: msgId });
              return new Response("OK", { status: 200 });
            }
          }
          if (text.startsWith("/start") && isPrivate) {
            return send(
              "🛡️ *𝐆𝐫𝐨𝐮𝐩 𝐏𝐫𝐨𝐭𝐞𝐜𝐭𝐢𝐨𝐧 𝐁𝐨𝐭*\n\n`/antilink` · `/antifwd` · `/ban`" + (isOwner ? "\n\n👑 `/admin`" : "")
            );
               // 7. SUB-CLONER BOT
        case "tpl_free_subcloner": {
          if (text.startsWith("/start")) {
            return send(
              "⚡ *𝐒𝐮𝐛-𝐂𝐥𝐨𝐧𝐞𝐫 𝐁𝐨𝐭*\n\nᴄʀᴇᴀᴛᴇ ʏᴏᴜʀ ᴏᴡɴ ᴛᴇʟᴇɢʀᴀᴍ ʙᴏᴛ ɪɴ ꜱᴇᴄᴏɴᴅꜱ — ɴᴏ ᴄᴏᴅɪɴɢ ɴᴇᴇᴅᴇᴅ.",
              { reply_markup: { inline_keyboard: [[{ text: "✦ 𝐂𝐫𝐞𝐚𝐭𝐞 𝐘𝐨𝐮𝐫 𝐁𝐨𝐭", url: "https://t.me/AtharvaBotClonerBot" }]] } }
            );
          }
          break;
        }

        // 8. P2P TASK BOT
        case "tpl_free_p2p": {
          if (text.startsWith("/addtask ") && isOwner) {
            const title = text.replace("/addtask ", "").trim();
            const tasks = await getJSON("tasks", []);
            tasks.push({ id: Date.now().toString(36), title });
            await putJSON("tasks", tasks);
            return send(`✦ *𝐓𝐚𝐬𝐤 𝐀𝐝𝐝𝐞𝐝:* ${title}`);
          }
          if (data.startsWith("p2p_done_")) {
            const tid = data.replace("p2p_done_", "");
            const done = await getJSON(`done_${userId}`, []);
            if (!done.includes(tid)) {
              done.push(tid);
              await putJSON(`done_${userId}`, done);
              const pts = (await getJSON(`pts_${userId}`, 0)) + 10;
              await putJSON(`pts_${userId}`, pts);
              await answerCb("+10 Points ✦", true);
            } else {
              await answerCb("Already claimed", true);
            }
            return new Response("OK", { status: 200 });
          }
          if (text.startsWith("/start")) {
            const tasks = await getJSON("tasks", []);
            const pts = await getJSON(`pts_${userId}`, 0);
            const kb = tasks.map((t) => [{ text: `✦ ${t.title}`, callback_data: `p2p_done_${t.id}` }]);
            return send(
              `📋 *𝐏2𝐏 𝐓𝐚𝐬𝐤 𝐁𝐨𝐭*\nᴘᴏɪɴᴛꜱ: *${pts}*` + (isOwner ? "\n\n👑 `/addtask Title` | `/admin`" : ""),
              { reply_markup: kb.length ? { inline_keyboard: kb } : undefined }
            );
          }
          break;
        }

        // 9. REDEEM CODE BOT
        case "tpl_adv_redeem": {
          if (text.startsWith("/addcode ") && isOwner) {
            const [, code, reward, maxUses] = text.split(" ");
            if (!code || !reward) return send("ᴜꜱᴀɢᴇ: `/addcode CODE REWARD [MAX]`");
            const codes = await getJSON("codes", {});
            codes[code] = { reward, max: Number(maxUses || 1), usedBy: [] };
            await putJSON("codes", codes);
            return send(`✦ *𝐂𝐨𝐝𝐞 𝐀𝐝𝐝𝐞𝐝:* \`${code}\`\nʀᴇᴡᴀʀᴅ: *${reward}* | ᴍᴀx: *${codes[code].max}*`);
          }
          if (text === "/codes" && isOwner) {
            const codes = await getJSON("codes", {});
            const lines = Object.entries(codes).map(([k, v]) => `✦ \`${k}\` → *${v.reward}* (${v.usedBy.length}/${v.max})`);
            return send(`🎟️ *𝐀𝐜𝐭𝐢𝐯𝐞 𝐂𝐨𝐝𝐞𝐬*\n\n${lines.length ? lines.join("\n") : "_ɴᴏ ᴄᴏᴅᴇꜱ._"}`);
          }
          if (text.startsWith("/redeem ")) {
            const code = text.split(" ")[1];
            const codes = await getJSON("codes", {});
            const c = codes[code];
            if (!c) return send("✕ *𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐂𝐨𝐝𝐞.*");
            if (c.usedBy.includes(userId)) return send("⚠️ *𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐂𝐥𝐚𝐢𝐦𝐞𝐝.*");
            if (c.usedBy.length >= c.max) return send("⏳ *𝐂𝐨𝐝𝐞 𝐄𝐱𝐩𝐢𝐫𝐞𝐝.*");
            c.usedBy.push(userId);
            await putJSON("codes", codes);
            return send(`✦ *𝐂𝐨𝐝𝐞 𝐑𝐞𝐝𝐞𝐞𝐦𝐞𝐝!*\n\nʀᴇᴡᴀʀᴅ: *${c.reward}*`);
          }
          if (text.startsWith("/start")) {
            return send("🎟️ *𝐑𝐞𝐝𝐞𝐞𝐦 𝐂𝐨𝐝𝐞 𝐁𝐨𝐭*\n\n`/redeem YOURCODE`" + (isOwner ? "\n\n👑 `/addcode CODE REWARD MAX` | `/codes` | `/admin`" : ""));
          }
          break;
        }

        // 10. VIDEO BOT
        case "tpl_adv_video": {
          if (msg?.video && isOwner) {
            const vids = await getJSON("videos", []);
            vids.push({ id: msg.video.file_id, cap: msg.caption || "🎬 𝐕𝐢𝐝𝐞𝐨" });
            await putJSON("videos", vids);
            return send(`✦ *𝐕𝐢𝐝𝐞𝐨 𝐒𝐚𝐯𝐞𝐝* (ᴛᴏᴛᴀʟ: *${vids.length}*)`);
          }
          if (data === "vid_random" || text.startsWith("/start")) {
            await answerCb();
            const vids = await getJSON("videos", []);
            if (!vids.length) return send("🎬 *𝐕𝐢𝐝𝐞𝐨 𝐁𝐨𝐭*\n_ɴᴏ ᴠɪᴅᴇᴏꜱ ᴜᴘʟᴏᴀᴅᴇᴅ ʏᴇᴛ._" + (isOwner ? "\nꜱᴇɴᴅ ᴀ ᴠɪᴅᴇᴏ ᴛᴏ ꜱᴀᴠᴇ." : ""));
            if (data === "vid_random") {
              const v = vids[Math.floor(Math.random() * vids.length)];
              return tg("sendVideo", {
                chat_id: chatId,
                video: v.id,
                caption: v.cap + FOOTER,
                reply_markup: { inline_keyboard: [[{ text: "↻ 𝐍𝐞𝐱𝐭 𝐕𝐢𝐝𝐞𝐨", callback_data: "vid_random" }]] },
              });
            }
            return send(`🎬 *𝐕𝐢𝐝𝐞𝐨 𝐁𝐨𝐭*\nᴛᴏᴛᴀʟ ᴠɪᴅᴇᴏꜱ: *${vids.length}*`, {
              reply_markup: { inline_keyboard: [[{ text: "▶ 𝐖𝐚𝐭𝐜𝐡", callback_data: "vid_random" }]] },
            });
          }
          break;
        }

        // 11–14. STOREFRONT BOTS
        case "tpl_adv_vip":
        case "tpl_adv_tgmember":
        case "tpl_adv_tgprem":
        case "tpl_adv_smm": {
          const titles = {
            tpl_adv_vip: "👑 𝐕𝐈𝐏 𝐒𝐮𝐛𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧 𝐒𝐭𝐨𝐫𝐞",
            tpl_adv_tgmember: "👥 𝐓𝐆 𝐌𝐞𝐦𝐛𝐞𝐫 𝐒𝐭𝐨𝐫𝐞",
            tpl_adv_tgprem: "⭐ 𝐓𝐆 𝐏𝐫𝐞𝐦𝐢𝐮𝐦 𝐒𝐭𝐨𝐫𝐞",
            tpl_adv_smm: "📈 𝐒𝐌𝐌 𝐒𝐞𝐫𝐯𝐢𝐜𝐞 𝐏𝐫𝐨",
          };
          if (text.startsWith("/addplan ") && isOwner) {
            const raw = text.replace("/addplan ", "").split("|").map((s) => s.trim());
            if (raw.length < 2) return send("ᴜꜱᴀɢᴇ: `/addplan Name | ₹Price`");
            const plans = await getJSON("plans", []);
            plans.push({ id: Date.now().toString(36), name: raw[0], price: raw[1] });
            await putJSON("plans", plans);
            return send(`✦ *𝐏𝐥𝐚𝐧 𝐀𝐝𝐝𝐞𝐝:* ${raw[0]} — ${raw[1]}`);
          }
          if (text === "/clearplans" && isOwner) {
            await putJSON("plans", []);
            return send("✦ *𝐏𝐥𝐚𝐧𝐬 𝐂𝐥𝐞𝐚𝐫𝐞𝐝.*");
          }
          if (data.startsWith("buy_")) {
            const p = (await getJSON("plans", [])).find((x) => x.id === data.replace("buy_", ""));
            if (!p) return answerCb("Not found", true);
            await answerCb("Order sent ✦", true);
            if (ownerId) {
              await tg("sendMessage", {
                chat_id: ownerId,
                text: `🛒 *𝐍𝐞𝐰 𝐎𝐫𝐝𝐞𝐫*\nᴘʟᴀɴ: *${p.name}* (${p.price})\nᴜꜱᴇʀ: ${firstName} (\`${userId}\`)`,
                parse_mode: "Markdown",
              });
            }
            return send(`✦ *𝐎𝐫𝐝𝐞𝐫 𝐒𝐞𝐧𝐭*\nᴘʟᴀɴ: *${p.name}* (${p.price})`);
          }
          if (text.startsWith("/start")) {
            const plans = await getJSON("plans", []);
            const kb = plans.map((p) => [{ text: `${p.name} — ${p.price}`, callback_data: `buy_${p.id}` }]);
            return send(
              `*${titles[tplId]}*\n\n${plans.length ? "ꜱᴇʟᴇᴄᴛ ᴀ ᴘʟᴀɴ ᴛᴏ ᴏʀᴅᴇʀ:" : "_ɴᴏ ᴘʟᴀɴꜱ ᴀᴅᴅᴇᴅ ʏᴇᴛ._"}` +
                (isOwner ? "\n\n👑 `/addplan Name | ₹Price` | `/clearplans` | `/admin`" : ""),
              { reply_markup: kb.length ? { inline_keyboard: kb } : undefined }
            );
          }
          break;
        }

        // 15–16. REWARD BOTS
        case "tpl_adv_star":
        case "tpl_adv_upi": {
          const isUpi = tplId === "tpl_adv_upi";
          const unit = isUpi ? "₹" : "⭐";
          const uname = await getBotUsername();
          const balKey = `bal_${userId}`;

          if (text.startsWith("/start ref_")) {
            const refId = text.split("ref_")[1].trim();
            const alreadyRef = await getJSON(`refby_${userId}`, null);
            if (refId && refId !== userId && !alreadyRef) {
              await putJSON(`refby_${userId}`, refId);
              const rBal = (await getJSON(`bal_${refId}`, 0)) + cfg.refAmt;
              await putJSON(`bal_${refId}`, rBal);
              await tg("sendMessage", { chat_id: refId, text: `✦ *𝐍𝐞𝐰 𝐑𝐞𝐟𝐞𝐫𝐫𝐚𝐥!* +${unit}${cfg.refAmt}\nʙᴀʟᴀɴᴄᴇ: *${unit}${rBal}*` + FOOTER, parse_mode: "Markdown" });
            }
          }

          if (isOwner && (data.startsWith("wd_ok_") || data.startsWith("wd_no_"))) {
            const target = data.split("_")[2];
            await answerCb("Updated");
            const ok = data.startsWith("wd_ok_");
            await tg("sendMessage", { chat_id: target, text: (ok ? "✦ *𝐖𝐢𝐭𝐡𝐝𝐫𝐚𝐰𝐚𝐥 𝐀𝐩𝐩𝐫𝐨𝐯𝐞𝐝.*" : "✕ *𝐖𝐢𝐭𝐡𝐝𝐫𝐚𝐰𝐚𝐥 𝐑𝐞𝐣𝐞𝐜𝐭𝐞𝐝.*") + FOOTER, parse_mode: "Markdown" });
            return editOrSend(ok ? `✦ ᴀᴘᴘʀᴏᴠᴇᴅ (\`${target}\`)` : `✕ ʀᴇᴊᴇᴄᴛᴇᴅ (\`${target}\`)`);
          }

          if (text.startsWith("/bonus")) {
            const last = await getJSON(`bonus_${userId}`, 0);
            if (Date.now() - last < 86400000) return send("⏳ *𝐂𝐨𝐨𝐥𝐝𝐨𝐰𝐧:* ᴄᴏᴍᴇ ʙᴀᴄᴋ ᴛᴏᴍᴏʀʀᴏᴡ.");
            const bal = (await getJSON(balKey, 0)) + cfg.bonusAmt;
            await putJSON(balKey, bal);
            await putJSON(`bonus_${userId}`, Date.now());
            return send(`✦ *𝐁𝐨𝐧𝐮𝐬 𝐂𝐥𝐚𝐢𝐦𝐞𝐝:* +${unit}${cfg.bonusAmt}\nʙᴀʟᴀɴᴄᴇ: *${unit}${bal}*`);
          }

          if (text.startsWith("/balance")) {
            const bal = await getJSON(balKey, 0);
            return send(`💰 ʙᴀʟᴀɴᴄᴇ: *${unit}${bal}*`);
          }

          if (text.startsWith("/withdraw ")) {
            const details = text.replace("/withdraw ", "").trim();
            const bal = await getJSON(balKey, 0);
            if (bal < cfg.minWithdraw) return send(`⚠️ ᴍɪɴ ᴡɪᴛʜᴅʀᴀᴡ: *${unit}${cfg.minWithdraw}*`);
            await putJSON(balKey, 0);
            if (ownerId) {
              await tg("sendMessage", {
                chat_id: ownerId,
                text: `💸 *𝐖𝐢𝐭𝐡𝐝𝐫𝐚𝐰 𝐑𝐞𝐪𝐮𝐞𝐬𝐭*\nᴜꜱᴇʀ: ${firstName} (\`${userId}\`)\nᴀᴍᴏᴜɴᴛ: *${unit}${bal}*\nᴅᴇᴛᴀɪʟꜱ: \`${details}\``,
                parse_mode: "Markdown",
                reply_markup: {
                  inline_keyboard: [[
                    { text: "✦ 𝐀𝐩𝐩𝐫𝐨𝐯𝐞", callback_data: `wd_ok_${userId}` },
                    { text: "✕ 𝐑𝐞𝐣𝐞𝐜𝐭", callback_data: `wd_no_${userId}` },
                  ]],
                },
              });
            }
            return send(`✦ *𝐖𝐢𝐭𝐡𝐝𝐫𝐚𝐰𝐚𝐥 𝐑𝐞𝐪𝐮𝐞𝐬𝐭𝐞𝐝* (${unit}${bal})`);
          }

          if (text.startsWith("/start")) {
            const bal = await getJSON(balKey, 0);
            const refLink = uname ? `https://t.me/${uname}?start=ref_${userId}` : `ref_${userId}`;
            return send(
              `${isUpi ? "💸 *𝐔𝐏𝐈 𝐑𝐞𝐰𝐚𝐫𝐝𝐬 𝐁𝐨𝐭*" : "⭐ *𝐒𝐭𝐚𝐫 𝐑𝐞𝐰𝐚𝐫𝐝𝐬 𝐁𝐨𝐭*"}\n\n` +
                `✦ ʙᴀʟᴀɴᴄᴇ: *${unit}${bal}*\n` +
                `✦ ᴘᴇʀ ʀᴇꜰᴇʀ: *${unit}${cfg.refAmt}*\n` +
                `✦ ᴅᴀɪʟʏ ʙᴏɴᴜꜱ: *${unit}${cfg.bonusAmt}*\n` +
                `✦ ᴍɪɴ ᴡɪᴛʜᴅʀᴀᴡ: *${unit}${cfg.minWithdraw}*\n\n` +
                `🔗 *𝐑𝐞𝐟𝐞𝐫 𝐋𝐢𝐧𝐤:*\n${refLink}\n\n` +
                `/bonus · /balance · /withdraw <${isUpi ? "UPI_ID" : "@username"}>` +
                (isOwner ? "\n\n👑 `/admin`" : "")
            );
          }
          break;
        }

        default:
          if (text.startsWith("/start")) return send(`✦ *𝐁𝐨𝐭 𝐂𝐨𝐧𝐧𝐞𝐜𝐭𝐞𝐝* (\`${tplId}\`)`);
      }

      return new Response("OK", { status: 200 });
    } catch {
      return new Response("OK", { status: 200 });
    }
  },
};
