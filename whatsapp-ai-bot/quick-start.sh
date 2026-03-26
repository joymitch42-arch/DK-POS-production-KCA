#!/bin/bash
# ==================================================================
# QUICK START GUIDE - WhatsApp Admin Bot
# ==================================================================

echo "🚀 DK POS Admin WhatsApp Bot - Quick Start"
echo "=========================================="
echo ""

# Colors for better visibility
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

cd "$(dirname "$0")"

# ==================================================================
# STEP 1: Database Setup
# ==================================================================

echo "📊 STEP 1: Setup Database"
echo "─────────────────────────"
echo ""
echo "You need to create the personal_transactions table in Supabase."
echo ""
echo "Follow these steps:"
echo "1. Open: https://supabase.com/dashboard/project/tgiffuxidhkldylsztqs/editor"
echo "2. Click 'SQL Editor' (left sidebar)"
echo "3. Click 'New Query'"
echo "4. Copy and paste the contents of: setup-personal-transactions.sql"
echo "5. Click 'Run' (or press Ctrl+Enter)"
echo "6. Check for success message"
echo ""
read -p "Press Enter once you've completed this step..."

# ==================================================================
# STEP 2: Add Phone to User
# ==================================================================

echo ""
echo "📱 STEP 2: Add Your Phone to Admin User"
echo "─────────────────────────────────────"
echo ""
echo "Current admin phone in .env: $(grep ADMIN_PHONE .env | cut -d'=' -f2)"
echo ""
echo "Run this SQL in Supabase SQL Editor:"
echo ""
echo -e "${YELLOW}-- Find your admin user${NC}"
echo "SELECT id, name, email, role, phone FROM users WHERE role = 'admin';"
echo ""
echo -e "${YELLOW}-- Add your phone (replace with YOUR email)${NC}"
echo "UPDATE users"
echo "SET phone = '$(grep ADMIN_PHONE .env | cut -d'=' -f2)'"
echo "WHERE email = 'your-email@example.com' AND role = 'admin';"
echo ""
echo -e "${YELLOW}-- Verify it worked${NC}"
echo "SELECT name, role, phone FROM users WHERE role = 'admin';"
echo ""
read -p "Press Enter once your phone is added..."

# ==================================================================
# STEP 3: Test Connection
# ==================================================================

echo ""
echo "🧪 STEP 3: Test Database Connection"
echo "────────────────────────────────"
echo ""

if [ -f "test-complete.js" ]; then
    echo "Running connection tests..."
    node test-complete.js
    
    if [ $? -eq 0 ]; then
        echo -e "${GREEN}✅ All tests passed!${NC}"
    else
        echo -e "${RED}❌ Some tests failed. Fix errors before continuing.${NC}"
        exit 1
    fi
else
    echo -e "${YELLOW}⚠️  test-complete.js not found, skipping tests${NC}"
fi

# ==================================================================
# STEP 4: Start Ollama
# ==================================================================

echo ""
echo "🧠 STEP 4: Start Ollama"
echo "───────────────────────"
echo ""

# Check if Ollama is running
if curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
    echo -e "${GREEN}✅ Ollama is already running${NC}"
else
    echo -e "${YELLOW}⚠️  Ollama not running${NC}"
    echo ""
    echo "Open a NEW terminal and run:"
    echo -e "${GREEN}ollama serve${NC}"
    echo ""
    echo "Keep that terminal open while the bot runs."
    echo ""
    read -p "Press Enter once Ollama is running..."
    
    # Check again
    if curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
        echo -e "${GREEN}✅ Ollama is now running!${NC}"
    else
        echo -e "${RED}❌ Ollama still not responding${NC}"
        echo "Please make sure Ollama is installed and running"
        exit 1
    fi
fi

# ==================================================================
# STEP 5: Start Bot
# ==================================================================

echo ""
echo "🤖 STEP 5: Start WhatsApp Bot"
echo "─────────────────────────────"
echo ""
echo "The bot will now start and show a QR code."
echo "Scan it with WhatsApp on phone: $(grep ADMIN_PHONE .env | cut -d'=' -f2)"
echo ""
echo -e "${YELLOW}Keep this terminal open after scanning!${NC}"
echo ""
read -p "Press Enter to start the bot..."

# Clear screen for QR code
clear

echo "═══════════════════════════════════════"
echo "🤖 DK POS Admin WhatsApp Bot"
echo "═══════════════════════════════════════"
echo ""
echo "📱 Scan the QR code below with WhatsApp"
echo ""

# Start bot
npm start

# Cleanup
echo ""
echo "👋 Bot stopped"
