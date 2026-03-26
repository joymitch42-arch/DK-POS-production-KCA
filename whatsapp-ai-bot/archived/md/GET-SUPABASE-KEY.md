# 🚨 IMPORTANT: Get Your Supabase Anon Key

## ❌ Current Issue
The Supabase ANON_KEY in `.env` file is invalid or incorrect.

## ✅ How to Fix (2 minutes)

### Step 1: Get Your Anon Key

1. **Open this URL in your browser:**
   ```
   https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/settings/api
   ```

2. **Look for section:** "Project API keys"

3. **Find the KEY labeled:** `anon` `public`
   - It's a LONG string starting with `eyJ...`
   - Example: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.ey...` (very long)

4. **Click the "Copy" button** next to it

### Step 2: Update the `.env` File

1. **Open file:** `whatsapp-ai-bot/.env`

2. **Find this line:**
   ```bash
   SUPABASE_ANON_KEY=eyJhbGci...
   ```

3. **Replace with your copied key:**
   ```bash
   SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOi... (paste full key)
   ```

4. **Save the file**

### Step 3: Test Again

```bash
cd whatsapp-ai-bot
node test-complete.js
```

**Expected Result:**
```
✅ Ollama is running
✅ Supabase tables accessible
✅ Users with phone numbers found
```

---

## 🔍 Alternative: Check if Key is in Next.js App

Your Next.js app might have the correct key. Check this file:

```bash
cat /home/dkmbugua/DK-POS-production-KCA/.env.local
```

Look for:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_KEY`

The value after `=` is your anon key.

---

## 📋 What the Anon Key Looks Like

```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRnaWZmdXhpZGhrbGR5bHN6dHFzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MzU5MDUxOTAsImV4cCI6MjA1MTQ4MTE5MH0.xO9Z7hQRwyT_WGf-9_jYXJCq3Yzl9H8e7o1HaGZ4BaQ
```

- ✅ Very long (300+ characters)
- ✅ Has 3 parts separated by `.` (dots)
- ✅ Starts with `eyJ`
- ✅ Contains only letters, numbers, dots, dashes, underscores

---

## 🆘 Still Not Working?

Run this command to see what key you currently have:

```bash
cd whatsapp-ai-bot
grep "SUPABASE_ANON_KEY" .env
```

Then compare with the key from Supabase dashboard.

---

## ✅ Once Fixed

After updating with correct key:

1. Test: `node test-complete.js`
2. All tests should pass
3. Then start bot: `npm start`
