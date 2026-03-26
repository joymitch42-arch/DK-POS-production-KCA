# WhatsApp Bot - Privacy & Security Documentation

## 🔒 PRIVACY GUARANTEE

This bot is designed with **PRIVACY FIRST** architecture. Your conversations with other people are **COMPLETELY PRIVATE** and never accessed by the bot.

---

## How It Works

### 1. Self-Message Only Architecture

The bot uses **THREE layers of privacy protection**:

#### Layer 1: Chat ID Verification
```javascript
const chatPhone = msg.from.replace('@c.us', '');
if (chatPhone !== BOT_NUMBER) {
  return; // Ignore - not your self-chat
}
```
- Checks if the chat is with your own number
- Any other person's chat is **immediately ignored**

#### Layer 2: Contact Double-Check  
```javascript
const contact = await msg.getContact();
if (contact.number !== BOT_NUMBER) {
  return; // Extra verification failed
}
```
- Additional verification to ensure it's truly a self-message
- Prevents any edge cases or spoofing

#### Layer 3: Bot Response Filter
```javascript
if (msg.fromMe && (msg.body.includes('📊') || msg.body.includes('✅'))) {
  return; // Skip bot's own responses
}
```
- Prevents infinite loops where bot responds to itself
- Uses proper parentheses to avoid operator precedence bugs

### 2. Proactive Monitoring (No Message Snooping)

Instead of monitoring all your messages, the bot:

✅ **Directly queries your POS database** (Supabase)
✅ **Fetches data from your PWA API** (localhost:3000)
✅ **Analyzes system health** (stock, sales, profit)
✅ **Sends reports to YOUR self-chat ONLY**

❌ **Does NOT read any messages** except those you send to yourself
❌ **Does NOT access conversations** with other people
❌ **Does NOT store chat history** with anyone

---

## What Data Is Accessed

### ✅ Data the Bot CAN Access:
- Messages you send to **yourself** only
- Your POS database (sales, stock, products)
- Your business transactions
- M-Pesa SMS you forward to yourself

### ❌ Data the Bot CANNOT Access:
- Your conversations with other people
- Messages from your contacts
- Group chats
- WhatsApp Status
- Any chat except your self-messages

---

## How to Use Safely

### Step 1: Open Your Self-Chat
In WhatsApp, you can message yourself:
- Search for your own phone number
- Or look for "Message Yourself" feature (if available)
- This creates a private space like "Saved Messages"

### Step 2: Send Commands
All bot commands work ONLY in this self-chat:
```
dashboard
sales  
stock
trending
```

### Step 3: Receive Automated Reports
Every hour during business hours (8 AM - 10 PM), the bot:
1. Analyzes your POS system
2. Checks for alerts (low stock, low sales, losses)
3. Sends report to YOUR self-chat
4. Never touches any other conversations

---

## Verification & Testing

### How to Verify Privacy Protection

1. **Check Terminal Logs**:
   ```bash
   cd whatsapp-ai-bot
   npm start
   ```
   Look for: `🔒 PRIVACY: Ignored message from...`

2. **Test with a Friend**:
   - Send a message to a friend
   - Bot should log: `🔒 PRIVACY: Ignored message from [friend's number]`
   - Bot should NOT respond in that chat

3. **Test Self-Message**:
   - Message yourself
   - Bot should respond only there

### Privacy Audit Checklist

- [ ] Bot number matches your WhatsApp number
- [ ] Console shows "PRIVACY: Ignored" for other chats
- [ ] Bot only responds in self-chat
- [ ] No responses in friend/customer chats
- [ ] Proactive reports only go to self-chat

---

## Technical Implementation

### Message Filtering Flow

```
Incoming Message
    ↓
[Is it a group?] → YES → IGNORE ✅
    ↓ NO
[Is it status/broadcast?] → YES → IGNORE ✅
    ↓ NO
[Is chat with your own number?] → NO → IGNORE ✅
    ↓ YES
[Contact verification] → FAIL → IGNORE ✅
    ↓ PASS
[Is it a bot response?] → YES → IGNORE ✅
    ↓ NO
PROCESS MESSAGE ✅ (Self-chat only!)
```

### Proactive Monitoring Flow

```
Every Hour (Business Hours)
    ↓
Query Supabase Database
    ↓
Fetch PWA API Data
    ↓
Analyze:
  - Stock levels
  - Sales performance
  - Profit/Loss
  - System health
    ↓
Generate Report
    ↓
Send to YOUR self-chat ONLY
(Never sent to other chats!)
```

---

## Security Best Practices

1. **Never share QR code** - It's your WhatsApp session
2. **Run bot on secure server** - Not on shared computers
3. **Use environment variables** - Never hardcode credentials
4. **Monitor logs** - Check for unauthorized access attempts
5. **Admin role only** - Bot requires admin role in database

---

## Troubleshooting Privacy Issues

### Problem: Bot responding to other chats

**Solution:**
```bash
# Check bot logs
cd whatsapp-ai-bot
npm start

# Look for:
# ✅ Should see: "🔒 PRIVACY: Ignored message from..."  
# ❌ Should NOT see: "📨 Self-message: ..." for other chats
```

### Problem: BOT_NUMBER not set correctly

The bot gets your number from WhatsApp session:
```javascript
BOT_NUMBER = whatsapp.info.wid.user;
```

If this fails:
- Re-scan QR code
- Check WhatsApp Web session
- Restart bot: `npm start`

### Problem: Monitoring too frequent/infrequent

Edit monitoring interval in `bot.js`:
```javascript
// Currently: Every 1 hour
setInterval(() => {...}, 60 * 60 * 1000);

// Change to 30 minutes:
setInterval(() => {...}, 30 * 60 * 1000);
```

---

## Data Privacy Compliance

✅ **GDPR Compliant**: No personal chat data stored
✅ **End-to-End**: Uses WhatsApp's E2E encryption
✅ **Local Processing**: AI runs locally (Ollama)
✅ **No Cloud AI**: No data sent to OpenAI/Claude/etc.
✅ **Minimal Logging**: Only self-messages logged for debugging

---

## Emergency: Disable Bot Immediately

If you suspect privacy violation:

```bash
# Kill the bot process
pkill -f "node.*bot.js"

# Or find and kill:
ps aux | grep bot.js
kill [PID]
```

Then:
1. Check logs for suspicious activity
2. Review code changes
3. Report issue to developer

---

## Questions?

**Q: Can the bot read my messages with customers?**
A: NO. The bot immediately ignores any chat that isn't your self-chat.

**Q: How do I know it's working correctly?**
A: Check terminal logs - you'll see "🔒 PRIVACY: Ignored..." for all other chats.

**Q: What if I accidentally give someone my QR code?**
A: Immediately logout from WhatsApp Web and re-scan with the bot.

**Q: Is my business data safe?**
A: Yes - data comes from your own Supabase database, not from WhatsApp. The bot never stores private messages.

---

**Last Updated**: March 2026
**Version**: 2.0 (Privacy-First Architecture)
