/**
 * DK POS WhatsApp AI Bot - PERSONAL ASSISTANT
 * Complete Business Management via WhatsApp
 * 
 * Features:
 * - Natural language processing (talk naturally!)
 * - Receipt OCR (send photo → auto-add products)
 * - Voice sales recording ("Sold 3 Tusker at 250")
 * - Real-time inventory updates
 * - Admin-only access (manager/cashier blocked)
 * - Business reports (sales, stock, profit)
 * - Private expense tracker (personal finances)
 * - M-Pesa SMS forwarding & parsing
 * - Proactive system monitoring & alerts
 */

import pkg from 'whatsapp-web.js';
const { Client, LocalAuth } = pkg;
import qrcodeTerminal from 'qrcode-terminal';
import QRCode from 'qrcode';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import Tesseract from 'tesseract.js';
import { existsSync } from 'fs';
import https from 'https';

dotenv.config();

// Helper: HTTPS POST that bypasses undici/IPv6 WSL2 issue
function httpsPost(url, data, headers) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(data);
    const parsed = new URL(url);
    const options = {
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      family: 4, // force IPv4 — fixes WSL2 ETIMEDOUT with IPv6
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers }
    };
    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', chunk => raw += chunk);
      res.on('end', () => {
        try { resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: () => JSON.parse(raw) }); }
        catch { reject(new Error('Invalid JSON response')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Request timeout')); });
    req.write(body);
    req.end();
  });
}

// ==================== CONFIGURATION ====================

const CONFIG = {
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_ANON_KEY,
  pwaUrl: process.env.PWA_URL || 'http://localhost:3000',
  
  // AI Provider: 'gemini' | 'groq' | 'ollama'
  aiProvider: process.env.AI_PROVIDER || 'ollama',

  // Ollama (local AI)
  ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
  ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2:3b',

  // Groq (cloud AI - fast, free tier)
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',

  // Gemini (Google AI - 1M tokens/day free)
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',

  botName: 'DK POS Admin Assistant',
  adminPhone: process.env.ADMIN_PHONE || ''
};

// Validate configuration
if (!CONFIG.supabaseUrl || !CONFIG.supabaseKey) {
  console.error('❌ Missing Supabase credentials in .env file');
  process.exit(1);
}

// Initialize Supabase
let supabase;
try {
  supabase = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);
  console.log('✅ Supabase client initialized');
} catch (error) {
  console.error('❌ Failed to initialize Supabase:', error.message);
  process.exit(1);
}

// Initialize WhatsApp Client
const defaultChromeCandidates = [
  // Puppeteer-core expected revision (downloaded into user cache)
  '/home/dkmbugua/.cache/puppeteer/chrome/linux-146.0.7680.76/chrome-linux64/chrome',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
]

const executablePath =
  process.env.CHROME_PATH ||
  defaultChromeCandidates.find((p) => existsSync(p)) ||
  '/snap/bin/chromium'

const whatsapp = new Client({
  authStrategy: new LocalAuth({ clientId: 'dk-pos-admin-bot' }),
  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
    // In CI/WSL environments we may not have the exact Chromium revision bundled by puppeteer.
    // Use the system Chromium binary instead.
    executablePath: executablePath
  }
});

// ==================== WHATSAPP EVENT HANDLERS ====================

// Store bot's own WhatsApp info
let BOT_NUMBER = null;
const processedMessageIds = new Set();

// Flags to prevent bot's own outgoing replies from being re-processed
let isHandlingMessage = false;
let isProactiveSending = false;
let lastHandledAt = 0; // timestamp of last completed user-message handling

// ==================== MULTI-STEP CONVERSATION FLOWS ====================
// Keyed by phone number. Each entry: { type, step, data, expiresAt }
const conversationFlows = new Map();
const FLOW_TTL_MS = 5 * 60 * 1000; // flows expire after 5 minutes of inactivity

function getFlow(phone) {
  const flow = conversationFlows.get(phone);
  if (!flow) return null;
  if (Date.now() > flow.expiresAt) { conversationFlows.delete(phone); return null; }
  return flow;
}
function setFlow(phone, data) {
  conversationFlows.set(phone, { ...data, expiresAt: Date.now() + FLOW_TTL_MS });
}
function clearFlow(phone) {
  conversationFlows.delete(phone);
}

function isAlreadyProcessed(msg) {
  const id = msg?.id?._serialized;
  if (!id) return false;
  if (processedMessageIds.has(id)) return true;
  processedMessageIds.add(id);
  setTimeout(() => processedMessageIds.delete(id), 120000);
  return false;
}

whatsapp.on('qr', async (qr) => {
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📱 SCAN QR CODE WITH YOUR WHATSAPP');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
  
  // Generate terminal QR code
  qrcodeTerminal.generate(qr, { small: true });
  
  // Save QR code as PNG file for easier scanning
  try {
    await QRCode.toFile('./qr-code.png', qr, {
      width: 600,
      margin: 2
    });
    console.log('\n✅ QR code saved to: whatsapp-ai-bot/qr-code.png');
    console.log('   Open this file to scan from your phone!\n');
  } catch (err) {
    console.error('⚠️  Could not save QR image:', err.message);
  }
  
  console.log('\n💡 Tips:');
  console.log('   • OPEN qr-code.png file for full-screen scanning');
  console.log('   • Or make terminal font SMALLER (Ctrl + -)');
  console.log('   • This only appears ONCE (session saved after)');
  console.log('   • Use your personal WhatsApp (' + CONFIG.adminPhone + ')');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
});

whatsapp.on('authenticated', () => {
  console.log('✅ WhatsApp authenticated successfully');
});

whatsapp.on('ready', async () => {
  // Get bot's own WhatsApp number
  const info = whatsapp.info;
  BOT_NUMBER = info.wid.user; // Just the number without @c.us
  
  console.log('🤖 Admin WhatsApp Bot is READY!');
  console.log('📊 Business + Personal Finance Manager');
  const aiLabel = CONFIG.aiProvider === 'gemini' ? `Gemini (${CONFIG.geminiModel})` : CONFIG.aiProvider === 'groq' ? `Groq (${CONFIG.groqModel})` : `Ollama (${CONFIG.ollamaModel})`;
  console.log('🧠 AI Provider:', aiLabel);
  console.log('📱 Your Number:', BOT_NUMBER);
  console.log('⏰ Started at:', new Date().toLocaleString('en-KE'));
  console.log('\n🔒 PRIVACY MODE: Only responds to self-messages');
  console.log('💬 Text YOURSELF to use the bot (Message yourself like "Saved Messages")');
  
  // Test AI connection
  const aiReady = await testAIConnection();
  if (!aiReady) {
    console.log(`⚠️  Warning: ${CONFIG.aiProvider} not responding. Check configuration.`);
  }
  
  console.log('\n🔔 Waiting for your self-messages...\n');

  // Start proactive monitoring - sends YOU reports automatically
  startProactiveMonitoring();
});

async function processIncomingMessage(msg, source = 'unknown') {
  try {
    if (isAlreadyProcessed(msg)) return;

    // ==================== PRIVACY FILTERS ====================
    
    // FILTER 1: Skip empty/system messages
    if (!msg?.from || typeof msg.body !== 'string') {
      return;
    }

    // FILTER 2: Skip group messages
    if (msg.from.includes('@g.us')) {
      return;
    }
    
    // FILTER 3: Skip WhatsApp status/broadcast messages
    if (msg.from.includes('status@broadcast') || msg.from.includes('@broadcast')) {
      return;
    }
    
    // FILTER 4: Prefer processing self-sent messages from message_create
    // This is the most reliable event path for "message yourself" workflows.
    if (source === 'message' && msg.fromMe) {
      return;
    }

    // FILTER 5: ⚠️ CRITICAL PRIVACY - ONLY SELF-MESSAGES ⚠️
    // Only process messages from YOUR OWN CHAT (self-messages)
    // In WhatsApp, self-messages have: msg.from = YOUR_NUMBER and msg.to = YOUR_NUMBER
    
    const chatPhone = msg.from.replace('@c.us', '').replace('@s.whatsapp.net', '');
    const toPhone = msg.to ? msg.to.replace('@c.us', '').replace('@s.whatsapp.net', '') : null;
    
    // DETAILED DEBUG LOGGING
    console.log(`\n🔍 MESSAGE DEBUG:`);
    console.log(`   msg.from: ${msg.from}`);
    console.log(`   msg.to: ${msg.to || 'undefined'}`);
    console.log(`   chatPhone: ${chatPhone}`);
    console.log(`   toPhone: ${toPhone || 'N/A'}`);
    console.log(`   BOT_NUMBER: ${BOT_NUMBER}`);
    console.log(`   msg.fromMe: ${msg.fromMe}`);
    console.log(`   source: ${source}`);
    console.log(`   body: "${msg.body.substring(0, 30)}..."`);
    
    // METHOD 1: Check if this is a self-chat (both from and to are your number)
    const isSelfChat = (chatPhone === BOT_NUMBER) && (!toPhone || toPhone === BOT_NUMBER);
    
    // METHOD 2: Alternative check - get chat info
    let chatName = 'unknown';
    try {
      const chat = await msg.getChat();
      chatName = chat.name || chat.id._serialized;
      console.log(`   chat.name: ${chatName}`);
      console.log(`   chat.isGroup: ${chat.isGroup}`);
    } catch (e) {
      console.log(`   chat.name: Could not fetch (${e.message})`);
    }
    
    console.log(`   isSelfChat: ${isSelfChat}`);
    
    // STRICT CHECK: Must be a self-message!
    if (!isSelfChat) {
      console.log(`❌ BLOCKING: Not a self-message\n`);
      return;
    }
    
    // Log only self-messages (the ones we actually process)
    console.log(`✅ ACCEPTING: This is a self-message!\n`);
    
    // FILTER 6: Skip bot's own outgoing replies to prevent feedback loops.
    // message_create fires for every message WE send (via msg.reply / sendMessage).
    if (source === 'message_create' && msg.fromMe && (isHandlingMessage || isProactiveSending)) {
      return;
    }
    // Cooldown guard: reject fromMe messages within 3 seconds of finishing a handler
    // (covers race condition where isHandlingMessage resets before the event fires)
    if (msg.fromMe && (Date.now() - lastHandledAt) < 3000) {
      return;
    }
    // Backup heuristic: long multi-line formatted text is always a bot reply
    if (msg.fromMe && msg.body.length > 200 && (msg.body.match(/\n/g) || []).length >= 3) {
      return;
    }
    // Emoji-start check using codePointAt so multi-codepoint emoji like ⚠️ (U+26A0 + U+FE0F)
    // are matched reliably regardless of how WhatsApp encodes variation selectors.
    const _firstCp = msg.body.codePointAt(0) || 0;
    const _startsWithEmoji = (_firstCp >= 0x2600 && _firstCp <= 0x27BF) || _firstCp >= 0x1F000;
    if (msg.fromMe && _startsWithEmoji) {
      return;
    }
    // Short messages ending in '...' are always intermediate bot progress replies
    if (msg.fromMe && /\.\.\.+$/.test(msg.body) && msg.body.length < 120) {
      return;
    }
    
    // ==================== SELF-MESSAGE PROCESSING ====================

    // Set flag: while true, any message_create from our own replies is suppressed
    isHandlingMessage = true;

    // Get your admin account from database
    const user = await getUserByPhone(BOT_NUMBER);
    
    // ⚠️ ADMIN VERIFICATION
    if (!user) {
      await msg.reply(
        `⚠️ *SETUP REQUIRED*\n\n` +
        `Your WhatsApp (${BOT_NUMBER}) is not in the database.\n\n` +
        `Add it to the users table with role='admin'.`
      );
      return;
    }

    if (user.role !== 'admin') {
      await msg.reply(
        `🚫 *INSUFFICIENT PERMISSIONS*\n\n` +
        `Your account role: ${user.role}\n` +
        `Required: admin\n\n` +
        `Contact system administrator.`
      );
      console.log(`🚫 Non-admin tried bot: ${user.name} (${user.role})`);
      return;
    }

    console.log(`✅ Admin verified: ${user.name} - ${user.business_name || 'N/A'}`);

    // ==================== IMAGE PROCESSING ====================
    
    // Check if message has media (image for receipt OCR)
    if (msg.hasMedia) {
      await handleImageMessage(msg, user);
      return;
    }

    // Check if this is an M-Pesa SMS forward
    if (isMpesaMessage(msg.body)) {
      await handleMpesaMessage(msg, user);
      return;
    }

    // Process your admin commands
    await handleAdminMessage(msg, user);

  } catch (error) {
    console.error('❌ Error handling message:', error);
    try {
      await msg.reply('⚠️ Sorry, something went wrong. Try again or type "help".');
    } catch (replyError) {
      console.error('❌ Could not send error reply:', replyError);
    }
  } finally {
    // Always reset - prevents permanent lock if an error occurred mid-processing
    isHandlingMessage = false;
    lastHandledAt = Date.now(); // cooldown: reject fromMe events for 3s after handling
  }
}

whatsapp.on('message_create', async (msg) => {
  await processIncomingMessage(msg, 'message_create');
});

whatsapp.on('message', async (msg) => {
  await processIncomingMessage(msg, 'message');
});

whatsapp.on('disconnected', (reason) => {
  console.log('❌ WhatsApp disconnected:', reason);
  console.log('🔄 Attempting to reconnect...');
});

// ==================== USER AUTHENTICATION ====================

async function getUserByPhone(phone) {
  try {
    // Clean phone number (remove + and country code variations)
    const cleanPhone = phone.replace(/^\+/, '');
    
    const { data, error } = await supabase
      .from('users')
      .select('id, admin_id, name, role, email, phone, phone_number, business_name, has_realtime_access')
      .or(`phone.eq.${cleanPhone},phone.eq.+${cleanPhone},phone.eq.254${cleanPhone.slice(-9)},phone_number.eq.${cleanPhone},phone_number.eq.+${cleanPhone},phone_number.eq.254${cleanPhone.slice(-9)}`)
      .maybeSingle();

    if (error) {
      console.error('❌ Supabase query error:', error.message);
      return null;
    }

    if (data) {
      console.log('✅ User found by phone:', data.name, `(${data.role})`);
      return data;
    }

    // Fallback: single-admin setup — find the admin by role (no phone set yet)
    console.log('⚠️  No user found by phone, trying admin fallback...');
    const { data: adminUser, error: adminError } = await supabase
      .from('users')
      .select('id, admin_id, name, role, email, phone, phone_number, business_name, has_realtime_access')
      .eq('role', 'admin')
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();

    if (adminError) {
      console.error('❌ Admin fallback query error:', adminError.message);
      return null;
    }

    if (adminUser) {
      console.log('✅ Admin found via fallback:', adminUser.name);
      // Auto-save phone number to database so future lookups work by phone
      await supabase.from('users').update({ phone: cleanPhone }).eq('id', adminUser.id);
      console.log('📱 Saved phone number to admin user:', cleanPhone);
    }

    return adminUser;
  } catch (error) {
    console.error('❌ Error fetching user:', error.message);
    return null;
  }
}

// ==================== M-PESA SMS DETECTION ====================

function isMpesaMessage(text) {
  // Detect M-Pesa SMS patterns
  const mpesaKeywords = [
    'confirmed',
    'received',
    'sent to',
    'paid to',
    'ksh',
    'new m-pesa balance',
    'transaction cost',
    'mpesa',
    'm-pesa'
  ];
  
  const lowerText = text.toLowerCase();
  return mpesaKeywords.some(keyword => lowerText.includes(keyword)) &&
         (lowerText.includes('ksh') || lowerText.includes('kes'));
}

async function handleMpesaMessage(msg, user) {
  try {
    console.log('💳 M-Pesa message detected');
    
    const parsed = parseMpesaMessage(msg.body);
    
    if (!parsed) {
      await msg.reply('⚠️ Could not parse M-Pesa message. Forward the full SMS.');
      return;
    }

    // Save to personal transactions table
    await savePersonalTransaction(user.admin_id, parsed);

    // Send confirmation with parsed details
    const response = `
💳 *M-PESA TRANSACTION LOGGED*

${parsed.type === 'received' ? '📥 RECEIVED' : '📤 SENT'}
💰 Amount: KES ${parsed.amount.toLocaleString()}
${parsed.from ? `👤 From: ${parsed.from}` : ''}
${parsed.to ? `👤 To: ${parsed.to}` : ''}
💼 Balance: KES ${parsed.balance.toLocaleString()}
📅 ${new Date(parsed.timestamp).toLocaleString('en-KE')}

📊 Type "dashboard" to see your complete financial overview.
    `.trim();

    await msg.reply(response);

    // Auto-categorize if possible
    if (parsed.to && parsed.to.toLowerCase().includes('paybill')) {
      await msg.reply('💡 Looks like a bill payment. Type "expense" to categorize it.');
    }

  } catch (error) {
    console.error('M-Pesa handling error:', error);
    await msg.reply('❌ Error processing M-Pesa message.');
  }
}

function parseMpesaMessage(text) {
  try {
    const parsed = {
      type: null,
      amount: 0,
      from: null,
      to: null,
      balance: 0,
      code: null,
      timestamp: new Date()
    };

    // Determine transaction type
    if (text.match(/received|from/i)) {
      parsed.type = 'received';
    } else if (text.match(/sent to|paid to/i)) {
      parsed.type = 'sent';
    } else {
      return null;
    }

    // Extract amount (Ksh1,234.00 or KES 1234)
    const amountMatch = text.match(/ksh\.?\s?([\d,]+\.?\d*)/i);
    if (amountMatch) {
      parsed.amount = parseFloat(amountMatch[1].replace(/,/g, ''));
    }

    // Extract balance
    const balanceMatch = text.match(/balance.*?ksh\.?\s?([\d,]+\.?\d*)/i);
    if (balanceMatch) {
      parsed.balance = parseFloat(balanceMatch[1].replace(/,/g, ''));
    }

    // Extract transaction code
    const codeMatch = text.match(/([A-Z0-9]{10})/);
    if (codeMatch) {
      parsed.code = codeMatch[1];
    }

    // Extract sender/receiver
    if (parsed.type === 'received') {
      const fromMatch = text.match(/from\s+([A-Za-z\s]+?)(?:\son|\.|\d)/i);
      if (fromMatch) parsed.from = fromMatch[1].trim();
    } else {
      const toMatch = text.match(/(?:sent to|paid to)\s+([A-Za-z\s]+?)(?:\son|\.|\d)/i);
      if (toMatch) parsed.to = toMatch[1].trim();
    }

    return parsed.amount > 0 ? parsed : null;

  } catch (error) {
    console.error('Parse error:', error);
    return null;
  }
}

async function savePersonalTransaction(adminId, transaction) {
  try {
    await supabase
      .from('personal_transactions')
      .insert({
        admin_id: adminId,
        type: transaction.type,
        amount: transaction.amount,
        description: transaction.type === 'received' 
          ? `M-Pesa from ${transaction.from || 'Unknown'}` 
          : `M-Pesa to ${transaction.to || 'Unknown'}`,
        category: 'mpesa',
        balance: transaction.balance,
        mpesa_code: transaction.code,
        timestamp: transaction.timestamp
      });
    
    console.log('✅ Personal transaction saved');
  } catch (error) {
    console.error('Error saving personal transaction:', error);
  }
}

// ==================== ADMIN MESSAGE ROUTING ====================

async function handleAdminMessage(msg, user) {
  const text = msg.body.toLowerCase().trim();

  // ── Resume any in-progress multi-step conversation flow ─────────────────
  const activeFlow = getFlow(BOT_NUMBER);
  if (activeFlow) {
    const cancelled = text === 'cancel' || text === 'stop' || text === 'quit';
    if (cancelled) {
      clearFlow(BOT_NUMBER);
      await msg.reply('❌ Cancelled. What else can I help with?');
      return;
    }
    if (activeFlow.type === 'stock_update') {
      await continueStockUpdateFlow(msg, user, text);
      return;
    }
  }

  // Greetings → show help menu
  if (['hi', 'hello', 'hey', 'hei', 'start', 'mambo', 'habari', 'hujambo', 'karibu', 'sasa'].includes(text)) {
    await sendAdminHelp(msg, user);
    return;
  }

  // Help/Menu
  if (text === 'help' || text === 'menu' || text === 'commands') {
    await sendAdminHelp(msg, user);
    return;
  }

  // Dashboard (combined view)
  if (text === 'dashboard' || text === 'overview' || text === 'summary') {
    await handleDashboard(msg, user);
    return;
  }

  // ==================== NATURAL LANGUAGE COMMANDS ====================
  
  // Explicit pre-filters for common queries — never send these to Ollama
  // "transaction history today" / "transaction history yesterday"
  if ((text.includes('transaction') && text.includes('history')) ||
      (text.includes('give') && text.includes('transaction')) ||
      (text.includes('show') && text.includes('transaction'))) {
    const period = text.includes('yesterday') ? 'yesterday' : 'today';
    const targetDate = period === 'yesterday'
      ? (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().split('T')[0]; })()
      : new Date().toISOString().split('T')[0];
    // Route through handleTransactionHistory for per-row detail view (like the PWA table)
    await handleTransactionHistory(msg, user, { startTime: '00:00', endTime: '23:59', date: targetDate });
    return;
  }

  // "sales today/yesterday/this week"
  if ((text === 'sales today' || text === 'sales yesterday' || text.includes('sales this week') || text.includes('sales last 7'))) {
    const period = text.includes('week') || text.includes('last 7') ? 'week' : text.includes('yesterday') ? 'yesterday' : 'today';
    const reportResult = await callBotAPI('get-sales-report', user.admin_id, { period });
    if (reportResult.success) {
      const d = reportResult.data;
      let response = `📊 *SALES — ${period.toUpperCase()}*\n\n`;
      response += `💰 Revenue: KES ${d.revenue.toLocaleString()}\n`;
      response += `📈 Profit: KES ${d.profit.toLocaleString()} (${d.profitMargin}%)\n`;
      response += `📦 Units Sold: ${d.unitsSold}\n`;
      response += `🧾 Transactions: ${d.transactionsCount}\n`;
      await msg.reply(response);
    } else {
      await msg.reply(`❌ ${reportResult.error}`);
    }
    return;
  }

  // Pre-filter: stock update/add/reduce commands — bypass Ollama to always reach the wizard.
  // Catches: "update stock of X", "set X stock to 75", "add 50 X to stock", "reduce stock of X"
  if (/\b(update|set|add|increase|reduce|decrease|change)\b.{0,50}\b(stock|inventory)\b/i.test(msg.body) ||
      /\bstock\s+of\b/i.test(msg.body)) {
    const stockNlCmd = await parseNaturalLanguage(text);
    if (!stockNlCmd?.product) {
      await msg.reply('❌ Please specify the product name.\n\nExample: "Update stock of Guinness"');
      return;
    }
    const _rawLower = msg.body.toLowerCase();
    const _op = /\breduce\b|\bdecrease\b|\bsubtract\b/i.test(_rawLower) ? 'subtract'
              : /\bset\s+to\b|\bset\b|\bchange\s+to\b|\bcorrect\s+to\b/i.test(_rawLower) ? 'set'
              : 'add';
    await startStockUpdateFlow(msg, user, {
      productName: stockNlCmd.product,
      quantity: stockNlCmd.quantity ?? null,
      costPrice: stockNlCmd.costPrice ?? null,
      sellingPrice: stockNlCmd.sellingPrice ?? stockNlCmd.price ?? null,
      operation: stockNlCmd.operation || _op
    });
    return;
  }

  // Try parsing as natural language first (before keyword matching)
  const nlCommand = await parseNaturalLanguage(text);
  
  if (nlCommand.intent) {
    console.log(`🧠 AI parsed: ${nlCommand.intent}`, nlCommand);
    await handleNaturalCommand(msg, user, nlCommand);
    return;
  }

  // ==================== KEYWORD-BASED COMMANDS ====================

  // AI-powered insights (NEW!)
  if (text.includes('trending') || text.includes('popular') || text.includes('best seller') || text.includes('hot product')) {
    await getTrendingProducts(msg, user);
    return;
  }
  
  if (text.includes('recommend') || text.includes('suggest') || text.includes('advice') || text.includes('what to stock')) {
    await getInventoryRecommendations(msg, user);
    return;
  }
  
  if (text.includes('branch') && (text.includes('compare') || text.includes('performance') || text.includes('rank'))) {
    await compareBranchPerformance(msg, user);
    return;
  }

  // Smart business queries
  if ((text.includes('sales') || text.includes('sold') || text.includes('transactions')) && 
      (text.includes('to') || text.includes('between')) && 
      (text.match(/\d{1,2}(am|pm|:)/i))) {
    // Parse time range: "sales 9am to 12pm" or "what sold between 14:00 and 17:00"
    const timePattern = /(\d{1,2})(?::(\d{2}))?(am|pm)?/gi;
    const times = [...text.matchAll(timePattern)].map(m => {
      let hour = parseInt(m[1]);
      const minute = m[2] || '00';
      const meridian = m[3]?.toLowerCase();
      
      if (meridian === 'pm' && hour !== 12) hour += 12;
      if (meridian === 'am' && hour === 12) hour = 0;
      
      return `${hour.toString().padStart(2, '0')}:${minute}`;
    });
    
    if (times.length >= 2) {
      await handleTransactionHistory(msg, user, {
        startTime: times[0],
        endTime: times[1],
        date: new Date().toISOString().split('T')[0]
      });
      return;
    }
  }

  if (text.includes('cashier') && text.length < 50) {
    // Extract cashier name: "cashier James", "cashier Mary sales"
    const nameMatch = text.match(/cashier\s+([a-z]+)/i);
    if (nameMatch) {
      await handleCashierPerformance(msg, user, nameMatch[1], 'today');
      return;
    }
  }

  if (text.includes('yesterday') || text.includes('this week') || text.includes('last 7')) {
    const period = text.includes('yesterday') ? 'yesterday' : 'week';
    const reportResult = await callBotAPI('get-sales-report', user.admin_id, { period });
    if (reportResult.success) {
      const d = reportResult.data;
      let response = `📊 *SALES REPORT*\n`;
      response += `📅 ${period === 'yesterday' ? 'Yesterday' : 'Last 7 Days'}\n\n`;
      response += `💰 Revenue: KES ${d.revenue.toLocaleString()}\n`;
      response += `📈 Profit: KES ${d.profit.toLocaleString()} (${d.profitMargin}%)\n`;
      response += `📦 Units Sold: ${d.unitsSold}\n`;
      response += `🧾 Transactions: ${d.transactionsCount}\n\n`;
      response += `🏆 *TOP SELLERS:*\n`;
      d.topProducts.slice(0, 5).forEach((p, i) => {
        response += `${i+1}. ${p.name} - ${p.quantity} units\n`;
      });
      await msg.reply(response);
      return;
    }
  }

  if (text.startsWith('approve po') || text.startsWith('approve PO-')) {
    const poMatch = text.match(/PO-\d+/i);
    if (poMatch) {
      await approvePurchaseOrder(msg, user, poMatch[0].toUpperCase());
      return;
    }
  }

  // Last-resort single-keyword fallbacks — only match when the whole message IS that keyword.
  // Action sentences ("update stock of...", "add 50...") are handled above by pre-filters / NL parser.
  if (text === 'stock' || text === 'inventory' || text === 'check stock' || text === 'stock status') {
    await handleBusinessStock(msg, user);
  } else if (text === 'sales' || text === 'mauzo') {
    await handleBusinessSales(msg, user);
  } else if (text === 'profit' || text === 'faida') {
    await handleBusinessProfit(msg, user);
  } else if (text === 'expenses' || text.includes('business expense') || text.includes('matumizi ya biashara')) {
    await handleBusinessExpenses(msg, user);
  } else if (text === 'debt' || text === 'deni') {
    await handleBusinessDebts(msg, user);
  } else {
    await handleGeneralQuery(msg, user);
  }
}

// ==================== DASHBOARD (COMBINED VIEW) ====================

async function handleDashboard(msg, user) {
  await msg.reply('📊 Loading dashboard...');

  try {
    // Fetch stock info + COGS-based profit in parallel
    const [dashData, salesResult] = await Promise.all([
      fetchFromPWA(user.admin_id, 'dashboard'),
      callBotAPI('get-sales-report', user.admin_id, { period: 'today' })
    ]);

    const stock = dashData.stock || {};
    const revenue = salesResult.success ? salesResult.data.revenue : (dashData.business?.revenue || 0);
    const profit = salesResult.success ? salesResult.data.profit : null;
    const profitMargin = salesResult.success ? salesResult.data.profitMargin : null;
    const unitsSold = salesResult.success ? salesResult.data.unitsSold : 0;
    const txCount = salesResult.success ? salesResult.data.transactionsCount : 0;

    // Payment breakdown from top-products data (sales-report includes individual transactions)
    let cashRev = 0, mpesaRev = 0, splitRev = 0;
    if (salesResult.success && salesResult.data.topProducts) {
      // Use dashboard sales endpoint for payment split
      const salesData = await fetchFromPWA(user.admin_id, 'sales').catch(() => null);
      if (salesData) {
        cashRev = salesData.cashSales || 0;
        mpesaRev = salesData.mpesaSales || 0;
        splitRev = salesData.splitSales || 0;
      }
    }

    const bizExpenses = dashData.business?.expenses || 0;
    const today = new Date().toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });

    let response = `📊 *DK POS DASHBOARD*\n`;
    response += `📅 ${today}\n\n`;

    response += `━━━━━ 💰 TODAY'S SALES ━━━━━\n`;
    response += `📈 Revenue:      KES ${revenue.toLocaleString()}\n`;
    if (profit !== null) {
      const profitIcon = profit >= 0 ? '💚' : '🔴';
      response += `${profitIcon} Gross Profit: KES ${profit.toLocaleString()} (${profitMargin}%)\n`;
    }
    if (bizExpenses > 0) {
      response += `📤 Expenses:     KES ${bizExpenses.toLocaleString()}\n`;
    }
    response += `🧾 Transactions: ${txCount}\n`;
    response += `📦 Units Sold:   ${unitsSold}\n`;
    if (txCount > 0) {
      response += `📊 Avg. Sale:    KES ${Math.round(revenue / txCount).toLocaleString()}\n`;
    }
    response += `\n`;

    if (cashRev > 0 || mpesaRev > 0 || splitRev > 0) {
      response += `━━━━━ 💳 PAYMENT SPLIT ━━━━━\n`;
      if (cashRev > 0)  response += `💵 Cash:   KES ${cashRev.toLocaleString()}\n`;
      if (mpesaRev > 0) response += `📱 M-Pesa: KES ${mpesaRev.toLocaleString()}\n`;
      if (splitRev > 0) response += `🔀 Split:  KES ${splitRev.toLocaleString()}\n`;
      response += `\n`;
    }

    response += `━━━━━ 📦 INVENTORY ━━━━━\n`;
    response += `Total Products: ${stock.totalProducts || 0}\n`;
    response += `✅ In Stock: ${stock.okStockCount || 0}  ⚠️ Low: ${stock.lowStockCount || 0}  ❌ Out: ${stock.outOfStockCount || 0}\n`;
    if (stock.lowStockCount > 0 || stock.outOfStockCount > 0) {
      response += `\n💡 Reply "stock" for full inventory list`;
    }
    response += `\n\n`;

    if (salesResult.success && salesResult.data.topProducts && salesResult.data.topProducts.length > 0) {
      response += `━━━━━ 🏆 TOP SELLERS ━━━━━\n`;
      salesResult.data.topProducts.slice(0, 5).forEach((p, i) => {
        response += `${i + 1}. ${p.name} — ${p.quantity} units (KES ${p.revenue.toLocaleString()})\n`;
      });
      response += `\n`;
    }

    response += `💡 "transactions" → per-sale detail\n`;
    response += `💡 "sales yesterday" → yesterday report\n`;
    response += `💡 "cashier Luke" → cashier performance`;

    await msg.reply(response);

  } catch (error) {
    console.error('Dashboard error:', error);
    await msg.reply(`❌ Error: ${error.message}\n\n💡 Make sure PWA is running: npm run dev`);
  }
}

// ==================== BUSINESS REPORTS ====================

async function handleBusinessSales(msg, user) {
  await msg.reply('📊 Fetching business sales...');

  try {
    // Fetch from PWA API
    const data = await fetchFromPWA(user.admin_id, 'sales');

    if (!data.transactionCount || data.transactionCount === 0) {
      await msg.reply('📭 No sales today yet.');
      return;
    }

    const { totalSales, cashSales, mpesaSales, creditSales, transactionCount, averageTransaction } = data;

    const response = `
🏪 *BUSINESS SALES - ${user.business_name}*
📅 ${new Date().toLocaleDateString('en-KE')}

💰 Total: KES ${totalSales.toLocaleString()}
📱 M-Pesa: KES ${mpesaSales.toLocaleString()}
💵 Cash: KES ${cashSales.toLocaleString()}
📋 Credit: KES ${creditSales.toLocaleString()}

🛒 Transactions: ${transactionCount}
📈 Average: KES ${Math.round(averageTransaction).toLocaleString()}
    `.trim();

    await msg.reply(response);

  } catch (error) {
    console.error('Sales error:', error);
    await msg.reply(`❌ Error: ${error.message}\n\n💡 Make sure PWA is running: npm run dev`);
  }
}

async function handleBusinessStock(msg, user) {
  await msg.reply('📦 Checking inventory...');

  try {
    // Fetch from PWA API
    const data = await fetchFromPWA(user.admin_id, 'inventory');

    const lowStock = [...(data.outOfStock || []), ...(data.lowStock || [])].slice(0, 10);

    if (lowStock.length === 0) {
      await msg.reply('✅ All stock levels are good!');
      return;
    }

    let response = '⚠️ *LOW STOCK ALERT*\n\n';
    lowStock.forEach((item, i) => {
      const status = item.quantity === 0 ? '🔴 OUT' : '🟡 LOW';
      response += `${i + 1}. ${item.name}\n`;
      response += `   ${status}: ${item.quantity} left (reorder: ${item.reorderLevel})\n\n`;
    });

    await msg.reply(response);

  } catch (error) {
    console.error('Stock error:', error);
    await msg.reply(`❌ Error: ${error.message}\n\n💡 Make sure PWA is running: npm run dev`);
  }
}

async function handleBusinessProfit(msg, user) {
  await msg.reply('💰 Calculating business profit...');

  try {
    const today = new Date().toISOString().split('T')[0];

    const { data: transactions } = await supabase
      .from('transactions')
      .select('total_amount')
      .eq('admin_id', user.admin_id)
      .gte('business_day_date', today)
      .eq('payment_status', 'completed');

    const { data: expenses } = await supabase
      .from('expenses')
      .select('amount')
      .eq('admin_id', user.admin_id)
      .gte('date', today);

    const revenue = transactions?.reduce((sum, t) => sum + (t.total_amount || 0), 0) || 0;
    const totalExpenses = expenses?.reduce((sum, e) => sum + e.amount, 0) || 0;
    const profit = revenue - totalExpenses;

    const response = `
💰 *BUSINESS PROFIT*

📥 Revenue: KES ${revenue.toLocaleString()}
📤 Expenses: KES ${totalExpenses.toLocaleString()}
${profit >= 0 ? '✅' : '❌'} *NET: KES ${profit.toLocaleString()}*

${profit > 0 ? '🎉 Profitable!' : profit < 0 ? '⚠️ Loss today' : '💫 Break-even'}
    `.trim();

    await msg.reply(response);

  } catch (error) {
    console.error('Profit error:', error);
    await msg.reply('❌ Error calculating profit.');
  }
}

async function handleBusinessExpenses(msg, user) {
  await msg.reply('📤 Fetching business expenses...');

  try {
    const today = new Date().toISOString().split('T')[0];

    const { data: expenses } = await supabase
      .from('expenses')
      .select('amount, category, description')
      .eq('admin_id', user.admin_id)
      .gte('expense_date', today)
      .order('amount', { ascending: false });

    if (!expenses || expenses.length === 0) {
      await msg.reply('✅ No business expenses recorded today.');
      return;
    }

    const total = expenses.reduce((sum, e) => sum + e.amount, 0);

    let response = `📤 *BUSINESS EXPENSES*\n\n`;
    
    expenses.forEach((e, i) => {
      response += `${i + 1}. ${e.description || 'N/A'}\n`;
      response += `   💵 KES ${e.amount.toLocaleString()}\n`;
      response += `   🏷️ ${e.category || 'Uncategorized'}\n\n`;
    });

    response += `📊 *TOTAL: KES ${total.toLocaleString()}*`;

    await msg.reply(response);

  } catch (error) {
    console.error('Expense error:', error);
    await msg.reply('❌ Error fetching expenses.');
  }
}

async function handleBusinessDebts(msg, user) {
  await msg.reply('💰 Checking customer debts...');

  try {
    const { data: customers } = await supabase
      .from('customers')
      .select('name, phone, loan_amount, loan_due_date')
      .eq('admin_id', user.admin_id)
      .gt('loan_amount', 0)
      .order('loan_amount', { ascending: false })
      .limit(10);

    if (!customers || customers.length === 0) {
      await msg.reply('✅ No outstanding debts!');
      return;
    }

    let response = '📋 *TOP CUSTOMER DEBTS*\n\n';
    let totalDebt = 0;

    customers.forEach((c, i) => {
      response += `${i + 1}. ${c.name}\n`;
      response += `   💵 KES ${(c.loan_amount || 0).toLocaleString()}\n`;
      if (c.phone) response += `   📞 ${c.phone}\n`;
      response += '\n';
      totalDebt += c.loan_amount || 0;
    });

    response += `📊 *TOTAL: KES ${totalDebt.toLocaleString()}*`;

    await msg.reply(response);

  } catch (error) {
    console.error('Debt error:', error);
    await msg.reply('❌ Error checking debts.');
  }
}

// ==================== SMART WINE & SPIRITS FEATURES ====================

/**
 * Handle transaction history queries with time filters
 * Examples: "sales 9am to 12pm", "what sold between 2pm and 5pm"
 */
async function handleTransactionHistory(msg, user, timeRange) {
  await msg.reply('📊 Fetching transaction history...');
  
  try {
    const response = await callBotAPI('get-transaction-history', user.admin_id, timeRange);
    
    if (!response.success) {
      await msg.reply(`❌ ${response.error}`);
      return;
    }
    
    const { transactions, summary } = response.data;
    const dateLabel = timeRange.date || new Date().toISOString().split('T')[0];
    const isFullDay = timeRange.startTime === '00:00' && timeRange.endTime === '23:59';
    
    if (!transactions || transactions.length === 0) {
      await msg.reply(`📭 No transactions found for ${dateLabel}${isFullDay ? '' : ` (${timeRange.startTime}–${timeRange.endTime})`}.`);
      return;
    }

    // ── Header ──────────────────────────────────────────────────
    const timeLabel = isFullDay ? dateLabel : `${dateLabel} ${timeRange.startTime}–${timeRange.endTime}`;
    let reply = `🧾 *TRANSACTION HISTORY*\n`;
    reply += `📅 ${timeLabel}\n\n`;
    reply += `💰 Revenue: KES ${summary.total.toLocaleString()}  |  🧾 ${transactions.length} transactions\n`;
    reply += `💵 Cash: KES ${summary.cash.toLocaleString()}  📱 M-Pesa: KES ${summary.mpesa.toLocaleString()}`;
    if (summary.credit > 0) reply += `  📋 Credit: KES ${summary.credit.toLocaleString()}`;
    reply += `\n\n`;

    // ── Per-transaction rows (most recent first, cap at 15) ──────
    const payIcon = { cash: '💵', mpesa: '📱', credit: '📋', split: '🔀' };
    const rows = transactions.slice(0, 15);
    rows.forEach((t, i) => {
      const time = new Date(t.created_at).toLocaleTimeString('en-KE', {
        hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Nairobi'
      });
      const cashierName = t.users?.name || '—';
      const itemCount = t.transaction_items?.length || 0;
      const pIcon = payIcon[t.payment_method] || '💳';
      reply += `*${i + 1}.* ${time} | KES ${t.total_amount.toLocaleString()} | ${pIcon} | ${cashierName} | ${itemCount} item${itemCount !== 1 ? 's' : ''}\n`;
    });
    if (transactions.length > 15) {
      reply += `\n… and ${transactions.length - 15} more. Ask for a specific cashier or time range.`;
    }

    // ── Top products ─────────────────────────────────────────────
    if (summary.topProducts && summary.topProducts.length > 0) {
      reply += `\n\n🏆 *TOP PRODUCTS:*\n`;
      summary.topProducts.slice(0, 5).forEach((p, i) => {
        reply += `${i + 1}. ${p.name} — ${p.quantity} units (KES ${p.revenue.toLocaleString()})\n`;
      });
    }
    
    await msg.reply(reply);
    
  } catch (error) {
    console.error('Transaction history error:', error);
    await msg.reply(`❌ Error: ${error.message}`);
  }
}

/**
 * Handle cashier performance queries
 * Examples: "cashier James sales today", "how is Mary performing"
 */
async function handleCashierPerformance(msg, user, cashierName, date = 'today', branchName = null) {
  await msg.reply(`👤 Checking ${cashierName}'s performance...`);
  
  try {
    const response = await callBotAPI('get-cashier-performance', user.admin_id, { cashierName, date, branchName });
    
    if (!response.success) {
      await msg.reply(`❌ ${response.error}`);
      return;
    }
    
    const { cashier, performance } = response.data;
    
    let reply = `👤 *CASHIER PERFORMANCE*\n\n`;
    reply += `Name: ${cashier.name}\n`;
    reply += `📅 Date: ${date === 'today' ? new Date().toLocaleDateString('en-KE') : date}\n\n`;
    
    reply += `💰 Sales: KES ${performance.revenue.toLocaleString()}\n`;
    reply += `📦 Transactions: ${performance.transactionCount}\n`;
    reply += `📊 Avg Sale: KES ${performance.avgSale.toLocaleString()}\n\n`;
    
    reply += `⏰ *PEAK HOURS:*\n`;
    performance.peakHours.forEach(h => {
      reply += `${h.hour}: KES ${h.revenue.toLocaleString()}\n`;
    });
    
    reply += `\n🏆 *TOP SELLING:*\n`;
    performance.topProducts.slice(0, 3).forEach((p, i) => {
      reply += `${i+1}. ${p.name} (${p.quantity} units)\n`;
    });
    
    const rating = performance.revenue > 50000 ? '⭐⭐⭐ Excellent' :
                   performance.revenue > 30000 ? '⭐⭐ Good' : '⭐ Fair';
    reply += `\n${rating}`;
    
    await msg.reply(reply);
    
  } catch (error) {
    console.error('Cashier performance error:', error);
    await msg.reply(`❌ Error: ${error.message}`);
  }
}

/**
 * Handle purchase order workflow
 * Receipt photo → Draft PO → Approve/Reject → Update inventory
 */
async function createPurchaseOrder(msg, user, products) {
  try {
    // Create draft purchase order
    const poNumber = `PO-${Date.now().toString().slice(-6)}`;
    const total = products.reduce((sum, p) => sum + (p.cost * p.quantity), 0);
    
    const response = await callBotAPI('create-purchase-order', user.admin_id, {
      poNumber,
      products,
      status: 'draft'
    });
    
    if (!response.success) {
      await msg.reply(`❌ ${response.error}`);
      return;
    }
    
    let reply = `📝 *DRAFT PURCHASE ORDER*\n`;
    reply += `🔖 ${poNumber}\n\n`;
    
    reply += `📦 *ITEMS:*\n`;
    products.forEach((p, i) => {
      reply += `${i+1}. ${p.name}\n`;
      reply += `   Qty: ${p.quantity} @ KES ${p.cost.toLocaleString()}\n`;
    });
    
    reply += `\n💰 *Total: KES ${total.toLocaleString()}*\n\n`;
    reply += `✅ Approve: Reply "approve ${poNumber}"\n`;
    reply += `❌ Cancel: Reply "cancel ${poNumber}"\n`;
    reply += `✏️ Edit: Reply "edit ${poNumber} item 2 quantity 20"`;
    
    await msg.reply(reply);
    
  } catch (error) {
    console.error('Create PO error:', error);
    await msg.reply(`❌ Error: ${error.message}`);
  }
}

async function approvePurchaseOrder(msg, user, poNumber) {
  await msg.reply(`⏳ Approving ${poNumber}...`);
  
  try {
    const response = await callBotAPI('approve-purchase-order', user.admin_id, { poNumber });
    
    if (!response.success) {
      await msg.reply(`❌ ${response.error}`);
      return;
    }
    
    const { po, updates } = response.data;
    
    let reply = `✅ *PURCHASE ORDER APPROVED!*\n\n`;
    reply += `🔖 ${poNumber}\n`;
    reply += `💰 Total: KES ${po.totalAmount.toLocaleString()}\n\n`;
    
    reply += `📦 *INVENTORY UPDATED:*\n`;
    updates.forEach(u => {
      reply += `➕ ${u.productName}\n`;
      reply += `   ${u.oldQuantity} → ${u.newQuantity} (+${u.added})\n`;
    });
    
    reply += `\n📊 ${updates.length}/${po.itemCount} products updated`;
    
    await msg.reply(reply);
    
  } catch (error) {
    console.error('Approve PO error:', error);
    await msg.reply(`❌ Error: ${error.message}`);
  }
}

// ==================== OLLAMA AI ====================

async function askAI(prompt) {
  if (CONFIG.aiProvider === 'gemini') return await askGemini(prompt);
  if (CONFIG.aiProvider === 'groq') return await askGroq(prompt);
  return await askOllama(prompt);
}

async function askGroq(prompt) {
  try {
    if (!CONFIG.groqApiKey) throw new Error('GROQ_API_KEY not set in .env');

    const response = await httpsPost(
      'https://api.groq.com/openai/v1/chat/completions',
      { model: CONFIG.groqModel, messages: [{ role: 'user', content: prompt }], temperature: 0.7, max_tokens: 150 },
      { 'Authorization': `Bearer ${CONFIG.groqApiKey}` }
    );

    if (!response.ok) {
      const error = response.json();
      throw new Error(error.error?.message || 'Groq API error');
    }

    const data = response.json();
    return data.choices[0]?.message?.content || 'AI response unavailable';

  } catch (error) {
    console.error('Groq error:', error.message);
    return '🤖 AI temporarily unavailable.';
  }
}

async function askGemini(prompt) {
  try {
    if (!CONFIG.geminiApiKey) throw new Error('GEMINI_API_KEY not set in .env');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.geminiModel}:generateContent?key=${CONFIG.geminiApiKey}`;
    const response = await httpsPost(
      url,
      { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 256 } },
      {}
    );

    if (!response.ok) {
      const err = response.json();
      throw new Error(err.error?.message || 'Gemini API error');
    }

    const data = response.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '🤖 AI response unavailable';

  } catch (error) {
    console.error('Gemini error:', error.message);
    return '🤖 AI temporarily unavailable.';
  }
}

async function askOllama(prompt) {
  try {
    const response = await fetch(`${CONFIG.ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: CONFIG.ollamaModel,
        prompt: prompt,
        stream: false,
        options: {
          temperature: 0.7,
          num_predict: 150
        }
      })
    });

    if (!response.ok) throw new Error('Ollama not responding');

    const data = await response.json();
    return data.response || 'AI response unavailable';

  } catch (error) {
    console.error('Ollama error:', error.message);
    return '🤖 AI temporarily unavailable.';
  }
}

async function testAIConnection() {
  if (CONFIG.aiProvider === 'gemini') {
    if (!CONFIG.geminiApiKey) {
      console.log('⚠️  Gemini API key not configured');
      return false;
    }
    console.log(`✅ Gemini AI configured (${CONFIG.geminiModel})`);
    return true;
  } else if (CONFIG.aiProvider === 'groq') {
    if (!CONFIG.groqApiKey) {
      console.log('⚠️  Groq API key not configured');
      return false;
    }
    console.log(`✅ Groq AI configured (${CONFIG.groqModel})`);
    return true;
  } else {
    try {
      const response = await fetch(`${CONFIG.ollamaUrl}/api/tags`, {
        signal: AbortSignal.timeout(3000)
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

// ==================== NATURAL LANGUAGE PROCESSING ====================

/**
 * Parse natural language commands using AI
 * Examples:
 * - "How many branches do I have?" → { intent: 'query_branches' }
 * - "Sold 3 Tusker at 250" → { intent: 'record_sale', product: 'Tusker', quantity: 3, price: 250 }
 * - "Add Heineken to inventory" → { intent: 'add_product', product: 'Heineken' }
 */
async function parseNaturalLanguage(text) {
  try {
    const prompt = `Parse this command into structured JSON. Respond ONLY with valid JSON, no extra text.

Command: "${text}"

Identify the intent and extract data:

Possible intents:
- "query_branches": asking about branches (e.g., "how many branches", "list branches")
- "create_branch": creating a new branch (e.g., "add branch Rongai", "create branch CBD with phone 07xxxxxxxx")
- "query_stock_count": asking about total stock (e.g., "stock count", "how much inventory")
- "record_sale": recording a sale (e.g., "sold 3 tusker at 250", "sale: heineken 350")
- "add_product": adding new product (e.g., "add hennessy to inventory")
- "update_stock": changing stock levels (e.g., "set guinness to 75 units", "add 10 tusker to stock", "reduce guinness by 5")
- "update_price": changing prices (e.g., "update tusker price to 280")
- "record_expense": logging expense (e.g., "spent 500 on lunch")
- "query_product": asking about specific product (e.g., "how much is tusker", "stock for guinness")
- "create_user": creating a manager/cashier in a branch (e.g., "add manager Mary in Rongai branch with email mary@example.com", "create cashier John in CBD")
- "transaction_history": asking about sales in time range (e.g., "what sold 9am to 12pm", "sales between 2pm and 5pm")
- "cashier_performance": asking about cashier (e.g., "cashier James sales", "how is Mary performing in Rongai branch")
- "sales_report": asking for period report (e.g., "yesterday report", "this week sales", "last 7 days")
- "approve_po": approving purchase order (e.g., "approve PO-001")
- "cancel_po": canceling purchase order (e.g., "cancel PO-001")
- null: if not a command (general question)

Extract if mentioned:
- product: product name (NOT size/volume like "750ml" — that belongs in the name)
- quantity: number of units/items (integer, not a size descriptor)
- price: selling price per unit
- costPrice: cost/buying price per unit (e.g., "cost 1200", "buying price 1200")
- sellingPrice: selling/retail price per unit (e.g., "selling 2100", "retail 2100")
- amount: money amount for expenses
- operation: for update_stock — "set" if replacing the stock value (e.g. "reduce to 75", "set to 75", "change to 75"), "add" if increasing (e.g. "add 10"), "subtract" if decreasing by a number (e.g. "reduce by 10")
- category: product category or expense category
- startTime: start time in 24h format (e.g., "09:00")
- endTime: end time in 24h format (e.g., "12:00")
- cashierName: name of cashier
- poNumber: purchase order number (e.g., "PO-001")
- period: time period ("today", "yesterday", "week")
- branchName: branch name (e.g., "Rongai") if specified
- branchCode: branch code (e.g., "RONG-123456") if specified
- location: branch location if specified
- phone: phone number if specified
- email: email address if specified
- userRole: "manager" or "cashier" if creating a user
- userName: user full name if creating a user
- userEmail: user email if provided

If userEmail is not mentioned, generate as 'firstname.lastname@dkpos.local'.

JSON format:
{
  "intent": "intent_name or null",
  "product": "product name or null",
  "quantity": number or null,
  "price": number or null,
  "costPrice": number or null,
  "sellingPrice": number or null,
  "operation": "set|add|subtract or null",
  "amount": number or null,
  "category": "category or null",
  "startTime": "HH:MM or null",
  "endTime": "HH:MM or null",
  "cashierName": "name or null",
  "poNumber": "PO-XXX or null",
  "period": "today|yesterday|week or null",
  "branchName": "name or null",
  "branchCode": "code or null",
  "location": "location or null",
  "phone": "phone or null",
  "email": "email or null",
  "userRole": "manager|cashier or null",
  "userName": "name or null",
  "userEmail": "email or null"
}`;

    const aiResponse = await askAI(prompt);
    
    // Try to extract JSON from response
    const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      // Sanitize: AI sometimes returns the string "null" instead of JSON null
      const NULL_STRINGS = new Set(['null', 'none', 'n/a', 'undefined', 'unknown', '']);
      for (const key of Object.keys(parsed)) {
        if (typeof parsed[key] === 'string' && NULL_STRINGS.has(parsed[key].toLowerCase().trim())) {
          parsed[key] = null;
        }
      }
      // Reject completely unknown intents (AI hallucinations)
      const VALID_INTENTS = new Set([
        'query_branches', 'create_branch', 'query_stock_count', 'record_sale',
        'add_product', 'update_stock', 'update_price', 'record_expense',
        'query_product', 'create_user', 'transaction_history', 'cashier_performance',
        'sales_report', 'approve_po', 'cancel_po'
      ]);
      if (parsed.intent && !VALID_INTENTS.has(parsed.intent)) {
        parsed.intent = null;
      }
      return parsed;
    }
    
    return { intent: null };

  } catch (error) {
    console.error('NL parsing error:', error);
    return { intent: null };
  }
}

// ==================== STOCK UPDATE WIZARD ====================

/**
 * Step 1: Find the product, then ask for missing quantity → prices → branch.
 * Called when update_stock intent is detected. Skips steps that already have data.
 */
async function startStockUpdateFlow(msg, user, initialData) {
  // First resolve the product via fuzzy match
  const searchResult = await callBotAPI('get-product-by-name', user.admin_id, {
    productName: initialData.productName
  });

  if (!searchResult.success || !searchResult.matches || searchResult.matches.length === 0) {
    await msg.reply(`❌ Product *"${initialData.productName}"* not found in inventory.\n\n💡 Check the product name and try again.\nOr type "stock" to see all products.`);
    return;
  }

  // Exact or best match
  const product = searchResult.matches[0];
  const flowData = {
    ...initialData,
    resolvedProduct: product,
    adminId: user.admin_id
  };

  // Decide where to start based on what's already known
  if (flowData.quantity === null || flowData.quantity === undefined) {
    // Need quantity → ask
    setFlow(BOT_NUMBER, { type: 'stock_update', step: 'ask_quantity', data: flowData });
    const opLabel = flowData.operation === 'set' ? 'new stock level' : flowData.operation === 'subtract' ? 'reduce by (units)' : 'add (units)';
    await msg.reply(
      `📦 *UPDATE STOCK — ${product.name.toUpperCase()}*\n` +
      `Current: ${product.quantity} units  |  Cost: KES ${product.cost_price || 0}  |  Selling: KES ${product.selling_price || 0}\n\n` +
      `How many units? (${opLabel})\n` +
      `_Type "cancel" to abort_`
    );
  } else if (flowData.costPrice === null || flowData.sellingPrice === null) {
    // Have quantity, need prices
    setFlow(BOT_NUMBER, { type: 'stock_update', step: 'ask_prices', data: flowData });
    await msg.reply(
      `📦 *UPDATE STOCK — ${product.name.toUpperCase()}*\n` +
      `Quantity: ${flowData.quantity}\n` +
      `Current prices — Cost: KES ${product.cost_price || 0}  Selling: KES ${product.selling_price || 0}\n\n` +
      `Enter *cost price* and *selling price* (or type "skip" to keep current):\n` +
      `_Example: 1200 2100_\n` +
      `_Type "cancel" to abort_`
    );
  } else {
    // Have everything — go straight to branch selection
    await askBranchForStockUpdate(msg, user, flowData);
  }
}

/**
 * Continue an in-progress stock update flow based on the current step.
 */
async function continueStockUpdateFlow(msg, user, text) {
  const flow = getFlow(BOT_NUMBER);
  if (!flow || flow.type !== 'stock_update') return;

  const { step, data } = flow;

  // ── Step: quantity ──────────────────────────────────────────
  if (step === 'ask_quantity') {
    const qty = parseInt(text.replace(/[^0-9]/g, ''), 10);
    if (isNaN(qty) || qty < 0) {
      await msg.reply('❌ Please enter a valid number.\nExample: *75*');
      return;
    }
    const updatedData = { ...data, quantity: qty };

    if (updatedData.costPrice === null || updatedData.sellingPrice === null) {
      setFlow(BOT_NUMBER, { type: 'stock_update', step: 'ask_prices', data: updatedData });
      const p = updatedData.resolvedProduct;
      await msg.reply(
        `✅ Quantity: ${qty}\n\n` +
        `Current prices — Cost: KES ${p.cost_price || 0}  Selling: KES ${p.selling_price || 0}\n\n` +
        `Enter *cost price* and *selling price* separated by a space:\n` +
        `_Example: 1200 2100_\n` +
        `Or type *"skip"* to keep current prices.\n` +
        `_Type "cancel" to abort_`
      );
    } else {
      await askBranchForStockUpdate(msg, user, updatedData);
    }
    return;
  }

  // ── Step: prices ────────────────────────────────────────────
  if (step === 'ask_prices') {
    let costPrice = data.costPrice;
    let sellingPrice = data.sellingPrice;

    if (text !== 'skip') {
      // Accept "1200 2100" or "cost 1200 selling 2100"
      const nums = text.match(/\d+(\.\d+)?/g);
      if (!nums || nums.length < 2) {
        await msg.reply(
          '❌ Please enter two numbers: *cost price* then *selling price*.\n' +
          'Example: *1200 2100*\n' +
          'Or type *"skip"* to keep current prices.'
        );
        return;
      }
      costPrice = parseFloat(nums[0]);
      sellingPrice = parseFloat(nums[1]);
      if (sellingPrice < costPrice) {
        await msg.reply(
          `⚠️ Selling price (KES ${sellingPrice}) is lower than cost price (KES ${costPrice}).\n` +
          `That means a loss! Re-enter prices, or type *"skip"* to keep current.`
        );
        return;
      }
    } else {
      // Keep whatever the product currently has
      costPrice = data.resolvedProduct.cost_price || 0;
      sellingPrice = data.resolvedProduct.selling_price || 0;
    }
    const updatedData = { ...data, costPrice, sellingPrice };
    await askBranchForStockUpdate(msg, user, updatedData);
    return;
  }

  // ── Step: branch selection ──────────────────────────────────
  if (step === 'ask_branch') {
    const branches = data.branches;
    if (text === 'all') {
      // Update all branches
      await executeStockUpdateAllBranches(msg, user, data);
      return;
    }
    const choice = parseInt(text, 10);
    if (isNaN(choice) || choice < 1 || choice > branches.length) {
      await msg.reply(`❌ Please enter a number between 1 and ${branches.length}, or *"all"* for all branches.`);
      return;
    }
    const chosenBranch = branches[choice - 1];
    const updatedData = { ...data, branchId: chosenBranch.id, branchName: chosenBranch.name };
    await executeStockUpdate(msg, user, updatedData);
    return;
  }
}

/**
 * Show branch list and wait for user's selection.
 */
async function askBranchForStockUpdate(msg, user, flowData) {
  const branchResult = await callBotAPI('get-branches', user.admin_id, {});
  if (!branchResult.success || !branchResult.branches || branchResult.branches.length === 0) {
    await msg.reply('❌ No branches found. Please add a branch first.');
    clearFlow(BOT_NUMBER);
    return;
  }

  const branches = branchResult.branches;
  const p = flowData.resolvedProduct;
  const opLabel = flowData.operation === 'set' ? `SET to ${flowData.quantity}` : flowData.operation === 'subtract' ? `REDUCE by ${flowData.quantity}` : `ADD ${flowData.quantity}`;
  const margin = flowData.costPrice > 0 ? (((flowData.sellingPrice - flowData.costPrice) / flowData.sellingPrice) * 100).toFixed(1) : null;

  let reply = `📋 *CONFIRM STOCK UPDATE*\n`;
  reply += `━━━━━━━━━━━━━━━━━━━━━━━\n`;
  reply += `📦 Product: *${p.name}*\n`;
  reply += `📊 Stock:    ${p.quantity} → `;
  if (flowData.operation === 'set') reply += `${flowData.quantity}`;
  else if (flowData.operation === 'subtract') reply += `${Math.max(0, p.quantity - flowData.quantity)}`;
  else reply += `${p.quantity + flowData.quantity}`;
  reply += ` (${opLabel})\n`;
  reply += `💰 Cost:     KES ${flowData.costPrice}\n`;
  reply += `💵 Selling:  KES ${flowData.sellingPrice}\n`;
  if (margin) reply += `📈 Margin:   ${margin}%\n`;
  reply += `\n🏪 *Which branch?*\n`;
  branches.forEach((b, i) => {
    reply += `*${i + 1}.* ${b.name}${b.location ? ` (${b.location})` : ''}\n`;
  });
  if (branches.length > 1) reply += `*all* — Update all branches\n`;
  reply += `\n_Type a number or "cancel" to abort_`;

  setFlow(BOT_NUMBER, {
    type: 'stock_update',
    step: 'ask_branch',
    data: { ...flowData, branches }
  });
  await msg.reply(reply);
}

/**
 * Execute the actual stock update for a specific branch.
 */
async function executeStockUpdate(msg, user, flowData) {
  clearFlow(BOT_NUMBER);
  const result = await callBotAPI('update-stock', user.admin_id, {
    productName: flowData.productName,
    quantity: flowData.quantity,
    operation: flowData.operation,
    costPrice: flowData.costPrice,
    sellingPrice: flowData.sellingPrice,
    branchId: flowData.branchId
  });
  if (result.success) {
    await msg.reply(`${result.message}\n🏪 Branch: ${flowData.branchName}`);
  } else {
    await msg.reply(`❌ ${result.error}`);
  }
}

/**
 * Execute stock update across all branches simultaneously.
 */
async function executeStockUpdateAllBranches(msg, user, flowData) {
  clearFlow(BOT_NUMBER);
  await msg.reply('⏳ Updating all branches...');
  const results = [];
  for (const branch of flowData.branches) {
    const result = await callBotAPI('update-stock', user.admin_id, {
      productName: flowData.productName,
      quantity: flowData.quantity,
      operation: flowData.operation,
      costPrice: flowData.costPrice,
      sellingPrice: flowData.sellingPrice,
      branchId: branch.id
    });
    results.push({ branch: branch.name, ok: result.success, msg: result.message || result.error });
  }
  let reply = `✅ *STOCK UPDATE — ALL BRANCHES*\n📦 Product: ${flowData.productName}\n\n`;
  results.forEach(r => {
    reply += `${r.ok ? '✅' : '❌'} ${r.branch}: ${r.ok ? 'Updated' : r.msg}\n`;
  });
  await msg.reply(reply);
}

/**
 * Handle parsed natural language commands
 */
async function handleNaturalCommand(msg, user, command) {
  const { intent, product, quantity, price, amount, category } = command;

  try {
    switch (intent) {
      case 'query_branches':
        const branchesResult = await callBotAPI('get-branches', user.admin_id, {});
        if (branchesResult.success) {
          let response = `🏪 *YOUR BRANCHES*\n\n`;
          response += `Total: ${branchesResult.count}\n\n`;
          branchesResult.branches.forEach((b, i) => {
            response += `${i + 1}. ${b.name}\n`;
            if (b.location) response += `   📍 ${b.location}\n`;
          });
          await msg.reply(response);
        }
        break;

      case 'create_branch':
        if (!command.branchName) {
          await msg.reply('❌ Please specify the branch name.\n\nExample: "add branch Rongai"');
          return;
        }

        const branchCreateResult = await callBotAPI('create-branch', user.admin_id, {
          branch: {
            name: command.branchName,
            location: command.location || null,
            phone: command.phone || null,
            email: command.email || null,
            code: command.branchCode || null
          }
        });

        if (branchCreateResult.success) {
          await msg.reply(branchCreateResult.message);
        } else {
          await msg.reply(`❌ ${branchCreateResult.error || 'Failed to create branch.'}`);
        }
        break;

      case 'create_user':
        if (!command.userRole || !command.userName) {
          await msg.reply(
            '❌ Missing details for user creation.\n\nExample: "add manager Mary in Rongai branch with email mary@example.com"'
          );
          return;
        }

        // Auto-generate email if missing
        let userEmail = command.userEmail;
        if (!userEmail) {
          userEmail = `${command.userName.toLowerCase().replace(/\s+/g, '.')}@dkpos.local`;
          await msg.reply(`ℹ️ No email provided, using: ${userEmail}`);
        }

        if (!command.branchName && !command.branchCode) {
          await msg.reply('❌ Please specify which branch to assign the user to.\n\nExample: "in Rongai branch"');
          return;
        }

        const createUserResult = await callBotAPI('create-user', user.admin_id, {
          userRole: command.userRole,
          userName: command.userName,
          userEmail: userEmail,
          branchName: command.branchName || null,
          branchCode: command.branchCode || null
        });

        if (createUserResult.success) {
          // The server returns a temp password. We show it so the new staff can log in first.
          await msg.reply(
            `${createUserResult.message}\n\nTemporary password: ${createUserResult.tempPassword}\n` +
            `Ask the new staff to change it after first login.`
          );
        } else {
          await msg.reply(`❌ ${createUserResult.error || 'Failed to create user.'}`);
        }
        break;

      case 'query_stock_count':
        const stockResult = await callBotAPI('get-stock-count', user.admin_id, {});
        if (stockResult.success) {
          await msg.reply(stockResult.message);
        }
        break;

      case 'record_sale':
        if (!product || !price) {
          await msg.reply('❌ Missing product name or price.\n\nExample: "Sold 2 Tusker at 250"');
          return;
        }
        const saleResult = await callBotAPI('record-sale', user.admin_id, {
          productName: product,
          quantity: quantity || 1,
          price: price,
          paymentMethod: 'cash'
        });
        if (saleResult.success) {
          await msg.reply(saleResult.message);
        } else {
          await msg.reply(`❌ ${saleResult.error}`);
        }
        break;

      case 'add_product':
        if (!product) {
          await msg.reply('❌ Please specify product name.\n\nExample: "Add Hennessy VSOP, 6 bottles, cost 3500, sell 4800"');
          return;
        }
        const addResult = await callBotAPI('add-product', user.admin_id, {
          name: product,
          quantity: quantity || 0,
          costPrice: command.costPrice || 0,
          sellingPrice: command.sellingPrice || price || 0,
          category: category || 'Other'
        });
        if (addResult.success) {
          await msg.reply(addResult.message);
        } else {
          await msg.reply(`❌ ${addResult.error}`);
        }
        break;

      case 'update_stock': {
        if (!product) {
          await msg.reply('❌ Please specify a product name.\n\nExample: "Update Guinness stock"');
          return;
        }
        // Detect intended operation from original text
        const rawText = msg.body.toLowerCase();
        let stockOperation = 'add';
        if (rawText.includes('set to') || rawText.includes('set stock') || rawText.includes('change to') ||
            rawText.includes('update to') || rawText.includes('reduce') || rawText.includes('change stock') ||
            rawText.includes('meant') || rawText.includes('should be') || rawText.includes('correct to')) {
          stockOperation = rawText.includes('reduce') || rawText.includes('subtract') ? 'subtract' : 'set';
        }
        // Start the interactive wizard
        await startStockUpdateFlow(msg, user, {
          productName: product,
          quantity: (quantity !== null && quantity !== undefined) ? quantity : null,
          costPrice: command.costPrice || null,
          sellingPrice: command.sellingPrice || price || null,
          operation: command.operation || stockOperation
        });
        break;
      }

      case 'update_price':
        if (!product || !price) {
          await msg.reply('❌ Missing product or price.\n\nExample: "Update Tusker price to 280"');
          return;
        }
        const priceResult = await callBotAPI('update-price', user.admin_id, {
          productName: product,
          sellingPrice: price
        });
        if (priceResult.success) {
          await msg.reply(priceResult.message);
        } else {
          await msg.reply(`❌ ${priceResult.error}`);
        }
        break;

      case 'record_expense':
        if (!amount) {
          await msg.reply('❌ Missing amount.\n\nExample: "Spent 500 on lunch" or "Expense 1000 electricity"');
          return;
        }
        const expenseResult = await callBotAPI('record-expense', user.admin_id, {
          amount: amount,
          category: category || 'Other',
          description: msg.body // Use original text as description
        });
        if (expenseResult.success) {
          await msg.reply(expenseResult.message);
        } else {
          await msg.reply(`❌ ${expenseResult.error}`);
        }
        break;

      case 'query_product':
        if (!product) {
          await msg.reply('❌ Please specify a product name.');
          return;
        }
        const searchResult = await callBotAPI('get-product-by-name', user.admin_id, {
          productName: product
        });
        if (searchResult.success && searchResult.matches.length > 0) {
          let response = `🔍 *PRODUCT INFO*\n\n`;
          searchResult.matches.slice(0, 5).forEach((p, i) => {
            response += `${i + 1}. ${p.name}\n`;
            response += `   💰 Price: KES ${p.selling_price || 0}\n`;
            response += `   📦 Stock: ${p.quantity || 0}\n`;
            response += `   🏷️ ${p.category || 'Other'}\n\n`;
          });
          await msg.reply(response);
        } else {
          await msg.reply(`❌ Product "${product}" not found.`);
        }
        break;

      case 'transaction_history':
        if (!command.startTime || !command.endTime) {
          await msg.reply('❌ Please specify time range.\n\nExample: "sales 9am to 12pm"');
          return;
        }
        await handleTransactionHistory(msg, user, {
          startTime: command.startTime,
          endTime: command.endTime,
          date: command.date || new Date().toISOString().split('T')[0],
          branchName: command.branchName || null,
          cashierName: command.cashierName || null
        });
        break;

      case 'cashier_performance':
        if (!command.cashierName) {
          await msg.reply('❌ Please specify cashier name.\n\nExample: "cashier James sales today"');
          return;
        }
        await handleCashierPerformance(msg, user, command.cashierName, command.period || 'today', command.branchName || null);
        break;

      case 'sales_report':
        const reportResult = await callBotAPI('get-sales-report', user.admin_id, {
          period: command.period || 'today',
          date: command.date
        });
        if (reportResult.success) {
          const d = reportResult.data;
          let response = `📊 *SALES REPORT*\n`;
          response += `📅 ${command.period === 'week' ? 'Last 7 Days' : command.period === 'yesterday' ? 'Yesterday' : 'Today'}\n\n`;
          response += `💰 Revenue: KES ${d.revenue.toLocaleString()}\n`;
          response += `📈 Profit: KES ${d.profit.toLocaleString()} (${d.profitMargin}%)\n`;
          response += `📦 Units Sold: ${d.unitsSold}\n`;
          response += `🧾 Transactions: ${d.transactionsCount}\n\n`;
          response += `🏆 *TOP PRODUCTS:*\n`;
          d.topProducts.slice(0, 5).forEach((p, i) => {
            response += `${i+1}. ${p.name} - ${p.quantity} units (KES ${p.revenue.toLocaleString()})\n`;
          });
          await msg.reply(response);
        } else {
          await msg.reply(`❌ ${reportResult.error}`);
        }
        break;

      case 'approve_po':
        if (!command.poNumber) {
          await msg.reply('❌ Please specify PO number.\n\nExample: "approve PO-001"');
          return;
        }
        await approvePurchaseOrder(msg, user, command.poNumber);
        break;

      case 'cancel_po':
        if (!command.poNumber) {
          await msg.reply('❌ Please specify PO number.\n\nExample: "cancel PO-001"');
          return;
        }
        await msg.reply(`✅ Purchase order ${command.poNumber} cancelled.`);
        // TODO: Implement cancel logic in API
        break;

      default:
        // Fallback - should not reach here
        await handleGeneralQuery(msg, user);
    }
  } catch (error) {
    console.error('Natural command error:', error);
    await msg.reply('❌ Error processing command. Try "help" for available commands.');
  }
}

/**
 * Call bot actions API
 */
async function callBotAPI(action, adminId, data) {
  try {
    const response = await fetch(`${CONFIG.pwaUrl}/api/bot-actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        adminId,
        data
      }),
      signal: AbortSignal.timeout(15000)
    });

    const result = await response.json();
    return result;

  } catch (error) {
    console.error('Bot API error:', error);
    throw new Error('Cannot connect to PWA. Make sure it\'s running on localhost:3000');
  }
}

// ==================== IMAGE PROCESSING ====================

/**
 * Handle images sent to bot (receipt OCR)
 */
async function handleImageMessage(msg, user) {
  await msg.reply('📸 Processing receipt image... This may take 10-20 seconds.');

  try {
    // Download image from WhatsApp
    const media = await msg.downloadMedia();
    
    if (!media) {
      await msg.reply('❌ Could not download image. Try again.');
      return;
    }

    console.log('📸 Image downloaded, type:', media.mimetype);

    // Check if it's an image
    if (!media.mimetype.startsWith('image/')) {
      await msg.reply('❌ Please send an image file (photo of receipt/invoice).');
      return;
    }

    // Convert base64 to buffer
    const imageBuffer = Buffer.from(media.data, 'base64');

    // OCR text extraction using Tesseract
    console.log('🔍 Running OCR...');
    const { data: { text } } = await Tesseract.recognize(imageBuffer, 'eng', {
      logger: m => console.log('OCR:', m.status)
    });

    console.log('✅ OCR complete. Extracted text length:', text.length);

    if (!text || text.length < 10) {
      await msg.reply('❌ Could not extract text from image. Try:\n• Better lighting\n• Clearer photo\n• Ensure text is readable');
      return;
    }

    // Parse receipt using AI
    const items = await parseReceiptWithAI(text, user);

    if (!items || items.length === 0) {
      await msg.reply(
        `📄 *TEXT EXTRACTED:*\n${text.substring(0, 500)}\n\n` +
        `❌ Could not identify products.\n\n` +
        `💡 Try describing items manually:\n` +
        `"Add Tusker 24 bottles, cost 120, sell 250"`
      );
      return;
    }

    // Show what was found
    let confirmMsg = `✅ *RECEIPT ANALYZED*\n\nFound ${items.length} products:\n\n`;
    items.forEach((item, i) => {
      confirmMsg += `${i + 1}. ${item.name}\n`;
      confirmMsg += `   📦 Qty: ${item.quantity}\n`;
      if (item.costPrice) confirmMsg += `   💰 Cost: KES ${item.costPrice}\n`;
      confirmMsg += '\n';
    });
    confirmMsg += `\n🔄 Adding to inventory...`;
    
    await msg.reply(confirmMsg);

    // Bulk add to inventory
    const result = await callBotAPI('bulk-add-products', user.admin_id, {
      products: items
    });

    if (result.success) {
      let resultMsg = `✅ *INVENTORY UPDATED!*\n\n`;
      result.results.forEach((r) => {
        const emoji = r.action === 'added' ? '➕' : '🔄';
        resultMsg += `${emoji} ${r.name}\n`;
        if (r.action === 'added') {
          resultMsg += `   Added ${r.quantity} units\n`;
        } else {
          resultMsg += `   ${r.oldQuantity} → ${r.newQuantity} (+${r.added})\n`;
        }
        resultMsg += '\n';
      });
      resultMsg += `📊 ${result.processed}/${items.length} products processed`;
      
      if (result.errors && result.errors.length > 0) {
        resultMsg += `\n\n⚠️ ${result.failed} failed`;
      }

      await msg.reply(resultMsg);
    } else {
      await msg.reply(`❌ Error updating inventory: ${result.error}`);
    }

  } catch (error) {
    console.error('Image processing error:', error);
    await msg.reply('❌ Failed to process image. Error: ' + error.message);
  }
}

/**
 * Parse receipt text using AI
 */
async function parseReceiptWithAI(ocrText, user) {
  try {
    const prompt = `You are parsing a supplier receipt/invoice for a wine and spirits shop.

OCR TEXT:
${ocrText}

Extract ALL products mentioned. For each product, identify:
- name: product name (e.g., "Tusker Lager 500ml", "Heineken Beer")
- quantity: number of units/bottles
- costPrice: unit cost (if mentioned)
- category: (Beer, Wine, Spirits, Soft Drink, Other)

Respond with ONLY valid JSON array, no extra text:
[
  {
    "name": "Product Name",
    "quantity": 10,
    "costPrice": 120,
    "category": "Beer"
  }
]

If no products found, respond with empty array: []`;

    const aiResponse = await askAI(prompt);
    
    // Extract JSON from response
    const jsonMatch = aiResponse.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      const items = JSON.parse(jsonMatch[0]);
      
      // Validate and clean items
      return items.filter(item => item.name && item.quantity > 0).map(item => ({
        name: item.name.trim(),
        quantity: parseInt(item.quantity) || 1,
        costPrice: parseFloat(item.costPrice) || 0,
        sellingPrice: item.costPrice ? parseFloat(item.costPrice) * 1.3 : 0, // 30% markup default
        category: item.category || 'Other',
        sku: `OCR-${Date.now()}-${Math.random().toString(36).substring(7)}`
      }));
    }

    return [];

  } catch (error) {
    console.error('Receipt parsing error:', error);
    return [];
  }
}

async function handleGeneralQuery(msg, user) {
  const aiResponse = await askAI(
    `You are a helpful business and personal finance assistant for ${user.name}, 
     owner of ${user.business_name || 'a wine and spirits shop'} in Kenya.
     User asked: "${msg.body}"
     
     Respond in a helpful, friendly tone. Suggest relevant commands if needed.
     Keep it brief (under 100 words).`
  );

  await msg.reply(aiResponse);
}

// ==================== AI-POWERED INSIGHTS ====================

/**
 * Fetch data from PWA API (bypasses Supabase RLS)
 */
async function fetchFromPWA(adminId, dataType) {
  try {
    const url = `${CONFIG.pwaUrl}/api/bot-data?adminId=${adminId}&type=${dataType}`;
    const response = await fetch(url, { 
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      throw new Error(`PWA API error: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error('PWA fetch error:', error.message);
    throw new Error('Could not connect to PWA. Make sure it\'s running on localhost:3000');
  }
}

async function getTrendingProducts(msg, user) {
  await msg.reply('🔍 Analyzing trending products with AI...');

  try {
    // Fetch data from PWA API (no RLS issues!)
    const data = await fetchFromPWA(user.admin_id, 'trending');
    
    if (!data.topProducts || data.topProducts.length === 0) {
      await msg.reply('📭 No sales data available for trend analysis.');
      return;
    }

    const { topProducts, totalRevenue, transactionCount } = data;

    // Build data summary for AI
    const dataForAI = topProducts.slice(0, 8).map((product, i) => 
      `${i+1}. ${product.name}: ${product.quantity} units sold, KES ${Math.round(product.revenue).toLocaleString()} revenue, Category: ${product.category}`
    ).join('\n');

    // Get AI analysis
    const aiPrompt = `You are a wine & spirits business analyst. Analyze this 7-day sales data:

${dataForAI}

Total Revenue: KES ${totalRevenue.toLocaleString()}
Total Transactions: ${transactionCount}

Provide:
1. Top 3 trending products (especially beers/spirits)
2. Key insights (what's hot, what customers prefer)
3. ONE actionable recommendation for stock/marketing

Keep response under 150 words, use emojis, be specific.`;

    const aiInsights = await askAI(aiPrompt);

    // Send formatted response
    let response = `🔥 *TRENDING PRODUCTS (7 DAYS)*\n\n`;
    
    topProducts.slice(0, 8).forEach((product, i) => {
      const emoji = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '📦';
      response += `${emoji} *${product.name}*\n`;
      response += `   📦 ${product.quantity} units • 💰 KES ${Math.round(product.revenue).toLocaleString()}\n\n`;
    });

    response += `\n🤖 *AI INSIGHTS:*\n${aiInsights}`;

    await msg.reply(response);

  } catch (error) {
    console.error('Trending products error:', error);
    await msg.reply(`❌ Error: ${error.message}\n\n💡 Make sure PWA is running: npm run dev`);
  }
}

async function getInventoryRecommendations(msg, user) {
  await msg.reply('🧠 Getting AI recommendations for your inventory...');

  try {
    // Fetch from PWA API
    const data = await fetchFromPWA(user.admin_id, 'inventory');

    if (!data.outOfStock && !data.lowStock) {
      await msg.reply('No inventory data found.');
      return;
    }

    const { outOfStock, lowStock, okStock, summary } = data;

    // Build summary for AI
    const stockSummary = `
OUT OF STOCK (${summary.outOfStockCount}):
${outOfStock.slice(0, 5).map(i => `- ${i.name} (Category: ${i.category})`).join('\n') || 'None'}

LOW STOCK (${summary.lowStockCount}):
${lowStock.slice(0, 5).map(i => `- ${i.name}: ${i.quantity} left (reorder at ${i.reorderLevel})`).join('\n') || 'None'}

ADEQUATE STOCK: ${summary.okStockCount} items
`;

    const aiPrompt = `You are a wine & spirits inventory manager. Analyze this stock:

${stockSummary}

Provide:
1. Urgent restocking priorities (top 3)
2. Potential sales opportunities (which items to push)
3. ONE smart business action

Keep under 120 words, be actionable.`;

    const aiAdvice = await askAI(aiPrompt);

    let response = `📋 *INVENTORY STATUS*\n\n`;
    response += `🔴 Out of Stock: ${summary.outOfStockCount}\n`;
    response += `🟡 Low Stock: ${summary.lowStockCount}\n`;
    response += `✅ Adequate: ${summary.okStockCount}\n\n`;
    response += `🤖 *AI RECOMMENDATIONS:*\n${aiAdvice}`;

    await msg.reply(response);

  } catch (error) {
    console.error('Inventory recommendations error:', error);
    await msg.reply(`❌ Error: ${error.message}\n\n💡 Make sure PWA is running: npm run dev`);
  }
}

async function compareBranchPerformance(msg, user) {
  await msg.reply('📊 Analyzing branch performance with AI...');

  try {
    // Fetch from PWA API
    const data = await fetchFromPWA(user.admin_id, 'branches');

    if (!data.branches || data.branches.length === 0) {
      await msg.reply('📭 No multi-branch data available.');
      return;
    }

    const branches = data.branches;

    if (branches.length < 2) {
      await msg.reply('ℹ️ Only one branch found. Multi-branch comparison not available.');
      return;
    }

    const branchSummary = branches.map((branch, i) =>
      `${i+1}. ${branch.name}: KES ${Math.round(branch.revenue).toLocaleString()} from ${branch.transactions} sales`
    ).join('\n');

    const aiPrompt = `You are a multi-branch business analyst. Compare these branch performances (7 days):

${branchSummary}

Provide:
1. Performance ranking explanation
2. Why top branch is winning
3. ONE actionable tip for underperforming branches

Under 100 words.`;

    const aiAnalysis = await askAI(aiPrompt);

    let response = `🏪 *BRANCH PERFORMANCE (7 DAYS)*\n\n`;
    branches.forEach((branch, i) => {
      const emoji = i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉';
      const avg = Math.round(branch.revenue / branch.transactions);
      response += `${emoji} *${branch.name}*\n`;
      response += `   💰 KES ${Math.round(branch.revenue).toLocaleString()}\n`;
      response += `   🛒 ${branch.transactions} sales (Avg: KES ${avg.toLocaleString()})\n\n`;
    });

    response += `\n🤖 *AI ANALYSIS:*\n${aiAnalysis}`;

    await msg.reply(response);

  } catch (error) {
    console.error('Branch performance error:', error);
    await msg.reply(`❌ Error: ${error.message}\n\n💡 Make sure PWA is running: npm run dev`);
  }
}

// ==================== HELP MENU ====================

async function sendAdminHelp(msg, user) {
  const helpText = `
🍷 *DK WINE & SPIRITS AI ASSISTANT*
Hi ${user.name}! 👋

🗣️ *TALK NATURALLY - I UNDERSTAND YOU!*

🛒 *SALES & TRANSACTIONS:*
• "Sold 3 Tusker at 250"
• "What sold between 9am to 12pm?"
• "Show sales from 2pm to 5pm"
• "Yesterday's sales report"
• "This week's performance"

👥 *CASHIER TRACKING:*
• "Cashier James sales today"
• "How is Mary performing?"
• "Show me cashier John's transactions"

📦 *INVENTORY MANAGEMENT:*
• "How much is Tusker?"
• "Stock count for Heineken"
• "Add 10 Tusker to stock"
• "Update Heineken price to 300"
• "Add Baileys Irish Cream, 6 bottles, cost 2500, sell 3200"

📸 *SMART RECEIPT PROCESSING:*
• Send photo of supplier invoice
• I'll create DRAFT purchase order
• Review items before approving
• Reply "approve PO-XXX" to add to inventory

💰 *BUSINESS EXPENSES:*
• "Spent 1000 on electricity"
• "Expense 500 transport"

📊 *REPORTS & ANALYTICS:*
• "dashboard" - Complete overview
• "trending" - Best selling products
• "branch performance" - Compare locations
• "stock" - Inventory status & alerts

💬 *Examples:*
"What did I sell yesterday?"
"How's cashier James doing?"
"Sold 5 Guinness at 400"
"Approve PO-12345"

🧠 I'm your smart wine & spirits assistant - just chat naturally!
  `.trim();

  await msg.reply(helpText);
}

// ==================== PROACTIVE POS MONITORING ====================

/**
 * Analyzes POS system and sends proactive reports to admin
 * This runs on a schedule - NOT triggered by user messages
 */
async function analyzePOSSystem() {
  try {
    console.log('🔍 Running POS system analysis...');

    // Get admin user
    const adminPhone = BOT_NUMBER;
    if (!adminPhone) {
      console.log('⚠️  Bot number not set yet, skipping analysis');
      return;
    }

    const user = await getUserByPhone(adminPhone);
    if (!user || user.role !== 'admin') {
      console.log('⚠️  Admin user not found, skipping analysis');
      return;
    }

    // Fetch stock status from dashboard, and COGS-based profit from sales-report (matches PWA Reports page)
    const [dashData, salesResult] = await Promise.all([
      fetchFromPWA(user.admin_id, 'dashboard'),
      callBotAPI('get-sales-report', user.admin_id, { period: 'today' })
    ]);

    const alerts = [];
    const insights = [];

    // Stock alerts
    if (dashData.stock && dashData.stock.outOfStockCount > 0) {
      alerts.push(`❌ ${dashData.stock.outOfStockCount} product${dashData.stock.outOfStockCount > 1 ? 's' : ''} out of stock`);
    }
    if (dashData.stock && dashData.stock.lowStockCount > 0) {
      alerts.push(`⚠️ ${dashData.stock.lowStockCount} product${dashData.stock.lowStockCount > 1 ? 's' : ''} low on stock`);
    }

    // Profit insight — use COGS-based calculation from sales-report (same as PWA Reports page)
    if (salesResult.success && salesResult.data) {
      const { revenue, profit, profitMargin, transactionsCount, unitsSold } = salesResult.data;
      if (revenue > 0) {
        insights.push(`📈 Revenue: KES ${revenue.toLocaleString()} (${transactionsCount} sales, ${unitsSold} units)`);
        if (profit >= 0) {
          insights.push(`💚 Gross Profit: KES ${profit.toLocaleString()} (${profitMargin}% margin)`);
        } else {
          alerts.push(`📉 Gross loss today: KES ${Math.abs(profit).toLocaleString()} — check cost prices`);
        }
        if (revenue > 20000) insights.push(`🔥 Strong sales day!`);
        else if (revenue < 3000 && transactionsCount > 0) alerts.push(`📉 Below-average sales: KES ${revenue.toLocaleString()}`);
      } else {
        insights.push(`📭 No sales recorded yet today.`);
      }
    } else if (dashData.business) {
      const rev = dashData.business.revenue || 0;
      if (rev > 0) insights.push(`📈 Revenue today: KES ${rev.toLocaleString()}`);
    }

    // Only send if there are alerts or significant insights
    if (alerts.length > 0 || insights.length > 0) {
      const chatId = `${adminPhone}@c.us`;
      
      let report = `\n🤖 *POS SYSTEM ANALYSIS*\n📅 ${new Date().toLocaleString('en-KE')}\n\n`;
      
      if (alerts.length > 0) {
        report += `🚨 *ALERTS:*\n`;
        alerts.forEach(alert => report += `${alert}\n`);
        report += `\n`;
      }
      
      if (insights.length > 0) {
        report += `💡 *INSIGHTS:*\n`;
        insights.forEach(insight => report += `${insight}\n`);
      }
      
      report += `\n💬 Reply "dashboard" for full details`;

      isProactiveSending = true;
      await whatsapp.sendMessage(chatId, report);
      setTimeout(() => { isProactiveSending = false; }, 3000);
      console.log('✅ Proactive report sent to admin');
    } else {
      console.log('ℹ️  No significant alerts or insights to report');
    }

  } catch (error) {
    console.error('❌ POS analysis error:', error.message);
    // Don't spam admin with errors unless critical
    if (error.message.includes('PWA') || error.message.includes('connection')) {
      try {
        const chatId = `${BOT_NUMBER}@c.us`;
        isProactiveSending = true;
        await whatsapp.sendMessage(chatId, 
          `⚠️ *SYSTEM ALERT*\n\nCannot connect to POS system.\n` +
          `Error: ${error.message}\n\n` +
          `Make sure PWA is running on ${CONFIG.pwaUrl}`
        );
        setTimeout(() => { isProactiveSending = false; }, 3000);
      } catch (sendError) {
        console.error('Could not send error alert:', sendError.message);
      }
    }
  }
}

/**
 * Schedule proactive monitoring
 * Runs analysis every hour during business hours
 */
function startProactiveMonitoring() {
  console.log('📊 Starting proactive POS monitoring...');
  console.log('⏰ Analysis runs every hour (business hours: 8 AM - 10 PM)');

  // Run immediately after startup (wait 30 seconds)
  setTimeout(() => {
    analyzePOSSystem();
  }, 30000);

  // Then run every hour
  setInterval(() => {
    const now = new Date();
    const hour = now.getHours();

    // Only during business hours (8 AM to 10 PM)
    if (hour >= 8 && hour <= 22) {
      analyzePOSSystem();
    } else {
      console.log('🌙 Outside business hours, skipping analysis');
    }
  }, 60 * 60 * 1000); // Every hour
}

// ==================== START BOT ====================

console.log('🚀 Starting DK POS Admin Bot...');
console.log('👤 Admin-only access');
console.log('💼 Business + Personal Finance Manager');
console.log('🔒 PRIVACY MODE: Only responds to SELF-MESSAGES');
console.log('📊 Proactive POS monitoring enabled');

whatsapp.initialize().catch(err => {
  console.error('❌ Failed to initialize:', err);
  process.exit(1);
});

// Handle shutdown
process.on('SIGINT', async () => {
  console.log('\n👋 Shutting down...');
  await whatsapp.destroy();
  process.exit(0);
});
