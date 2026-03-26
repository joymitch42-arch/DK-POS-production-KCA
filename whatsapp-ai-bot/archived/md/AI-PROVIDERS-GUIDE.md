# AI Providers Guide for WhatsApp Bot

Your WhatsApp bot supports multiple AI providers. Choose the best one for your needs.

---

## 🥇 Groq (RECOMMENDED)

**Best for: Production use, fast responses, free tier**

### Pros
- ⚡ **5-10x faster** than Ollama (responses in ~500ms)
- 🆓 **Free tier**: 30 requests/min (7,200 requests/day)
- 🎯 **Excellent JSON parsing** (structured command understanding)
- 🔒 **No local setup** required
- 📊 **Usage dashboard** to monitor requests

### Cons
- 📶 Requires internet connection
- 📉 Rate limits (but very generous)

### Setup Steps

1. **Get API Key**
   - Visit: https://console.groq.com
   - Sign up (free, no credit card)
   - Go to API Keys → Create New Key
   - Copy the key (starts with `gsk_...`)

2. **Configure Bot**
   ```bash
   cd whatsapp-ai-bot
   nano .env
   ```
   
   Add these lines:
   ```bash
   AI_PROVIDER=groq
   GROQ_API_KEY=gsk_your_actual_key_here
   GROQ_MODEL=llama-3.1-8b-instant
   ```

3. **Restart Bot**
   ```bash
   ./stop
   ./start.sh
   ```

### Available Models
- `llama-3.1-8b-instant` - **Fastest** (recommended)
- `llama-3.1-70b-versatile` - Most capable (slower)
- `mixtral-8x7b-32768` - Long context support
- `gemma-7b-it` - Lightweight alternative

### Free Tier Limits
- 30 requests per minute
- 7,200 requests per day
- No credit card required
- **Perfect for small/medium businesses**

---

## 🥈 Google Gemini

**Best for: Multimodal tasks (image + text), highest free limits**

### Pros
- 🆓 **60 requests/min** (most generous free tier)
- 🖼️ **Best vision capabilities** (can analyze images directly)
- 🤖 **Multimodal** (text + images in one request)

### Cons
- 🔧 More complex setup (Google Cloud)
- 🐌 Slightly slower than Groq

### Setup Steps

1. **Get API Key**
   - Visit: https://makersuite.google.com/app/apikey
   - Create API key
   - Enable Gemini API

2. **Install SDK**
   ```bash
   npm install @google/generative-ai
   ```

3. **Configure Bot**
   ```bash
   AI_PROVIDER=gemini
   GEMINI_API_KEY=your_key_here
   GEMINI_MODEL=gemini-1.5-flash
   ```

---

## 🥉 Ollama (Current Default)

**Best for: Privacy, unlimited usage, offline capability**

### Pros
- 🆓 **100% free** (no limits)
- 🔒 **Complete privacy** (runs locally)
- 📶 **Works offline**
- 🔄 **No rate limits**

### Cons
- 🐌 **Slow** (3-5 seconds per response)
- 💾 **Requires 8GB+ RAM**
- ⚡ **GPU recommended** for decent speed
- 🛠️ **Manual server management**

### Setup Steps (Already Done?)

1. **Install Ollama**
   ```bash
   curl -fsSL https://ollama.com/install.sh | sh
   ```

2. **Pull Model**
   ```bash
   ollama pull llama3.2:3b
   ```

3. **Start Server**
   ```bash
   ollama serve
   ```

4. **Configure Bot** (in `.env`)
   ```bash
   AI_PROVIDER=ollama
   OLLAMA_URL=http://localhost:11434
   OLLAMA_MODEL=llama3.2:3b
   ```

### Available Models
- `llama3.2:3b` - Lightweight (recommended)
- `llama3.1:8b` - Better quality
- `mistral:7b` - Alternative
- `phi3:mini` - Smallest/fastest

---

## Comparison Table

| Feature | Groq | Gemini | Ollama |
|---------|------|--------|--------|
| **Speed** | ⚡⚡⚡⚡⚡ 500ms | ⚡⚡⚡⚡ 1s | ⚡⚡ 3-5s |
| **Free Tier** | 30/min | 60/min | ♾️ Unlimited |
| **Setup** | Easy | Medium | Complex |
| **Privacy** | ⚠️ Cloud | ⚠️ Cloud | ✅ Local |
| **Offline** | ❌ No | ❌ No | ✅ Yes |
| **Vision** | ❌ Text only | ✅ Yes | ✅ Some models |
| **Best For** | Production | Multimodal | Privacy |

---

## My Recommendation

### For Your POS System:

**Use Groq** because:
1. ✅ Your bot needs **fast responses** for good UX
2. ✅ 7,200 requests/day is plenty for a business
3. ✅ Zero maintenance (no server to manage)
4. ✅ Better natural language understanding
5. ✅ Already integrated in your code!

### When to Use Others:

- **Use Gemini** if you need direct image analysis (receipt OCR without Tesseract)
- **Use Ollama** if privacy is critical or internet is unreliable

---

## Your Current Features (All Working!)

✅ **Transaction History** - "show sales from 9am to 12pm"
✅ **Purchase Orders** - "create PO for 50 Tusker bottles"
✅ **Receipt OCR** - Send receipt photo → auto-extracts products
✅ **Inventory Updates** - "add 20 Guinness to stock"
✅ **Sales Reports** - "yesterday's report", "this week sales"
✅ **Branch Management** - "create branch Thika"
✅ **User Creation** - "add manager Davis at Thika branch"
✅ **Expense Tracking** - "spent 500 on electricity"

---

## Testing Your Bot

1. **Text yourself in WhatsApp**
2. **Try these commands:**
   ```
   show sales 9am to 12pm
   create manager John at Thika branch
   add 50 Tusker to inventory
   send receipt photo
   yesterday report
   ```

---

## Troubleshooting

### "AI temporarily unavailable"
- **Groq**: Check API key is correct, check rate limits
- **Ollama**: Ensure `ollama serve` is running
- **Gemini**: Check API key and credits

### Slow Responses
- Switch from Ollama → Groq
- For Ollama: Use smaller model (llama3.2:3b)

### Rate Limit Errors
- Groq: Wait 1 minute or upgrade plan
- Gemini: Rarely hits limits
- Ollama: No limits

---

## Next Steps

1. **Get Groq API key** (2 minutes): https://console.groq.com
2. **Update `.env`** with your key
3. **Restart bot**: `./stop && ./start.sh`
4. **Test**: Text yourself "show sales today"

Your bot will respond **5x faster** and handle more complex queries!
