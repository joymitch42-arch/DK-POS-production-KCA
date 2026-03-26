# 🤖 SMART WINE & SPIRITS COMMANDS

## 📱 Quick Reference - All Available Commands

---

## 1️⃣ INVENTORY MANAGEMENT

### Add Products
```
add 5 Jameson 1750
add product Tusker 250
```

### Check Stock
```
check stock Tusker
low stock
stock alerts
```

### Update Quantity
```
update stock Tusker add 20
update stock Jameson set 15
```

---

## 2️⃣ SALES & TRANSACTIONS

### Record Sales
```
sold 3 Tusker at 250
sale 2 Jameson 1800
```

### Time-Based Queries ⭐ NEW!
```
what sold between 9am to 12pm?
sales from 14:00 to 17:00
transactions 2pm to 5pm
```

### Recent Sales
```
recent sales
today's sales
last 10 transactions
```

### Period Reports ⭐ NEW!
```
yesterday's report
this week's sales
last 7 days report
today's performance
```

---

## 3️⃣ CASHIER TRACKING ⭐ NEW!

### Individual Performance
```
cashier James sales today
how is James performing?
show me cashier James transactions
```

**What You'll See:**
- Total revenue
- Number of transactions
- Average sale amount
- Peak hours
- Top 5 products sold
- Performance rating (⭐⭐⭐)

---

## 4️⃣ SMART RECEIPT PROCESSING ⭐ NEW!

### Upload Receipt
```
[Send receipt photo from supplier]
```

**Bot Response:**
```
📸 Draft PO-12345 created!
Found 8 products:
- Tusker x24 @ KES 250 = KES 6,000
- Jameson x6 @ KES 1,750 = KES 10,500
...

Total: KES 15,400

✅ Reply 'approve PO-12345' to add to inventory
❌ Reply 'cancel PO-12345' to discard
```

### Approve Purchase Order
```
approve PO-12345
yes approve PO-12345
accept purchase order 12345
```

**What Happens:**
1. ✅ Products added to inventory
2. ✅ Expense recorded (KES 15,400)
3. ✅ PO marked as "approved"
4. ✅ Audit trail created

### Cancel Purchase Order
```
cancel PO-12345
no reject PO-12345
discard purchase order 12345
```

---

## 5️⃣ CUSTOMER MANAGEMENT

### Add Customer
```
new customer John 0722123456
add customer Sarah 0733987654
```

### Find Customer
```
find customer John
search customer 0722
```

### Customer History
```
customer history John
transactions by John
```

---

## 6️⃣ BUSINESS INTELLIGENCE

### Dashboard Overview
```
dashboard
business overview
summary
```

**Shows:**
- Total revenue today
- Transactions count today
- Low stock alerts
- Trending products
- Active branches

### Trending Products
```
trending products
best sellers
what's selling?
```

### Daily Report
```
daily report
sales summary today
performance today
```

---

## 7️⃣ BRANCH MANAGEMENT

### List Branches
```
how many branches?
list branches
show branches
```

### Branch Performance
```
branch Main Street sales
performance by branch
```

---

## 8️⃣ INSIGHTS & ANALYTICS (AI Powered)

### Smart Predictions
```
insights
AI analysis
recommendations
```

**AI Evaluates:**
- 📈 Growth trends
- 📊 Product performance
- 💰 Profit margins
- 🎯 Opportunities

---

## 9️⃣ HELP & SETTINGS

### Get Help
```
help
commands
what can you do?
```

### System Status
```
status
health check
is system running?
```

---

## ⏰ TIME FORMATS SUPPORTED

The bot understands multiple time formats:

### 12-Hour Format
- `9am` → 09:00
- `2pm` → 14:00
- `12:30pm` → 12:30

### 24-Hour Format
- `14:00` → 14:00
- `09:30` → 09:30
- `23:45` → 23:45

### Time Ranges
- `9am to 12pm`
- `14:00 to 17:00`
- `2pm to 5pm`
- `from 9am to 2pm`

---

## 📅 PERIOD KEYWORDS

The bot recognizes these periods:

- **`today`** - Current day (00:00 to 23:59)
- **`yesterday`** - Previous day
- **`this week`** - Monday to today
- **`last 7 days`** - Rolling week
- **`this month`** - Month to date

Examples:
```
yesterday's sales
this week's report
last 7 days performance
```

---

## 🔢 PURCHASE ORDER NUMBERS

Format: `PO-{timestamp}`

Example: `PO-1710705600123`

The bot recognizes these patterns:
- `PO-12345`
- `PO 12345`
- `purchase order 12345`
- `#12345`

---

## 💡 PRO TIPS

### 1. Natural Language Works!
You don't need exact keywords. Try:
```
❌ Rigid: "check stock Tusker"
✅ Natural: "Do we have Tusker in stock?"

❌ Rigid: "approve PO-12345"
✅ Natural: "Yes approve that purchase order"
```

### 2. Combine Commands
```
"Show me yesterday's sales from 9am to 5pm"
"Cashier James performance this week"
```

### 3. Voice Works!
Use WhatsApp voice messages:
```
🎤 "Sold three Tusker at two fifty each"
Bot: [Processes sale: 3 x KES 250 = KES 750]
```

### 4. Receipt Photos
- Take clear photos
- Good lighting
- Flat surface
- Include prices and quantities
- OCR works best with printed receipts

---

## 🚀 QUICK START

**First Time:**
```bash
cd ~/DK-POS-production-KCA
./go
# Scan QR code in WhatsApp
# Send: "help"
```

**Daily Use:**
```
Open WhatsApp
Message yourself
That's it! 🎉
```

---

## 🎓 SCHOOL PROJECT SHOWCASE

### Demo Flow (5 minutes):

**1. Business Intelligence (60s)**
```
"How many branches?"
"Dashboard"
"Yesterday's report"
```

**2. Cashier Tracking (60s)**
```
"Cashier James sales today"
[Shows: KES 45,200, 38 transactions, peak at 2pm]
```

**3. Time-Based Analytics (60s)**
```
"What sold between 9am to 12pm?"
[Shows: Breakdown by product and payment method]
```

**4. Smart Receipt Processing (90s)** ⭐ **HIGHLIGHT!**
```
[Send receipt photo]
Bot: "Draft PO-12345 created, 8 products, KES 15,400"

"Approve PO-12345"
Bot: "✅ Inventory updated!"

[Switch to PWA]
[Show products now in stock]
```

**5. AI Insights (30s)**
```
"Insights"
[AI analysis of trends and opportunities]
```

---

## 🔐 SECURITY NOTES

**Architecture:**
```
WhatsApp → Bot (read-only) → PWA API → Database (admin)
```

**Why Secure:**
- ✅ Bot can't write directly to database
- ✅ All operations validated in API
- ✅ Admin verification on every request
- ✅ Row-level security policies active
- ✅ Service key never exposed to client

---

## 🎯 KEY DIFFERENTIATORS FOR JUDGES

1. **No Installation Required** - Works on ANY phone via WhatsApp
2. **Natural Language Interface** - No training needed
3. **AI-Powered OCR** - Automate receipt data entry
4. **Real-Time Intelligence** - Instant cashier tracking
5. **Approval Workflows** - Professional purchase order system
6. **Time-Based Analytics** - Shift performance tracking
7. **Zero Cloud Costs** - Uses local AI (Ollama)
8. **Production Code Quality** - Clean, audited, secure

---

**Last Updated:** March 18, 2026  
**Status:** Production Ready 🚀  
**Lines of Code:** 1,813 (bot) + 950 (API) = 2,763 total
