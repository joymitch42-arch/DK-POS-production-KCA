#!/bin/bash
# Fix Supabase Credentials

echo "🔧 Fixing Supabase Credentials"
echo "==============================="
echo ""
echo "📋 Your Supabase project URL:"
echo "   https://tgiffuxidhkldylsztqs.supabase.co"
echo ""
echo "❌ Problem: Missing ANON KEY in .env file"
echo ""
echo "📝 How to get your Supabase anon key:"
echo ""
echo "1. Go to: https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/settings/api"
echo ""
echo "2. Find section: 'Project API keys'"
echo ""
echo "3. Copy the 'anon public' key (starts with 'eyJ...')"
echo ""
echo "4. Paste it here:"
read -p "Supabase Anon Key: " ANON_KEY

if [ -z "$ANON_KEY" ]; then
    echo "❌ No key entered. Exiting."
    exit 1
fi

# Update .env file
cat > .env << EOF
# Supabase Configuration (from DK POS dashboard)
SUPABASE_URL=https://tgiffuxidhkldylsztqs.supabase.co
SUPABASE_ANON_KEY=$ANON_KEY

# Ollama Configuration
OLLAMA_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2:3b

# WhatsApp Bot Configuration
BOT_NAME=DK POS Assistant
BOT_LANGUAGE=swahili-english

# Optional: Restrict to specific phone numbers (comma-separated, without +)
# Leave empty to allow all registered users in database
# ALLOWED_PHONES=
EOF

echo ""
echo "✅ .env file updated!"
echo ""
echo "🧪 Testing connection..."
node test-complete.js
