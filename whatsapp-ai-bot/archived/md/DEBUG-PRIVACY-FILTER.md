# WhatsApp Bot Privacy Filter Debug Guide

## Issue Description

The bot is:
- ❌ Responding to messages from contacts (shouldn't)
- ❌ NOT responding to your self-messages (should)
- ❌ Intercepting messages you send to contacts

## How to Test & Debug

### Step 1: Restart Bot with Debug Logging

```bash
cd whatsapp-ai-bot
./stop
./start.sh
```

Watch the terminal output carefully.

---

### Step 2: Test Self-Message (Should Work)

1. Open WhatsApp on your phone
2. **Message YOURSELF** (like "Saved Messages")
   - Long press your name in a chat
   - Select "Message yourself"
   - OR search for your own number
3. Send: `hello bot`

**Expected logs:**
```
🔍 MESSAGE DEBUG:
   msg.from: 254729239973@c.us
   msg.to: 254729239973@c.us
   chatPhone: 254729239973
   toPhone: 254729239973
   BOT_NUMBER: 254729239973
   msg.fromMe: true
   source: message_create
   body: "hello bot..."
   chat.name: You (or your number)
   isSelfChat: true
✅ ACCEPTING: This is a self-message!
```

**If bot doesn't respond:**
- Check BOT_NUMBER matches your actual number
- Check `isSelfChat: false` reason in logs

---

### Step 3: Test Contact Message (Should Be Blocked)

1. Have a friend send you a WhatsApp message
2. Or send message to yourself FROM a contact

**Expected logs:**
```
🔍 MESSAGE DEBUG:
   msg.from: 254712345678@c.us  (friend's number)
   chatPhone: 254712345678
   toPhone: 254729239973  (your number)
   BOT_NUMBER: 254729239973
   isSelfChat: false
❌ BLOCKING: Not a self-message
```

**If bot responds to contact:**
- This is the BUG
- Check `isSelfChat: true` even though it shouldn't be

---

### Step 4: Test Message TO Contact (Should Be Blocked)

1. Send a message to any contact
2. You should see it in bot logs but NOT get a reply

**Expected logs:**
```
🔍 MESSAGE DEBUG:
   msg.from: 254712345678@c.us  (contact's chat)
   msg.to: 254712345678@c.us  (sending TO contact)
   chatPhone: 254712345678
   toPhone: 254712345678
   BOT_NUMBER: 254729239973
   msg.fromMe: true
   isSelfChat: false
❌ BLOCKING: Not a self-message
```

**If bot intercepts this:**
- This is the BUG
- Bot should NOT process messages where chatPhone !== BOT_NUMBER

---

## Common Issues & Fixes

### Issue 1: BOT_NUMBER Not Set Correctly

**Symptom:** `BOT_NUMBER: undefined` in logs

**Fix:**
```bash
# Check if bot detected your number
grep "Your Number:" whatsapp-ai-bot/logs/*.log

# If not set, WhatsApp auth may have failed
# Re-authenticate:
rm -rf whatsapp-ai-bot/.wwebjs_auth
./start.sh
# Scan QR code again
```

---

### Issue 2: Self-Messages Use Different Format

**Symptom:** Self-messages show different `msg.from` format

**Check logs for:**
- `msg.from` format (might be `@s.whatsapp.net` instead of `@c.us`)
- Chat name (should be "You" or your name)

**Fix applied:**
- Code now handles both `@c.us` and `@s.whatsapp.net` formats

---

### Issue 3: WhatsApp Web Multi-Device

**Symptom:** Messages processed differently on multi-device

**Fix:**
- Disconnect other WhatsApp Web sessions
- Use only the bot's session
- Check `msg.fromMe` and `chat.isGroup` flags

---

## Understanding the Logs

### Self-Message (Correct):
```
chatPhone: 254729239973  (your number)
toPhone: 254729239973    (your number)
BOT_NUMBER: 254729239973 (your number)
isSelfChat: true         ✅
```

### Message FROM Contact (Should Block):
```
chatPhone: 254712345678  (their number)
toPhone: 254729239973    (your number)
BOT_NUMBER: 254729239973 (your number)
isSelfChat: false        ✅ Blocked
```

### Message TO Contact (Should Block):
```
chatPhone: 254712345678  (their number - the chat)
toPhone: 254712345678    (their number - recipient)
BOT_NUMBER: 254729239973 (your number)
isSelfChat: false        ✅ Blocked
```

---

## Share Debug Info

If the issue persists, share this from your terminal logs:

```
🔍 MESSAGE DEBUG:
   msg.from: [COPY THIS]
   msg.to: [COPY THIS]
   chatPhone: [COPY THIS]
   toPhone: [COPY THIS]
   BOT_NUMBER: [COPY THIS]
   msg.fromMe: [COPY THIS]
   source: [COPY THIS]
   chat.name: [COPY THIS]
   isSelfChat: [COPY THIS]
```

For BOTH:
1. A self-message test
2. A message from/to a contact

This will help identify the exact issue.

---

## Emergency: Disable Bot

If bot is spamming contacts:

```bash
cd whatsapp-ai-bot
./stop
```

Or kill the process:
```bash
pkill -f "node.*bot.js"
```

Then wait for debug analysis before restarting.
