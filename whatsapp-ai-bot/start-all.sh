#!/bin/bash

# ==================================================================
# 🚀 ONE-COMMAND STARTUP SCRIPT
# Starts: Ollama → PWA → WhatsApp Bot (all services)
# ==================================================================

echo "🚀 DK POS + WhatsApp Bot Launcher"
echo "=================================="
echo ""

# ==================================================================
# ✅ PRE-FLIGHT CHECKS
# ==================================================================

echo "🔍 Checking configuration..."

# Check bot .env
if [ ! -f ".env" ]; then
    echo "❌ Missing: whatsapp-ai-bot/.env"
    echo "   Create .env file first!"
    exit 1
fi

# Check for SERVICE_ROLE_KEY in bot .env
if ! grep -q "SUPABASE_SERVICE_ROLE_KEY" .env || grep -q "SUPABASE_SERVICE_ROLE_KEY=$" .env || grep -q "SUPABASE_SERVICE_ROLE_KEY=\"\"" .env; then
    echo "❌ Missing: SUPABASE_SERVICE_ROLE_KEY in whatsapp-ai-bot/.env"
    echo ""
    echo "📝 TO FIX:"
    echo "   1. Go to: https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/settings/api"
    echo "   2. Find 'service_role' key (NOT anon key!)"
    echo "   3. Click 'Reveal' and copy the key"
    echo "   4. Add to whatsapp-ai-bot/.env:"
    echo "      SUPABASE_SERVICE_ROLE_KEY=eyJ...your-key-here"
    echo ""
    exit 1
fi

# Check PWA .env
if [ ! -f "../.env.local" ] && [ ! -f "../.env" ]; then
    echo "⚠️  Warning: No .env.local or .env in PWA root"
    echo "   Bot API might fail. Add SUPABASE_SERVICE_ROLE_KEY to root .env.local"
fi

# Check for SERVICE_ROLE_KEY in PWA .env
PWA_ENV_FILE="../.env.local"
[ ! -f "$PWA_ENV_FILE" ] && PWA_ENV_FILE="../.env"

if [ -f "$PWA_ENV_FILE" ]; then
    if ! grep -q "SUPABASE_SERVICE_ROLE_KEY" "$PWA_ENV_FILE" || grep -q "SUPABASE_SERVICE_ROLE_KEY=$" "$PWA_ENV_FILE"; then
        echo "⚠️  Warning: SUPABASE_SERVICE_ROLE_KEY missing in PWA .env"
        echo "   Bot actions API will not work!"
        echo ""
        echo "📝 TO FIX:"
        echo "   Add to $PWA_ENV_FILE:"
        echo "      SUPABASE_SERVICE_ROLE_KEY=eyJ...your-key-here"
        echo ""
        read -p "Continue anyway? (y/N): " -n 1 -r
        echo ""
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            exit 1
        fi
    fi
fi

echo "✅ Configuration looks good!"
echo ""

# ==================================================================
# 🧹 CLEANUP FUNCTION
# ==================================================================

cleanup() {
    echo ""
    echo "🛑 Shutting down all services..."
    
    # Kill background processes
    [ ! -z "$OLLAMA_PID" ] && kill $OLLAMA_PID 2>/dev/null && echo "   ✅ Ollama stopped"
    [ ! -z "$PWA_PID" ] && kill $PWA_PID 2>/dev/null && echo "   ✅ PWA stopped"
    [ ! -z "$BOT_PID" ] && kill $BOT_PID 2>/dev/null && echo "   ✅ Bot stopped"
    
    # Cleanup any orphaned processes (IMPORTANT: kills Chrome too!)
    pkill -9 -f "chrome.*wwebjs" 2>/dev/null && echo "   ✅ Chrome browser stopped"
    pkill -9 -f "node bot.js" 2>/dev/null
    pkill -f "ollama serve" 2>/dev/null
    pkill -f "next dev" 2>/dev/null
    
    echo ""
    echo "👋 All services stopped. Goodbye!"
    exit 0
}

trap cleanup SIGINT SIGTERM

# ==================================================================
# 🚀 START SERVICES
# ==================================================================

# 1. Start Ollama (only if AI_PROVIDER=ollama)
AI_PROVIDER_VAL=$(grep '^AI_PROVIDER=' .env 2>/dev/null | cut -d= -f2 | tr -d '[:space:]')
if [ "$AI_PROVIDER_VAL" = "ollama" ] || [ -z "$AI_PROVIDER_VAL" ]; then
    echo "📡 [1/3] Starting Ollama AI..."
    ollama serve > /tmp/ollama.log 2>&1 &
    OLLAMA_PID=$!
    sleep 2
    if ! curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
        echo "❌ Ollama failed to start. Check /tmp/ollama.log"
        cleanup
    fi
    echo "   ✅ Ollama ready at http://localhost:11434 (PID: $OLLAMA_PID)"
else
    echo "📡 [1/3] Skipping Ollama (AI_PROVIDER=${AI_PROVIDER_VAL})"
fi
echo ""

# 2. Start PWA (Database Interface)
echo "💻 [2/3] Starting PWA Dev Server..."
cd ..
npm run dev > /tmp/pwa.log 2>&1 &
PWA_PID=$!
sleep 5

if ! curl -s http://localhost:3000 > /dev/null 2>&1; then
    echo "⚠️  PWA slow to start (check /tmp/pwa.log)"
    echo "   Will continue anyway..."
else
    echo "   ✅ PWA ready at http://localhost:3000 (PID: $PWA_PID)"
fi
echo ""

# 3. Start WhatsApp Bot (Foreground)
echo "📱 [3/3] Starting WhatsApp Bot..."
cd whatsapp-ai-bot
echo ""
npm start

# If bot exits, cleanup everything
cleanup
