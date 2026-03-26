#!/bin/bash
# Quick Setup Script for DK POS WhatsApp Bot

echo "🚀 DK POS WhatsApp AI Bot - Quick Setup"
echo "========================================"
echo ""

# Check Ollama
echo "1️⃣ Checking Ollama..."
if command -v ollama &> /dev/null; then
    echo "✅ Ollama is installed"
    ollama list
else
    echo "❌ Ollama not found. Install from: https://ollama.ai"
    exit 1
fi

# Check if Ollama is running
echo ""
echo "2️⃣ Testing Ollama connection..."
if curl -s http://localhost:11434/api/tags > /dev/null; then
    echo "✅ Ollama is running"
else
    echo "⚠️  Ollama is not running. Starting..."
    ollama serve > /tmp/ollama.log 2>&1 &
    sleep 3
    echo "✅ Ollama started"
fi

# Check Node.js
echo ""
echo "3️⃣ Checking Node.js..."
if command -v node &> /dev/null; then
    NODE_VERSION=$(node -v)
    echo "✅ Node.js $NODE_VERSION"
else
    echo "❌ Node.js not found. Install v18+ from: https://nodejs.org"
    exit 1
fi

# Install dependencies
echo ""
echo "4️⃣ Installing dependencies..."
cd whatsapp-ai-bot
if [ ! -d "node_modules" ]; then
    npm install
    echo "✅ Dependencies installed"
else
    echo "✅ Dependencies already installed"
fi

# Check .env
echo ""
echo "5️⃣ Checking configuration..."
if [ -f ".env" ]; then
    echo "✅ .env file exists"
    
    # Check if Supabase credentials are set
    if grep -q "your_anon_key_here" .env; then
        echo "⚠️  WARNING: Please update Supabase credentials in .env file"
        echo ""
        echo "📝 To get your Supabase anon key:"
        echo "   1. Go to: https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/settings/api"
        echo "   2. Copy the 'anon public' key"
        echo "   3. Paste it in whatsapp-ai-bot/.env"
    else
        echo "✅ Supabase credentials configured"
    fi
else
    echo "❌ .env file not found"
    echo "   Copy .env.example to .env and add your credentials"
    exit 1
fi

# Test setup
echo ""
echo "6️⃣ Testing setup..."
node test-ollama.js

echo ""
echo "========================================"
echo "✅ SETUP COMPLETE!"
echo ""
echo "📱 To start the WhatsApp bot:"
echo "   cd whatsapp-ai-bot"
echo "   npm start"
echo ""
echo "📖 Read README.md for usage instructions"
echo "========================================"
