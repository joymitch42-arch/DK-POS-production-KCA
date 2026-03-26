# WhatsApp Bot Canonical Guide

This folder is now consolidated to a minimal maintenance set:

- SQL (active):
  - FIX-ALL-RLS-POLICIES.sql
  - FIX-ALL-BRANCH-IDS-COMPREHENSIVE.sql
- Docs (active):
  - START-HERE.md
  - TESTING-GUIDE.md

All other SQL/Markdown files were moved to archived/ for history.

## Purpose

Use this bot as an admin-only WhatsApp assistant for DK POS operations.

## Quick Start

1. Install dependencies:

```bash
cd /home/dkmbugua/DK-POS-production-KCA/whatsapp-ai-bot
npm install
```

2. Start Ollama in one terminal:

```bash
ollama serve
```

3. Start the bot in another terminal:

```bash
cd /home/dkmbugua/DK-POS-production-KCA/whatsapp-ai-bot
npm start
```

4. Scan QR code with the admin WhatsApp account.

## Database Fix Order

Run these in Supabase SQL Editor in this order:

1. FIX-ALL-RLS-POLICIES.sql
2. FIX-ALL-BRANCH-IDS-COMPREHENSIVE.sql

Notes:
- In FIX-ALL-BRANCH-IDS-COMPREHENSIVE.sql, replace the placeholder target_branch_id first.
- The branch script now validates that the branch ID exists before updating.

## Minimum Validation

After running SQL fixes and starting bot:

1. Send `help` from admin self-chat.
2. Send `dashboard` and verify response.
3. Create a sale in POS and verify branch-scoped records are visible.
4. Confirm no RLS insert/update errors in logs.

## Troubleshooting

- If bot does not respond: confirm .env values and Ollama service availability.
- If SQL fails: copy exact error and verify table existence in Supabase.
- If branch filtering fails: re-run branch script with the correct branch ID.
