# DK POS WhatsApp AI Bot

AI-powered WhatsApp assistant for DK POS with **PRIVACY-FIRST** architecture and automated system monitoring.

## 🎯 Features

- **🔒 PRIVACY FIRST**: Only responds to self-messages (you texting yourself) - NEVER touches your conversations with others
- **📊 Proactive Monitoring**: Automatically analyzes your POS system every hour and sends you alerts
- **Multi-Shop Support**: Each shop owner gets their own isolated data
- **Local AI**: Uses Ollama (no API costs, 100% private)
- **Real-time Data**: Connects directly to your Supabase database
- **Swahili/English**: Natural language in both languages
- **Smart Insights**: AI-generated business recommendations

## 🔐 How Privacy Works

**CRITICAL**: This bot ONLY works when you **text yourself** (like WhatsApp "Message Yourself" feature).

✅ **The bot will:**
- Respond when you message YOUR OWN number (self-chat)
- Send you automated POS analysis reports every hour
- Process M-Pesa SMS you forward to yourself

❌ **The bot will NEVER:**
- Read your messages with other people
- Respond in your conversations with customers/friends/family
- Access any chat except your self-messages

### How to Use:
1. In WhatsApp, find "Message Yourself" or search for your own number
2. Send commands there (e.g., "dashboard", "sales", "stock")
3. Bot responds only in that self-chat
4. All your other chats remain completely private!

## 📋 Prerequisites

1. **Ollama** installed and running (`ollama serve`)
2. **Node.js** v18 or higher
3. **Supabase** database (from DK POS)
4. **WhatsApp** account (personal or business)

## 🚀 Quick Start

### 1. Install Dependencies

```bash
cd whatsapp-ai-bot
npm install
```

### 2. Configure Environment

```bash
# Copy example env file
cp .env.example .env

# Edit .env and add your credentials
nano .env
```

Add your Supabase credentials from the main DK POS project.

### 3. Test Ollama

```bash
# Make sure Ollama is running
ollama serve

# In another terminal, test it
npm run test
```

### 4. Start the Bot

```bash
npm start
```

Scan the QR code with WhatsApp on your phone.

## 📱 Usage

### For Shop Owners

Once your phone is registered in DK POS, send messages like:

```
"Show me today's sales"
"Ni wapi stock iko low?"
"Who owes me money?"
"What's my profit today?"
"Help"
```

### Commands

- **sales** / **mauzo** - Today's sales report
- **stock** / **bidhaa** - Low stock alerts
- **debt** / **deni** - Customer debts
- **profit** / **faida** - Profit calculation
- **expense** / **matumizi** - Today's expenses
- **help** - Show all commands

## 🔒 Security

### Multi-Shop Isolation

Each user only sees their own shop's data:
- User phone → Supabase users table → admin_id
- All queries filtered by admin_id
- No cross-shop data leakage

### Phone Number Registration

To use the bot:
1. Login to DK POS dashboard
2. Go to Profile/Settings
3. Add your phone number (254XXXXXXXXX format)
4. Save
5. Send "help" to the bot

## 🛠️ Troubleshooting

### Bot doesn't respond

**Check Ollama is running:**
```bash
curl http://localhost:11434/api/tags
```

**If not running:**
```bash
ollama serve
```

### "Phone not registered" error

1. Login to DK POS
2. Update your profile with phone number
3. Format: 254712345678 (no spaces, no +)

### WhatsApp disconnects

The bot needs to stay online. Consider:
- Running on a VPS/cloud server
- Using `pm2` for auto-restart
- Keeping your computer on 24/7

## 🚀 Production Deployment

### Option 1: Keep computer running
```bash
npm start
```

### Option 2: Use PM2 (recommended)
```bash
npm install -g pm2
pm2 start bot.js --name dk-pos-bot
pm2 save
pm2 startup
```

### Option 3: Deploy to VPS
```bash
# On your server
git clone your-repo
cd whatsapp-ai-bot
npm install
pm2 start bot.js
```

## 📊 Usage Examples

### Example 1: Check Sales
```
User: "What are today's sales?"

Bot: 
📊 LEO'S SALES - Wines & Spirits Shop

💰 Total: KES 45,000
📱 M-Pesa: KES 32,000
💵 Cash: KES 13,000
📋 Credit: KES 0

🛒 Transactions: 23
📈 Average: KES 1,957

🎉 Poa sana! Business iko kwa nguvu leo!
```

### Example 2: Stock Alert
```
User: "stock"

Bot:
⚠️ LOW STOCK ALERT

1. Tusker Beer
   🟡 LOW: 12 left (reorder: 50)
   Category: Beer

2. Johnnie Walker Red
   🔴 OUT OF STOCK: 0 left (reorder: 10)
   Category: Whiskey

💡 Ongeza stock ya Johnnie Walker haraka! Customer wanauliza sana.
```

## 🤝 Multi-User Setup

### Admin (Shop Owner)
- Full access to all commands
- Can see staff information
- Gets profit/expense details

### Manager
- Sales, stock, customer data
- Cannot see staff details

### Cashier
- Limited to own shift data
- Basic queries only

## 📝 Notes

- Bot responses are cached for 1 minute to save AI processing
- All times are in EAT (Nairobi timezone)
- Database queries are optimized for speed
- AI uses local Ollama (no internet needed)

## 🆘 Support

Issues? Check:
1. Ollama is running: `ollama list`
2. Supabase credentials are correct
3. Phone number is registered in DK POS
4. WhatsApp session is active

## 📄 License

MIT License - See main DK POS project
