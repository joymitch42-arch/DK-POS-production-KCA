# 🚀 QUICK START CARD

## Start Everything (One Command!)

```bash
cd ~/DK-POS-production-KCA
./go
```

## What It Does:

✅ Checks .env configuration  
✅ Starts Ollama AI  
✅ Starts PWA (localhost:3000)  
✅ Starts WhatsApp Bot  

Press **Ctrl+C** to stop everything!

---

## First Time Setup?

You need 3 things before `./go` will work:

### 1. Run SQL Setup (Once)
- Open: https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/sql
- Paste entire contents of: `whatsapp-ai-bot/setup-bot-database.sql`
- Click "Run"

### 2. Add Service Role Key (Once)
- Get key: https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/settings/api
- Reveal "service_role" key (NOT anon!)
- Add to **whatsapp-ai-bot/.env**:
  ```
  SUPABASE_SERVICE_ROLE_KEY=eyJ...your-key-here
  ```
- Add to **PWA .env.local** (create if missing):
  ```
  SUPABASE_SERVICE_ROLE_KEY=eyJ...same-key
  ```

### 3. Install Dependencies (Once)
```bash
cd whatsapp-ai-bot
npm install tesseract.js
```

**Then just run: `./go`** 🎉

---

## Current Status:

❌ **SERVICE_ROLE_KEY missing** — Add to .env files (see step 2)  
✅ **tesseract.js installed**  
✅ **start-all.sh created**  
✅ **go script ready**  

---

## Usage After Setup:

```bash
# Every morning:
cd ~/DK-POS-production-KCA
./go

# Then text yourself on WhatsApp:
"How many branches?"
"Sold 2 Tusker at 250"
[Send receipt photo]

# Press Ctrl+C when done
```

---

**Full Guide:** [IMPLEMENTATION-STEP-BY-STEP.md](IMPLEMENTATION-STEP-BY-STEP.md)  
**Commands:** [QUICK-REFERENCE.md](QUICK-REFERENCE.md)  
**Privacy:** [PRIVACY-SECURITY.md](PRIVACY-SECURITY.md)
