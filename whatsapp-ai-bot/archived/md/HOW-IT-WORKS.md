# 🤖 HOW THE WHATSAPP BOT WORKS - COMPLETE GUIDE

## 🔄 The Connection Flow

```
Your Phone          WhatsApp Bot         Supabase DB        Ollama AI
    │                     │                    │                │
    │  1. Send message    │                    │                │
    │  "sales today"      │                    │                │
    ├──────────────────>  │                    │                │
    │                     │                    │                │
    │                     │  2. Find user      │                │
    │                     │  by phone number   │                │
    │                     ├───────────────────>│                │
    │                     │  SELECT * FROM     │                │
    │                     │  users WHERE       │                │
    │                     │  phone='254...'    │                │
    │                     │                    │                │
    │                     │  3. Return user    │                │
    │                     │  with admin_id     │                │
    │                     │<───────────────────┤                │
    │                     │                    │                │
    │                     │  4. Get their sales│                │
    │                     ├───────────────────>│                │
    │                     │  SELECT * FROM     │                │
    │                     │  transactions      │                │
    │                     │  WHERE admin_id=.. │                │
    │                     │                    │                │
    │                     │  5. Return sales   │                │
    │                     │<───────────────────┤                │
    │                     │                    │                │
    │                     │  6. Send data to AI│                │
    │                     │  for insight       │                │
    │                     ├───────────────────────────────────> │
    │                     │  "Generate response"                │
    │                     │                                     │
    │                     │  7. AI response    │                │
    │                     │<────────────────────────────────────┤
    │                     │  "Poa! Leo umetengeneza..."         │
    │                     │                    │                │
    │  8. Reply           │                    │                │
    │  "📊 LEO'S SALES   │                    │                │
    │   KES 45,000..."    │                    │                │
    │<──────────────────  │                    │                │
```

---

## ✅ YES - You Use YOUR OWN WhatsApp Number

### How It Works:

1. **YOU scan the QR code** with YOUR WhatsApp (personal or business)
2. **Bot runs on YOUR computer** (or VPS)
3. **Your WhatsApp becomes the bot**
4. Shop owners send messages TO your WhatsApp number
5. Bot responds automatically FROM your WhatsApp

### Example Setup:

```
Your WhatsApp: 0712 345 678
Bot runs on: Your laptop/VPS
Shop owners save: 0712 345 678 (as "DK POS Assistant")

Shop Owner 1 (0711 111 111) sends: "sales"
→ Bot checks DB for user with phone 0711111111
→ Finds their admin_id
→ Gets THEIR sales data only
→ Replies to 0711111111

Shop Owner 2 (0722 222 222) sends: "sales"
→ Bot checks DB for user with phone 0722222222
→ Finds their admin_id (different from Shop 1)
→ Gets THEIR sales data only
→ Replies to 0722222222
```

---

## 🔐 Security: How Multi-Tenant Isolation Works

### Database Structure:

```sql
-- Users Table
┌──────────┬───────────────┬──────────┬──────────────┐
│ id       │ admin_id      │ name     │ phone        │
├──────────┼───────────────┼──────────┼──────────────┤
│ user-1   │ shop-A-admin  │ John     │ 254711111111 │
│ user-2   │ shop-B-admin  │ Mary     │ 254722222222 │
│ user-3   │ shop-A-admin  │ Peter    │ 254733333333 │
└──────────┴───────────────┴──────────┴──────────────┘

-- Transactions Table
┌──────────┬───────────────┬────────┬──────────┐
│ id       │ admin_id      │ total  │ date     │
├──────────┼───────────────┼────────┼──────────┤
│ tx-1     │ shop-A-admin  │ 5000   │ today    │  ← John/Peter can see
│ tx-2     │ shop-B-admin  │ 8000   │ today    │  ← Only Mary can see
│ tx-3     │ shop-A-admin  │ 3000   │ today    │  ← John/Peter can see
└──────────┴───────────────┴────────┴──────────┘
```

### Bot Query Logic:

```javascript
// When John (254711111111) asks for sales:

// Step 1: Find John's admin_id
const user = await supabase
  .from('users')
  .select('admin_id')
  .eq('phone', '254711111111')
  .single();
// Returns: { admin_id: 'shop-A-admin' }

// Step 2: Get ONLY transactions for shop-A-admin
const sales = await supabase
  .from('transactions')
  .select('*')
  .eq('admin_id', user.admin_id);  // ← CRITICAL: Filters by admin_id
// Returns: tx-1, tx-3 (NOT tx-2)

// John sees: KES 8,000 (5000 + 3000)
// Mary sees: KES 8,000 (her own data)
```

### RLS Policies (Row Level Security):

Your Supabase already has RLS policies that enforce:
```sql
-- Policy on transactions table
CREATE POLICY "Users see only their org data"
ON transactions FOR SELECT
USING (admin_id = current_setting('app.current_admin_id'));

-- This means: Even if bot queries wrong data, 
-- Supabase blocks it at database level
```

---

## 📱 How to Register Users

### Method 1: In DK POS Dashboard (Existing Users)

1. User logs into DK POS
2. Goes to Profile/Settings
3. Adds phone number: `254712345678`
4. Saves

### Method 2: SQL (For testing/admin)

```sql
-- Update existing user
UPDATE users
SET phone = '254712345678'
WHERE email = 'john@example.com';

-- Check all users with phones
SELECT name, role, phone, admin_id
FROM users
WHERE phone IS NOT NULL;
```

### Method 3: Create Test User

```sql
-- Create a test user for bot
INSERT INTO users (
  id,
  admin_id,
  name,
  email,
  phone,
  role
) VALUES (
  gen_random_uuid(),
  (SELECT admin_id FROM users WHERE role = 'admin' LIMIT 1),
  'Test Bot User',
  'test-bot@example.com',
  '254712345678',  -- Your test phone
  'admin'
);
```

---

## 🧪 Testing the Bot (Step by Step)

### Test 1: Check Database

```bash
cd whatsapp-ai-bot
node test-complete.js
```

**Expected Output:**
```
✅ Ollama is running
✅ Supabase tables accessible
✅ Users with phone numbers found
✅ Bot flow working correctly
```

### Test 2: Add Your Phone to Database

**Option A: Use Supabase Dashboard**
1. Go to: https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/editor
2. Click "Table Editor" → "users"
3. Find your user row
4. Click "phone" column
5. Add: `254YOUR_PHONE` (without +, no spaces)
6. Save

**Option B: Use SQL**
```sql
-- Run this in Supabase SQL Editor
UPDATE users
SET phone = '254712345678'  -- YOUR PHONE HERE
WHERE email = 'your-email@example.com';

-- Verify
SELECT name, phone, admin_id
FROM users
WHERE phone = '254712345678';
```

### Test 3: Start Bot

```bash
# Terminal 1: Start Ollama
ollama serve

# Terminal 2: Start Bot
cd whatsapp-ai-bot
npm start
```

**Expected Output:**
```
🤖 WhatsApp AI Bot is READY!
📊 Connected to DK POS Database
🧠 AI Engine: Ollama llama3.2:3b

📱 Scan this QR code:
█████████████████████████████
█████████████████████████████
...
```

### Test 4: Connect WhatsApp

1. Open WhatsApp on your phone
2. Go to: Settings → Linked Devices → Link a Device
3. Scan the QR code from terminal
4. Wait for: "✅ WhatsApp authenticated"

### Test 5: Send Test Message

**From your phone (to yourself):**
```
help
```

**Expected Reply:**
```
🤖 DK POS Assistant - HELP MENU

📊 AVAILABLE COMMANDS:

💰 Business Queries:
• "sales" or "mauzo" - Today's sales
• "profit" or "faida" - Profit calculation
...
```

### Test 6: Test Sales Query

**Send:**
```
show me today's sales
```

**Expected Reply:**
```
📊 LEO'S SALES - Your Shop Name

💰 Total: KES 45,000
📱 M-Pesa: KES 32,000
💵 Cash: KES 13,000

🛒 Transactions: 23
📈 Average: KES 1,957

Poa sana! Business iko kwa nguvu!
```

---

## 🎯 Multiple Shop Owners Using Same Bot

### Setup Process:

1. **Shop Owner 1 (John)**:
   - Registers phone in DK POS: `254711111111`
   - Saves your bot number: `0712 345 678`
   - Sends message: "sales"
   - Gets ONLY his shop's data

2. **Shop Owner 2 (Mary)**:
   - Registers phone in DK POS: `254722222222`
   - Saves same bot number: `0712 345 678`
   - Sends message: "sales"
   - Gets ONLY her shop's data

3. **Shop Owner 3 (Peter)** (works for John):
   - Registers phone in DK POS: `254733333333`
   - His `admin_id` = same as John's
   - Sends message: "sales"
   - Gets John's shop data (shared admin_id)

### Data Isolation Guarantee:

```javascript
// Bot never mixes data because:
// 1. Each message includes sender's phone
// 2. Bot looks up phone → finds admin_id
// 3. Bot queries WHERE admin_id = that user's admin_id
// 4. Impossible to see other shops' data
```

---

## 🚀 Production Deployment

### Option 1: Run on Your PC (Simple)
```bash
# Keep these running 24/7
Terminal 1: ollama serve
Terminal 2: cd whatsapp-ai-bot && npm start

# Problem: Computer must stay on
```

### Option 2: Deploy to VPS (Recommended)
```bash
# On VPS (Ubuntu/Debian):
# 1. Install Ollama
curl -fsSL https://ollama.com/install.sh | sh

# 2. Install Node.js
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs

# 3. Install PM2 (process manager)
sudo npm install -g pm2

# 4. Clone your bot
git clone your-repo
cd whatsapp-ai-bot
npm install

# 5. Start services
ollama serve &
pm2 start bot.js --name dk-pos-bot
pm2 save
pm2 startup

# 6. Scan QR code (first time only)
pm2 logs dk-pos-bot
# Scan QR, then it stays connected
```

---

## ❓ FAQ

### Q1: Do I need a separate WhatsApp number for the bot?
**A:** No! You can use your existing WhatsApp. But for business, a dedicated WhatsApp Business number is recommended.

### Q2: Will shop owners see each other's data?
**A:** NO! Each user is isolated by `admin_id`. Database enforces this with RLS policies.

### Q3: What if my computer restarts?
**A:** You need to restart the bot and re-scan QR code (WhatsApp session expires). Use VPS + PM2 for auto-restart.

### Q4: Can I use official WhatsApp Business API?
**A:** Yes, but requires Meta approval (1-2 weeks) and costs money. Current solution (whatsapp-web.js) is instant and free.

### Q5: Is this against WhatsApp Terms of Service?
**A:** Yes, whatsapp-web.js is unofficial. Risk: Account suspension. Recommendation: Use dedicated business number, not personal.

---

## 🆘 Troubleshooting

### Bot doesn't respond to messages

**Check 1: Is Ollama running?**
```bash
curl http://localhost:11434/api/tags
# Should return list of models
```

**Check 2: Is phone registered?**
```sql
SELECT name, phone FROM users WHERE phone = '254YOUR_PHONE';
# Should return your user
```

**Check 3: Check bot logs**
```bash
cd whatsapp-ai-bot
npm start
# Watch for errors in terminal
```

### "Phone not registered" error

**Fix:**
```sql
-- In Supabase SQL Editor
UPDATE users
SET phone = '254712345678'  -- Your phone
WHERE email = 'your-email@example.com';
```

### WhatsApp disconnects frequently

**Solutions:**
1. Use VPS instead of local machine
2. Ensure stable internet connection
3. Use PM2 for auto-restart:
   ```bash
   pm2 start bot.js
   pm2 save
   ```

---

## ✅ Ready to Test?

Run this command:
```bash
cd whatsapp-ai-bot
node test-complete.js
```

This will verify:
- ✅ Ollama connection
- ✅ Supabase tables
- ✅ Phone number setup
- ✅ Complete bot flow

Then start the bot:
```bash
npm start
```

**Asante! 🇰🇪**
