import { makeWASocket, DisconnectReason, useMultiFileAuthState, downloadContentFromMessage } from '@whiskeysockets/baileys';
import P from 'pino';
import qrcode from 'qrcode-terminal';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { fileURLToPath } from 'url';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_BASE = (process.env.MALIK_API_BASE || 'http://localhost:3000/api').replace(/\/$/,'');
const API_KEY = process.env.MALIK_API_KEY || '';
const BOT_NAME = process.env.BOT_NAME || "Malik's WhatsApp Bot";
const OWNER = process.env.OWNER_NUMBER || 'owner_number_here'; // change to your number in .env if desired

const MENU_DATA_FILE = path.join(__dirname, 'data', 'menu.json');
if (!fs.existsSync(path.join(__dirname,'data'))) fs.mkdirSync(path.join(__dirname,'data'));
if (!fs.existsSync(MENU_DATA_FILE)) fs.writeFileSync(MENU_DATA_FILE, '{}');

function loadMenuData(){ try { return JSON.parse(fs.readFileSync(MENU_DATA_FILE,'utf-8')||'{}'); } catch(e){ return {}; } }
function saveMenuData(d){ fs.writeFileSync(MENU_DATA_FILE, JSON.stringify(d,null,2)); }

function formatUptime(ms){ const totalSeconds=Math.floor(ms/1000); const hours=Math.floor(totalSeconds/3600); const minutes=Math.floor((totalSeconds%3600)/60); const seconds=totalSeconds%60; return `${String(hours).padStart(2,'0')} hours, ${String(minutes).padStart(2,'0')} minutes, ${String(seconds).padStart(2,'0')} seconds`; }
function getRamInfo(){ const used=Math.round((process.memoryUsage().rss/1024/1024)*100)/100; const total=Math.round((require('os').totalmem()/1024/1024)*100)/100; return { used,total }; }

async function callApi(path, params={}){
  try {
    const url = `${API_BASE}/${path}`;
    const res = await axios.get(url, { params: params, timeout: 20000, headers: API_KEY ? { 'x-api-key': API_KEY } : {} });
    return res.data;
  } catch (e){
    throw e;
  }
}

async function startBot(){
  const startTime = Date.now();
  const { state, saveCreds } = await useMultiFileAuthState('./auth');
  const sock = makeWASocket({ logger: P({ level: 'silent' }), auth: state });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      qrcode.generate(qr, { small: true });
      console.log("----- Scan this QR with WhatsApp -----");
      console.log("📌 Commands:");
      console.log(".menu  → Show bot menu");
      console.log(".gpt   → AI chat (via configured API)");
      console.log(".song  → Download song");
      console.log(".video → Download video");
      console.log(".sticker → Make sticker (send image)");
      console.log(".admin commands: .kick @, .promote @, .demote @ (group only)");
      console.log("\n💡 Tip: Type .menu in chat after linking the device");
    }
    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) startBot();
    } else if (connection === 'open') {
      console.log('✅ Bot connected to WhatsApp!');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    try {
      const msg = messages[0];
      if (!msg.message || msg.key.fromMe) return;
      const from = msg.key.remoteJid;
      const isGroup = from && from.endsWith('@g.us');
      const sender = msg.key.participant || msg.key.remoteJid;
      const contact = msg.pushName || sender;
      const text = msg.message.conversation || msg.message?.extendedTextMessage?.text || (msg.message?.imageMessage && '📷 Image');
      if (!text) return;

      // basic
      if (text === '.ping'){ await sock.sendMessage(from, { text: '🏓 Pong! Bot is active.' }); return; }
      if (text === '.owner'){ await sock.sendMessage(from, { text: `👑 Owner: ${OWNER}` }); return; }

      // admin commands (group only)
      if (text.startsWith('.kick') || text.startsWith('.promote') || text.startsWith('.demote')){
        if (!isGroup) return sock.sendMessage(from, { text: '⚠️ This command only works in groups.' });
        // check if sender is group admin or owner
        // For simplicity, allow OWNER to use admin commands; otherwise try and send a permission message
        if (sender !== OWNER){
          return sock.sendMessage(from, { text: '⚠️ Only the bot owner can use admin commands in this demo.' });
        }
        // parse mentioned JIDs
        const mentions = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        if (!mentions.length) return sock.sendMessage(from, { text: 'Usage: .kick @user (reply or mention)' });
        try {
          if (text.startsWith('.kick')){
            for (const jid of mentions){ await sock.groupParticipantsUpdate(from, [jid], 'remove'); }
            await sock.sendMessage(from, { text: '✅ User(s) removed.' });
          } else if (text.startsWith('.promote')){
            for (const jid of mentions){ await sock.groupParticipantsUpdate(from, [jid], 'promote'); }
            await sock.sendMessage(from, { text: '✅ User(s) promoted.' });
          } else if (text.startsWith('.demote')){
            for (const jid of mentions){ await sock.groupParticipantsUpdate(from, [jid], 'demote'); }
            await sock.sendMessage(from, { text: '✅ User(s) demoted.' });
          }
        } catch(e){
          await sock.sendMessage(from, { text: '⚠️ Failed to update group participants. Bot must be admin.' });
        }
        return;
      }

      // .gpt via configured API (calls API_BASE/info?url or DAVID endpoint)
      if (text?.startsWith('.gpt') || text?.startsWith('.ai')){
        const q = text.split(' ').slice(1).join(' ').trim();
        if (!q) return sock.sendMessage(from, { text: 'Usage: .gpt <your question>' });
        try {
          // try calling local API info endpoint if available
          const res = await callApi('info', { q });
          const reply = res?.info?.title || res?.info?.description || res?.info?.result || JSON.stringify(res).slice(0,1500);
          await sock.sendMessage(from, { text: `🤖 ${BOT_NAME}\n\n${reply}` }, { quoted: msg });
        } catch(e){
          // fallback: call david-like free endpoint if MALIK_API_BASE set to remote provider - not implemented here
          await sock.sendMessage(from, { text: '⚠️ AI API not available. Configure MALIK_API_BASE to a provider with AI support.' });
        }
        return;
      }

      // .menu handling (image + info), store message id
      if (text === '.menu'){
        const uptime = formatUptime(Date.now()-startTime);
        const ram = getRamInfo();
        const caption = `👋 ʜɪ ${contact}\n\n╭─「 BOT'S MENU 」\n│👾 *Bot*: ${BOT_NAME}\n│👤 *User*: ${contact}\n│☎ *Owners*: malik & shahzaib\n│⏰ *Uptime*: ${uptime}\n│📂 *Ram*: Used RAM ${ram.used} MB /  Total RAM ${ram.total} MB\n│✒ *Prefix*: .\n╰──────────●●►\n\n🎀 Ξ Select a Command List: Ξ\n1:ᴅᴏᴡᴍʟᴏᴀᴅ\n2:ꜱᴇᴀʀᴄʜ ᴍᴇɴᴜ\n3:ᴍᴏᴠɪᴇꜱ\n4:ᴛᴏᴏʟ\n5:ᴀɪ ᴍᴇɴᴜ\n6:ꜰᴜɴ\n7:ꜱᴛᴀʟᴋ\n8:ᴜʀʟ-ꜱʜᴏʀᴛɴᴇʀ\n9:ʀᴀɴᴅᴏᴍ\n\nReply to this message with the number (1-9) to open that menu.`;

  const imgPath = path.join(__dirname,'assets','logo.jpg');
  const buffer = fs.existsSync(imgPath) ? fs.readFileSync(imgPath) : null;
  const sent = await sock.sendMessage(from, { image: buffer, caption }, { quoted: msg });
  const d = loadMenuData(); d[from] = { id: sent?.key?.id || `menu_${Date.now()}`, time: Date.now() }; saveMenuData(d);
  return;
}

// reply menu selection
const possibleNumber = (text||'').trim();
const menuData = loadMenuData(); const lastMenu = menuData[from];
const withinWindow = lastMenu && ((Date.now() - (lastMenu.time||0)) < 1000*60*10);
if (withinWindow && ['1','2','3','4','5','6','7','8','9'].includes(possibleNumber)){
  const sel = possibleNumber;
  if (sel === '1'){
    const downloadMenu = `Ξ DOWNLOAD Command List: Ξ\n╭──────────●●►\n│ヤ Command : song\n│ヤ Use : .song <Link OR Query>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : play\n│ヤ Use : .play <Link OR Query>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : video\n│ヤ Use : .video <Link>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : fb\n│ヤ Use : .fb <Link>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : tt\n│ヤ Use : .tt <Link>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : ig\n│ヤ Use : .ig <Link>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : gdrive\n│ヤ Use : .gdrive <Link>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : mediafire\n│ヤ Use : .mediafire <Link>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : spotify\n│ヤ Use : .spotify <Link>\n╰──────────●●►\n╭──────────●●►\n│ヤ Command : tw\n│ヤ Use : .tw <Link>\n╰──────────●●►`;
    await sock.sendMessage(from, { image: fs.readFileSync(path.join(__dirname,'assets','logo.jpg')), caption: downloadMenu }, { quoted: msg });
    return;
  } else {
    await sock.sendMessage(from, { text: `You selected menu ${sel}. This submenu will be added on request.` }, { quoted: msg });
    return;
  }
}

// download handlers
if (text?.startsWith('.video')){
  const arg = text.slice(6).trim();
  if (!arg) return sock.sendMessage(from, { text: 'Usage: .video <link>' });
  try {
    const data = await callApi('ytmp4', { url: arg });
    const dl = data?.download || JSON.stringify(data).slice(0,2000);
    await sock.sendMessage(from, { text: `🎬 ${data?.title || ''}\n\nDownload: ${dl}` }, { quoted: msg });
  } catch(e){ await sock.sendMessage(from, { text: '⚠️ Video API failed or endpoint unavailable.' }, { quoted: msg }); }
  return;
}
if (text?.startsWith('.song') || text?.startsWith('.play')){
  const arg = text.split(' ').slice(1).join(' ').trim();
  if (!arg) return sock.sendMessage(from, { text: 'Usage: .song <link or query>' });
  try {
    const data = await callApi('ytmp3', { url: arg });
    const dl = data?.download || JSON.stringify(data).slice(0,2000);
    await sock.sendMessage(from, { text: `🎵 ${data?.title || ''}\n\nAudio: ${dl}` }, { quoted: msg });
  } catch(e){ await sock.sendMessage(from, { text: '⚠️ Audio API failed or endpoint unavailable.' }, { quoted: msg }); }
  return;
}

      if (text?.startsWith('.tt')){
        const arg = text.split(' ').slice(1).join(' ').trim();
        if (!arg) return sock.sendMessage(from, { text: 'Usage: .tt <tiktok link>' });
        try {
          const data = await callApi('tiktok', { url: arg });
          const dl = data?.download || JSON.stringify(data).slice(0,2000);
          await sock.sendMessage(from, { text: `📱 TikTok result:\n${dl}` }, { quoted: msg });
        } catch(e){ await sock.sendMessage(from, { text: '⚠️ TikTok API failed.' }, { quoted: msg }); }
        return;
      }
      if (text?.startsWith('.ig')){
        const arg = text.split(' ').slice(1).join(' ').trim();
        if (!arg) return sock.sendMessage(from, { text: 'Usage: .ig <instagram link>' });
        try {
          const data = await callApi('instagram', { url: arg });
          const dl = data?.download || JSON.stringify(data).slice(0,2000);
          await sock.sendMessage(from, { text: `📸 Instagram result:\n${dl}` }, { quoted: msg });
        } catch(e){ await sock.sendMessage(from, { text: '⚠️ Instagram API failed.' }, { quoted: msg }); }
        return;
      }
      if (text?.startsWith('.fb')){
        const arg = text.split(' ').slice(1).join(' ').trim();
        if (!arg) return sock.sendMessage(from, { text: 'Usage: .fb <facebook link>' });
        try {
          const data = await callApi('facebook', { url: arg });
          const dl = data?.download || JSON.stringify(data).slice(0,2000);
          await sock.sendMessage(from, { text: `📘 Facebook result:\n${dl}` }, { quoted: msg });
        } catch(e){ await sock.sendMessage(from, { text: '⚠️ Facebook API failed.' }, { quoted: msg }); }
        return;
      }

      // image to sticker
      if (msg.message.imageMessage){
        const stream = await downloadContentFromMessage(msg.message.imageMessage, 'image');
        const chunks = []; for await (const chunk of stream) chunks.push(chunk);
        const buffer = Buffer.concat(chunks);
        await sock.sendMessage(from, { sticker: buffer }, { quoted: msg });
        return;
      }

    } catch(err){
      console.error('Handler error', err);
    }
  });

}

startBot();
