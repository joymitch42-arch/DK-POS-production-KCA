# WhatsApp Bot - Quick Reference Card

## 🔒 PRIVACY-FIRST BOT

**This bot ONLY responds when you text YOURSELF**

---

## ✅ HOW TO USE

### 1. Open Your Self-Chat
- Open WhatsApp on your phone
- Search for your own number: **254729239973**
- Or use "Message Yourself" feature
- This is like your private notebook

### 2. Send Commands (to yourself only!)
```
dashboard          - Complete overview
sales              - Today's sales
stock              - Low stock alerts
trending           - Best sellers
help               - Full command list
```

### 3. Get Automated Reports
- Bot analyzes POS every hour (8 AM - 10 PM)
- Sends alerts to YOUR self-chat
- Never touches other conversations

---

## 🔐 PRIVACY GUARANTEE

### ✅ Bot WILL:
- Respond in self-chat only
- Send you hourly POS reports
- Process M-Pesa SMS you forward

### ❌ Bot will NEVER:
- Read your chats with other people
- Respond to your friends/customers
- Access conversations outside self-chat

---

## 🚀 START BOT

```bash
# Terminal 1: Start AI
ollama serve

# Terminal 2: Start Bot
cd whatsapp-ai-bot
npm start

# Scan QR code with your phone
# Message yourself to test!
```

---

## 🧪 TEST PRIVACY

1. **Message yourself**: `help`
   - ✅ Should respond

2. **Message a friend**: anything
   - ✅ Should NOT respond
   - ✅ Terminal shows: `🔒 PRIVACY: Ignored...`

3. **Friend messages you**: anything
   - ✅ Bot should NOT auto-reply
   - ✅ Terminal shows: `🔒 PRIVACY: Ignored...`

---

## 📊 Automated Reports

Every hour you'll receive (in self-chat):

```
🤖 POS SYSTEM ANALYSIS
📅 March 18, 2026 2:00 PM

🚨 ALERTS:
⚠️ 5 products low on stock
📉 Low sales today: KES 850

💡 INSIGHTS:
✅ Tusker is trending (15 sales)
```

---

## ⚠️ STOP BOT

```bash
# If bot misbehaves, kill it:
pkill -f "bot.js"

# Or Ctrl+C in the bot terminal
```

---

## 📞 SUPPORT

For privacy questions, see: [PRIVACY-SECURITY.md](PRIVACY-SECURITY.md)
For setup help, see: [START-HERE.md](START-HERE.md)
