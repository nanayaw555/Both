require("dotenv").config();

const fs = require("fs");
const path = require("path");
const express = require("express");
const basicAuth = require("express-basic-auth");
const TelegramBot = require("node-telegram-bot-api");
const OpenAI = require("openai");
const { GoogleGenAI } = require("@google/genai");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ADMIN_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || "");
const AI_PROVIDER = String(process.env.AI_PROVIDER || "openai").toLowerCase();
const ACTIVE_WINDOW_MS = Math.max(1, Number(process.env.ACTIVE_WINDOW_MINUTES || 5)) * 60 * 1000;
const MAX_HISTORY = Math.max(4, Number(process.env.MAX_HISTORY_MESSAGES || 16));
const DATA_DIR = path.join(__dirname, "data");
const STATS_FILE = path.join(DATA_DIR, "stats.json");

if (!BOT_TOKEN) throw new Error("Missing TELEGRAM_BOT_TOKEN.");
if (!["openai", "gemini"].includes(AI_PROVIDER)) throw new Error("AI_PROVIDER must be openai or gemini.");
if (AI_PROVIDER === "openai" && !process.env.OPENAI_API_KEY) throw new Error("Missing OPENAI_API_KEY.");
if (AI_PROVIDER === "gemini" && !process.env.GEMINI_API_KEY) throw new Error("Missing GEMINI_API_KEY.");

fs.mkdirSync(DATA_DIR, { recursive: true });

const openai = AI_PROVIDER === "openai"
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;
const gemini = AI_PROVIDER === "gemini"
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

const SYSTEM_PROMPT = [
  "You are ICEMAN BOT, a friendly, capable, careful AI assistant.",
  "Answer clearly and naturally. Help with writing, learning, programming, planning, and general questions.",
  "Be honest about uncertainty and never claim to have performed real-world actions you did not perform.",
  "For current weather or breaking news, explain that you may need a live data source rather than inventing current facts."
].join(" ");

const COMMANDS = [
  ["start", "Start ICEMAN BOT"],
  ["help", "Show all 50 commands"],
  ["menu", "Show the command menu"],
  ["chat", "Start normal AI chatting"],
  ["stop", "Stop the current request"],
  ["clear", "Clear conversation history"],
  ["reset", "Reset your chat"],
  ["about", "About ICEMAN BOT"],
  ["status", "Show bot status"],
  ["feedback", "Send feedback to the administrator"],
  ["write", "Write content"],
  ["rewrite", "Rewrite text"],
  ["grammar", "Correct grammar"],
  ["summarize", "Summarize text"],
  ["essay", "Write an essay"],
  ["story", "Create a story"],
  ["poem", "Write a poem"],
  ["email", "Write an email"],
  ["letter", "Write a letter"],
  ["caption", "Create a social caption"],
  ["explain", "Explain a topic"],
  ["math", "Help solve a maths problem"],
  ["quiz", "Create a quiz"],
  ["study", "Help with studying"],
  ["translate", "Translate text"],
  ["define", "Define a word"],
  ["facts", "Share interesting facts"],
  ["history", "Explain a historical topic"],
  ["science", "Answer a science question"],
  ["language", "Practise a language"],
  ["ideas", "Generate ideas"],
  ["plan", "Create a plan"],
  ["business", "Business assistance"],
  ["marketing", "Marketing assistance"],
  ["resume", "Create or improve a CV"],
  ["interview", "Prepare for an interview"],
  ["code", "Write code"],
  ["debug", "Debug code"],
  ["website", "Help build a website"],
  ["calculator", "Calculate or explain a calculation"],
  ["joke", "Tell a joke"],
  ["quote", "Share a quote"],
  ["motivate", "Give motivation"],
  ["recommend", "Give recommendations"],
  ["conversation", "Start a conversation"],
  ["dream", "Explore a dream creatively"],
  ["recipe", "Suggest a recipe"],
  ["travel", "Help plan travel"],
  ["weather", "Discuss weather (may not be live)"],
  ["news", "Discuss news (may not be live)"]
];

const commandPrompts = {
  write: "Write the requested content.",
  rewrite: "Rewrite the supplied text, preserving its intended meaning.",
  grammar: "Correct grammar, spelling, and punctuation. Briefly explain important corrections.",
  summarize: "Summarize the supplied material accurately.",
  essay: "Write a well-structured essay on the requested topic.",
  story: "Create an engaging original story.",
  poem: "Write an original poem.",
  email: "Draft a clear, appropriate email. Use placeholders for unknown facts.",
  letter: "Draft the requested letter. Use placeholders for unknown facts.",
  caption: "Create engaging social-media captions.",
  explain: "Explain the topic in a clear, accessible way.",
  math: "Solve the math problem and show the steps.",
  quiz: "Create a useful quiz with answers at the end.",
  study: "Act as a patient study tutor and help the user learn.",
  translate: "Translate the text and preserve its tone.",
  define: "Define the word and give examples.",
  facts: "Share accurate, interesting facts and avoid making up claims.",
  history: "Explain the historical topic with appropriate context.",
  science: "Explain the science accurately and clearly.",
  language: "Help the user practise the requested language.",
  ideas: "Brainstorm practical, varied ideas.",
  plan: "Create a practical step-by-step plan.",
  business: "Provide general business planning and analysis.",
  marketing: "Create practical marketing suggestions and copy.",
  resume: "Help write or improve a professional CV or resume.",
  interview: "Help prepare for an interview with sample questions and answers.",
  code: "Write clear, secure, maintainable code and explain how to use it.",
  debug: "Help diagnose the supplied code or error. Ask for missing details if needed.",
  website: "Help plan or build a website, including implementation guidance.",
  calculator: "Calculate carefully and show the result.",
  joke: "Tell a clean, original joke.",
  quote: "Share a suitable quote. Do not falsely attribute it.",
  motivate: "Give supportive, practical motivation without empty promises.",
  recommend: "Give balanced recommendations and explain the trade-offs.",
  conversation: "Start a friendly, natural conversation.",
  dream: "Offer a creative, non-clinical interpretation; do not claim it predicts the future.",
  recipe: "Suggest a practical recipe with ingredients and steps.",
  travel: "Help plan travel and flag details that need current verification.",
  weather: "Explain weather concepts or help interpret weather information supplied by the user. Do not invent live conditions.",
  news: "Explain news topics using information supplied by the user. Do not invent breaking news."
};

const memory = new Map();
const stats = loadStats();
let bot;
let botOnline = false;
let lastTelegramError = null;
let lastBotUpdateAt = null;
let botStartedAt = Date.now();

function loadStats() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATS_FILE, "utf8"));
    return {
      users: parsed.users && typeof parsed.users === "object" ? parsed.users : {},
      messagesReceived: Number(parsed.messagesReceived || 0),
      commandsUsed: Number(parsed.commandsUsed || 0),
      startedAt: parsed.startedAt || new Date().toISOString()
    };
  } catch {
    return { users: {}, messagesReceived: 0, commandsUsed: 0, startedAt: new Date().toISOString() };
  }
}

let saveTimer;
function saveStats() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2));
    } catch (err) {
      console.error("Could not save stats:", err.message);
    }
  }, 250);
}

function trackMessage(msg) {
  const user = msg.from;
  if (!user || user.is_bot) return;
  const id = String(user.id);
  const now = Date.now();
  const previous = stats.users[id] || {};
  stats.users[id] = {
    firstSeenAt: previous.firstSeenAt || new Date(now).toISOString(),
    lastSeenAt: new Date(now).toISOString(),
    username: user.username || previous.username || null,
    firstName: user.first_name || previous.firstName || "Telegram user"
  };
  stats.messagesReceived += 1;
  lastBotUpdateAt = now;
  saveStats();
}

function getHistory(userId) {
  if (!memory.has(userId)) memory.set(userId, []);
  return memory.get(userId);
}

async function askAI(userId, userText, instruction = "") {
  const history = getHistory(userId);
  const prompt = instruction ? `${instruction}\n\nUser request:\n${userText}` : userText;
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...history,
    { role: "user", content: prompt }
  ];

  let answer;
  if (AI_PROVIDER === "openai") {
    const result = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      messages,
      temperature: 0.7
    });
    answer = result.choices?.[0]?.message?.content?.trim();
  } else {
    const contents = messages
      .filter(m => m.role !== "system")
      .map(m => `${m.role === "assistant" ? "ICEMAN BOT" : "User"}: ${m.content}`)
      .join("\n\n");
    const result = await gemini.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      contents: `${SYSTEM_PROMPT}\n\n${contents}`
    });
    answer = result.text?.trim();
  }

  if (!answer) answer = "I couldn't produce a response just now. Please try again.";
  history.push({ role: "user", content: prompt });
  history.push({ role: "assistant", content: answer });
  while (history.length > MAX_HISTORY) history.splice(0, 2);
  return answer;
}

async function sendLong(chatId, text) {
  const max = 3900;
  for (let i = 0; i < text.length; i += max) {
    await bot.sendMessage(chatId, text.slice(i, i + max), { disable_web_page_preview: true });
  }
}

function commandHelp() {
  return "❄️ ICEMAN BOT — 50 COMMANDS\n\n" +
    COMMANDS.map(([name, description], i) => `${i + 1}. /${name} — ${description}`).join("\n") +
    "\n\nYou can also send any message normally to chat with the AI.";
}

async function handleMessage(msg) {
  if (!msg.text || !msg.chat) return;
  trackMessage(msg);
  const chatId = msg.chat.id;
  const userId = String(msg.from?.id || chatId);
  const raw = msg.text.trim();
  const commandMatch = raw.match(/^\/([a-z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i);

  if (commandMatch) {
    const command = commandMatch[1].toLowerCase();
    const args = (commandMatch[2] || "").trim();
    stats.commandsUsed += 1;
    saveStats();

    if (command === "start") {
      return bot.sendMessage(chatId, "❄️ Welcome to ICEMAN BOT!\n\nI'm your AI assistant. Use /help to see my 50 commands, or simply send me a message to chat normally.");
    }
    if (command === "help" || command === "menu") return sendLong(chatId, commandHelp());
    if (command === "about") return bot.sendMessage(chatId, "❄️ ICEMAN BOT is an AI assistant powered by " + AI_PROVIDER.toUpperCase() + ". Chat naturally or use any of the 50 commands.");
    if (command === "status") {
      return bot.sendMessage(chatId, `ICEMAN BOT: ${botOnline ? "ONLINE" : "OFFLINE"}\nAI provider: ${AI_PROVIDER.toUpperCase()}\nTracked users: ${Object.keys(stats.users).length}`);
    }
    if (command === "clear" || command === "reset") {
      memory.delete(userId);
      return bot.sendMessage(chatId, "Your conversation history in this running session has been cleared.");
    }
    if (command === "stop") return bot.sendMessage(chatId, "There is no background task running. You can send another message whenever you're ready.");
    if (command === "chat" || command === "conversation") {
      if (!args) return bot.sendMessage(chatId, "I'm ready. What would you like to talk about?");
      // Continue below as a normal AI request.
    } else if (command === "feedback") {
      if (!args) return bot.sendMessage(chatId, "Please send your feedback after the command, for example: /feedback I like the bot.");
      if (ADMIN_CHAT_ID) {
        await bot.sendMessage(ADMIN_CHAT_ID, `ICEMAN BOT feedback\nFrom: ${msg.from?.first_name || "User"} (@${msg.from?.username || "no username"})\nUser ID: ${userId}\n\n${args}`);
      }
      return bot.sendMessage(chatId, "Thank you. Your feedback has been sent.");
    } else if (!commandPrompts[command]) {
      return bot.sendMessage(chatId, "I don't recognise that command. Use /help to see the available commands.");
    }

    const aiText = args || (command === "chat" ? "" : "");
    if (!aiText) return bot.sendMessage(chatId, `Send a topic or question after /${command}.`);
    try {
      await bot.sendChatAction(chatId, "typing");
      const answer = await askAI(userId, aiText, commandPrompts[command] || "");
      return sendLong(chatId, answer);
    } catch (err) {
      console.error("AI request failed:", err.message);
      return bot.sendMessage(chatId, "Sorry, the AI service is temporarily unavailable. Please try again shortly.");
    }
  }

  try {
    await bot.sendChatAction(chatId, "typing");
    const answer = await askAI(userId, raw);
    await sendLong(chatId, answer);
  } catch (err) {
    console.error("AI request failed:", err.message);
    await bot.sendMessage(chatId, "Sorry, the AI service is temporarily unavailable. Please try again shortly.");
  }
}

function dashboardAuth(req, res, next) {
  const username = process.env.DASHBOARD_USERNAME;
  const password = process.env.DASHBOARD_PASSWORD;
  if (!username || !password || password === "replace_with_a_long_random_password") {
    return res.status(503).send("Dashboard is locked. Set DASHBOARD_USERNAME and a strong DASHBOARD_PASSWORD in environment variables.");
  }
  return basicAuth({
    users: { [username]: password },
    challenge: true,
    realm: "ICEMAN BOT Dashboard"
  })(req, res, next);
}

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (req, res) => res.json({ ok: true, service: "iceman-bot" }));
app.get("/api/dashboard", dashboardAuth, (req, res) => {
  const users = Object.values(stats.users);
  const now = Date.now();
  const active = users.filter(u => now - new Date(u.lastSeenAt).getTime() <= ACTIVE_WINDOW_MS).length;
  res.json({
    botOnline,
    provider: AI_PROVIDER,
    totalUsers: users.length,
    activeUsers: active,
    inactiveUsers: Math.max(0, users.length - active),
    messagesReceived: stats.messagesReceived,
    commandsUsed: stats.commandsUsed,
    lastUpdateAt: lastBotUpdateAt ? new Date(lastBotUpdateAt).toISOString() : null,
    uptimeSeconds: Math.floor((Date.now() - botStartedAt) / 1000),
    lastError: lastTelegramError,
    activeWindowMinutes: ACTIVE_WINDOW_MS / 60000
  });
});

app.listen(PORT, () => console.log(`ICEMAN BOT dashboard listening on port ${PORT}`));

bot = new TelegramBot(BOT_TOKEN, { polling: true });
bot.getMe().then(() => {
  botOnline = true;
  lastTelegramError = null;
  console.log("Telegram bot authenticated successfully.");
}).catch(err => {
  botOnline = false;
  lastTelegramError = err.message;
  console.error("Telegram authentication failed:", err.message);
});
bot.on("polling_error", err => {
  botOnline = false;
  lastTelegramError = err.message;
  console.error("Telegram polling error:", err.message);
});
bot.on("message", async msg => {
  botOnline = true;
  lastTelegramError = null;
  try {
    await handleMessage(msg);
  } catch (err) {
    console.error("Message handler error:", err.message);
  }
});
bot.on("polling", () => {
  botOnline = true;
});
bot.on("webhook_error", err => {
  lastTelegramError = err.message;
  console.error("Telegram webhook error:", err.message);
});

const commandDescriptions = COMMANDS.map(([command, description]) => ({ command, description }));
bot.setMyCommands(commandDescriptions).catch(err => console.error("Could not register commands:", err.message));

process.on("SIGTERM", () => {
  console.log("Stopping ICEMAN BOT...");
  bot.stopPolling().finally(() => process.exit(0));
});
