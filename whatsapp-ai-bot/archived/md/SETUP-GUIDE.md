# 📱 WhatsApp AI Bot Setup Guide

## ✅ Step 1: Setup Database (One-Time)

1. **Open Supabase Dashboard**
   - Go to: https://supabase.com/dashboard
   - Select your project: `dk-KCA's Project`

2. **Run SQL Script**
   - Click **SQL Editor** (left sidebar, `</>` icon)
   - Click **New Query**
   - Copy and paste the contents of `add-phone-to-users.sql`
   - Click **Run** or press `Ctrl+Enter`
   - You should see: "Success. No rows returned"

3. **Verify Columns**
   - Go to **Table Editor** → **users** table
   - Check that these columns exist:
     - `phone_number` (text)
     - `admin_id` (text)

---

## 👤 Step 2: Add Your Phone Number

1. **Open Your POS System**
   - Go to: http://localhost:3000
   - Login as **Admin** (dm12@gmail.com)

2. **Navigate to Settings**
   - Click **Admin Settings** in the left sidebar

3. **Update Profile**
   - You'll see a **"My Profile"** section at the top
   - Enter your **WhatsApp phone number** (the one you'll scan QR with)
     - Format: `254729239973` or `0729239973`
   - Click **"Save Profile"**
   - You should see: ✅ "Profile updated successfully! Your phone number is now linked for WhatsApp Bot."

---

## 🤖 Step 3: Start the Bot

### **Terminal 1: Start Ollama**
```bash
cd ~/DK-POS-production-KCA/whatsapp-ai-bot
ollama serve
```
Keep this terminal running.

### **Terminal 2: Start WhatsApp Bot**
```bash
cd ~/DK-POS-production-KCA/whatsapp-ai-bot
npm start
```

You should see:
```
🤖 DK POS WhatsApp AI Bot Starting...
✅ Supabase connected
✅ Ollama connected
📱 Scan QR code with your WhatsApp...
```

---

## 📱 Step 4: Connect WhatsApp

1. **Make QR Code Scannable**
   - Press `Ctrl` + `-` (minus) several times to zoom out terminal
   - OR take a screenshot and zoom out on your phone

2. **Scan QR Code**
   - Open **WhatsApp** on your phone
   - Go to **Settings** → **Linked Devices**
   - Tap **"Link a Device"**
   - Scan the QR code from terminal

3. **Wait for Connection**
   - Terminal should show: `✅ WhatsApp connected!`

---

## 🧪 Step 5: Test the Bot

### **Send Test Messages (from another phone or WhatsApp Web)**

Send these to YOUR WhatsApp number (254729239973):

1. **Test 1: Sales Query**
   ```
   sales today
   ```
   Expected: Bot replies with today's sales summary

2. **Test 2: Inventory**
   ```
   stock levels
   ```
   Expected: Bot replies with inventory status

3. **Test 3: Help**
   ```
   help
   ```
   Expected: Bot replies with available commands

---

## 🎯 How It Works

```
┌──────────────────────────────────────────────────┐
│ 1. You save phone in POS → Stored in Supabase   │
└──────────────────────────────────────────────────┘
                        ↓
┌──────────────────────────────────────────────────┐
│ 2. You scan QR → Bot connects to YOUR WhatsApp  │
└──────────────────────────────────────────────────┘
                        ↓
┌──────────────────────────────────────────────────┐
│ 3. Customer messages → Bot checks Supabase       │
│    "Who owns 254729239973?"                      │
└──────────────────────────────────────────────────┘
                        ↓
┌──────────────────────────────────────────────────┐
│ 4. Bot finds: Daudi (admin_id: xxx)              │
└──────────────────────────────────────────────────┘
                        ↓
┌──────────────────────────────────────────────────┐
│ 5. Bot queries: Sales WHERE admin_id = xxx       │
└──────────────────────────────────────────────────┘
                        ↓
┌──────────────────────────────────────────────────┐
│ 6. Ollama AI formats → Bot sends reply           │
└──────────────────────────────────────────────────┘
```

---

## ❓ Troubleshooting

### **Profile not saving / Phone number stays NULL?**

**This is an RLS (Row Level Security) issue!**

1. Open Supabase Dashboard → SQL Editor
2. Run the script: `fix-users-rls-policy.sql`
3. This disables RLS on users table (allows updates)
4. Go back to Admin Settings → My Profile
5. Save your phone number again
6. Open browser console (F12) to see detailed logs:
   - Look for: `📤 Updating Supabase with: {...}`
   - Should see: `✅ Profile updated in Supabase`
   - Then see: `📊 Updated data: {...}` with your phone number

7. Verify in Supabase:
   ```sql
   SELECT name, email, phone_number FROM users WHERE email = 'dm12@gmail.com';
   ```
   Should show your phone number!

### **QR Code too big?**
- Press `Ctrl` + `-` to zoom out terminal
- OR `Ctrl` + `Right-click` → Zoom Out

### **"Phone number not registered"?**
- Go to Admin Settings → My Profile
- Make sure phone number is saved
- Format must be: 254XXXXXXXXX

### **Ollama not running?**
```bash
# Check if running
ps aux | grep ollama

# Start it
ollama serve
```

### **Bot not responding?**
1. Check terminal for errors
2. Verify Supabase connection (green ✅)
3. Verify Ollama connection (green ✅)
4. Check phone number in database:
   ```sql
   SELECT name, phone_number, admin_id FROM users WHERE email = 'dm12@gmail.com';
   ```

---

## 📞 Available Commands

Once connected, users can send:

- `sales today` - Today's sales
- `sales this week` - Week's sales
- `sales this month` - Month's sales
- `stock levels` / `inventory` - Stock status
- `low stock` - Items running low
- `expenses today` - Today's expenses
- `expenses this month` - Month's expenses
- `help` - Show all commands

---

## 🎉 Success Indicators

✅ SQL script runs without errors  
✅ Phone number visible in Admin Settings  
✅ Profile saves successfully  
✅ Ollama terminal shows "Listening on..."  
✅ Bot terminal shows "WhatsApp connected!"  
✅ Test message gets a reply from bot  

---

**Need Help?** Check the terminal logs for detailed error messages.
