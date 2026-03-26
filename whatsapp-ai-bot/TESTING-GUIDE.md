# WhatsApp Bot Testing Guide

This guide matches the current DK POS architecture:

- The PWA and WhatsApp bot operate on the same business tables.
- Managers and cashiers work in the POS.
- The WhatsApp bot is the admin assistant for reporting, inventory actions, branch-aware queries, and receipt-driven workflows.

## Active Files Only

Use only these active files in this folder:

- SQL:
  - FIX-ALL-RLS-POLICIES.sql
  - FIX-ALL-BRANCH-IDS-COMPREHENSIVE.sql
- Docs:
  - START-HERE.md
  - TESTING-GUIDE.md

## Pre-Flight Checklist

Before testing, confirm all of the following:

- The Next.js app starts from the project root.
- Ollama is installed and running.
- The bot dependencies are installed.
- The bot .env file points to the correct Supabase project.
- The admin user in the users table has the correct phone number.
- The admin user exists with role = admin.
- The branch data already exists in the branches table.

## Step 1: Apply Database Fixes

Run the SQL files in this order inside Supabase SQL Editor:

1. FIX-ALL-RLS-POLICIES.sql
2. FIX-ALL-BRANCH-IDS-COMPREHENSIVE.sql

Important notes:

- In the branch fix file, replace the target_branch_id placeholder before running it.
- The branch fix script validates that the selected branch exists.
- These scripts are intended to unblock bot and PWA operations against shared business tables.

## Step 2: Configure Bot Access

From the bot folder:

```bash
cd /home/dkmbugua/DK-POS-production-KCA/whatsapp-ai-bot
```

Confirm the .env file includes the correct values:

```bash
SUPABASE_URL=your-project-url
SUPABASE_ANON_KEY=your-anon-key
PWA_URL=http://localhost:3000
OLLAMA_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2:3b
ADMIN_PHONE=2547XXXXXXXX
```

Recommended server-side variable for the Next app:

```bash
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

Why this matters:

- The bot reporting routes are designed to read business data server-side.
- The write routes and reporting routes are more reliable when the service role key is available on the server.

## Step 3: Start Services

Terminal 1, start the app:

```bash
cd /home/dkmbugua/DK-POS-production-KCA
npm run dev
```

Terminal 2, start Ollama:

```bash
ollama serve
```

Terminal 3, start the WhatsApp bot:

```bash
cd /home/dkmbugua/DK-POS-production-KCA/whatsapp-ai-bot
npm start
```

Expected bot startup indicators:

- Supabase client initialized
- WhatsApp authenticated successfully
- Admin WhatsApp Bot is READY
- Waiting for your self-messages

## Step 4: Smoke Tests

Run these in your admin self-chat on WhatsApp.

### 4.1 Help

Send:

```text
help
```

Pass condition:

- The bot returns the admin help menu.

### 4.2 Dashboard

Send:

```text
dashboard
```

Pass condition:

- The bot returns business totals and stock summary without API errors.

### 4.3 Sales Summary

Send:

```text
sales
```

Pass condition:

- The bot returns today sales totals or a valid no-sales message.

### 4.4 Stock Summary

Send:

```text
stock
```

Pass condition:

- The bot returns low-stock or out-of-stock items.
- No missing field errors appear in the server logs.

### 4.5 Time-Range Transaction History

Send:

```text
what sold between 9am and 12pm
```

Pass condition:

- The bot returns transactions for that period.
- The response includes totals, payment breakdown, and top products.

### 4.6 Cashier Performance

Send:

```text
cashier James sales today
```

Pass condition:

- The bot returns cashier totals, average sale, peak hours, and top products.

### 4.7 Inventory Update

Send:

```text
add 12 Tusker to inventory
```

Pass condition:

- The inventory item is updated.
- The update is visible from the PWA inventory view.

### 4.8 Receipt Workflow

Send a supplier receipt image.

Pass condition:

- OCR runs.
- The bot extracts products.
- A draft purchase-order style workflow starts.
- Approval updates inventory successfully.

## Step 5: Cross-Interface Validation

After bot tests, validate that the PWA and bot agree.

1. Create or update data from the bot.
2. Open the PWA and verify the same data is visible.
3. Create a sale in the PWA.
4. Ask the bot for a time-range report that should include that sale.
5. Verify branch-aware filtering behaves correctly.

This is the core system promise: one business dataset, two operating surfaces.

## Step 6: Failure Patterns to Watch

These are the most important defects found during QA:

1. Legacy field-name mismatches

- Old camelCase names like paymentStatus, businessDayDate, reorderLevel, and loanAmount can break bot reporting if used against the current snake_case schema.

2. Missing admin_id on related inserts

- If transaction_items are inserted without admin_id, RLS can reject line items even when the transaction header succeeds.

3. Branchless data

- If branch_id is null in core tables, branch reports and filtering become unreliable.

4. Stale setup documentation

- Older guides that mention personal_transactions or retired setup scripts should not be used.

## Step 7: Local Validation Commands

Build the Next app:

```bash
cd /home/dkmbugua/DK-POS-production-KCA
npm run build
```

Run the bot smoke test:

```bash
cd /home/dkmbugua/DK-POS-production-KCA/whatsapp-ai-bot
npm test
```

Expected outcome:

- The Next build completes.
- The Ollama smoke test passes.

## Result Checklist

Use this final signoff checklist:

- [ ] SQL fixes applied successfully
- [ ] Admin phone linked correctly
- [ ] App starts successfully
- [ ] Bot starts successfully
- [ ] Dashboard works
- [ ] Sales report works
- [ ] Stock report works
- [ ] Time-range sales query works
- [ ] Cashier performance query works
- [ ] Inventory update works
- [ ] Receipt workflow works
- [ ] Bot and PWA show the same business state

If any item fails, capture:

- The exact command or message used
- The exact error shown in the terminal or API response
- Whether the failure happened in the bot, the Next API, or Supabase
