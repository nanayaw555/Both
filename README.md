# ICEMAN BOT

A Telegram-first AI assistant with 50 commands and a protected live monitoring dashboard. The website is a dashboard only; conversations happen in Telegram.

## Features
- Telegram bot with 50 registered commands.
- Natural AI chat when users send ordinary messages.
- OpenAI **or** Gemini selected with `AI_PROVIDER`.
- Per-user conversation context while the server process is running.
- Dashboard showing bot connection state, total tracked users, recently active users, inactive users, message count, command count, provider, and uptime.
- Dashboard protected by HTTP Basic Authentication.
- `/health` endpoint for hosting health checks.

## Environment variables

Copy `.env.example` to `.env` for local development, then fill in:

- `TELEGRAM_BOT_TOKEN` — token from BotFather.
- `TELEGRAM_CHAT_ID` — your administrator chat ID, used for feedback delivery.
- `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD` — dashboard login.
- `AI_PROVIDER` — `openai` or `gemini`.
- `OPENAI_API_KEY` and optionally `OPENAI_MODEL`.
- `GEMINI_API_KEY` and optionally `GEMINI_MODEL`.

Only the selected provider's API key is required. Never put secrets in `public/index.html` or commit `.env` to GitHub.

## Deploy on Render
1. Create a new **Web Service** from your GitHub repository.
2. Runtime: Node.
3. Build command: `npm install`.
4. Start command: `npm start`.
5. Add the environment variables above in Render. Do not upload your `.env` file.
6. Set `NODE_ENV=production` and choose a strong unique dashboard password.
7. Deploy. Open the service URL to see the dashboard; your browser will request the dashboard username and password.
8. Use `/health` as the health-check path if desired.

The bot uses Telegram long polling. Run only one live instance with the same bot token; multiple instances can conflict.

## Dashboard meaning
Telegram bots cannot see a person's true Telegram online/offline presence. ICEMAN BOT labels a user **active** if they sent the bot a message within `ACTIVE_WINDOW_MINUTES` (5 minutes by default); otherwise they are **inactive**. The dashboard does not expose private user identities.

## Persistence notes
User/message counters are written to `data/stats.json` on the server filesystem. Render filesystems are ephemeral unless you attach a persistent disk. Attach a disk and mount it at the service data directory, or the counters may reset after a redeploy/restart. Conversation memory is currently in process memory and resets when the server restarts.

## 50 commands
`/start`, `/help`, `/menu`, `/chat`, `/stop`, `/clear`, `/reset`, `/about`, `/status`, `/feedback`, `/write`, `/rewrite`, `/grammar`, `/summarize`, `/essay`, `/story`, `/poem`, `/email`, `/letter`, `/caption`, `/explain`, `/math`, `/quiz`, `/study`, `/translate`, `/define`, `/facts`, `/history`, `/science`, `/language`, `/ideas`, `/plan`, `/business`, `/marketing`, `/resume`, `/interview`, `/code`, `/debug`, `/website`, `/calculator`, `/joke`, `/quote`, `/motivate`, `/recommend`, `/conversation`, `/dream`, `/recipe`, `/travel`, `/weather`, `/news`.

Some commands such as `/weather` and `/news` provide general help, not live data feeds.
