
Malik Bot (Baileys) - Full Features
----------------------------------
Setup (local):
1. cd malik-api
2. npm install
3. create .env with (optional):
   PORT=3000
   API_KEY=your_api_key_here
4. npm start

Then in another terminal:
1. cd malik-bot
2. npm install
3. create .env with:
   MALIK_API_BASE=http://localhost:3000/api
   MALIK_API_KEY=   (if you set API_KEY in API)
   BOT_NAME=Malik's WhatsApp Bot
   OWNER_NUMBER=whatsappphone_with_country_code (optional)
4. node index.js
