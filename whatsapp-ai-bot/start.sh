#!/bin/bash
# Start DK POS WhatsApp AI Bot

echo "🚀 Starting DK POS WhatsApp AI Bot"
echo "=================================="

# Make sure we're in the right directory
cd "$(dirname "$0")"

# Check if Ollama is running
echo "🧠 Checking Ollama..."
if ! curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
    echo "⚠️  Ollama not running. Please start it in another terminal:"
    echo "   ollama serve"
    echo ""
    read -p "Press Enter once Ollama is running, or Ctrl+C to exit..."
fi

# Check if .env exists
if [ ! -f ".env" ]; then
    echo "❌ .env file not found!"
    echo "   Copy .env.example to .env and add your credentials"
    exit 1
fi

# Install dependencies if needed
if [ ! -d "node_modules" ]; then
    echo "📦 Installing dependencies..."
    npm install
fi

# Clear screen for QR code
clear

echo "🤖 Starting WhatsApp Bot..."
echo "📱 Scan QR code with your WhatsApp"
echo ""

# Start the bot
node bot.js
