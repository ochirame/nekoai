# NekoAI - Modular WhatsApp AI Assistant

NekoAI is a feature-rich, modular WhatsApp bot built with Node.js, TypeScript, [Baileys](https://github.com/WhiskeySockets/Baileys), and 9Router (OpenAI-compatible API). It provides AI conversations, a 27-command system, admin controls, group management, reminders, and SQLite persistence.

## Features

- 🤖 **AI Conversations** — powered by 9Router/OpenAI-compatible API with persistent per-user context
- 💬 **Command System** — 27 commands with permissions, aliases, and per-user rate limiting
- 👑 **Admin System** — owner/admin roles, blocklist, maintenance mode
- 👥 **Group Management** — AI replies on mention/prefix, welcome messages, group settings
- ⏰ **Automation** — scheduled reminders, quiet hours, opt-in notifications
- 🗄️ **SQLite Database** — pure-JavaScript SQLite via `sql.js` (no native build tools needed)
- 🔒 **Security** — environment-based secrets, input validation, rate limiting, safe math evaluation
- 📝 **Logging** — structured logging with Pino
- 🧪 **Testable** — 60 unit tests that run without a real WhatsApp connection

## Requirements

- Node.js 18+
- npm 9+
- 9Router running locally (or any OpenAI-compatible API)
- A WhatsApp account for the bot — **separate from the owner's number**

## Installation

```bash
# Clone repository
git clone <your-repo-url>
cd nekoai

# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Edit .env with your configuration
```

## Environment Configuration

| Variable | Description | Default |
|----------|-------------|---------|
| `BASE_URL` | 9Router/OpenAI API base URL | `http://localhost:20128/v1` |
| `API_KEY` | API key for 9Router | *required* |
| `MODEL` | Model name to use | *required* |
| `OWNER_JID` | Owner's WhatsApp JID (e.g. `6281234567890@s.whatsapp.net`) | *required* |
| `LOGIN_METHOD` | `qr` or `pairing` | `qr` |
| `PAIRING_PHONE_NUMBER` | Bot's WhatsApp number for pairing (digits only, with country code) | – |
| `DB_PATH` | SQLite database path | `./data/nekoai.sqlite` |
| `LOG_LEVEL` | Log level (`debug`, `info`, `warn`, `error`) | `info` |
| `BOT_NAME` | Bot display name | `NekoAI` |
| `PREFIX` | Command prefix | `/` |
| `DEFAULT_SYSTEM_PROMPT` | Default AI system prompt | `You are NekoAI...` |
| `MAX_CONTEXT_MESSAGES` | Max messages in AI context | `20` |
| `AI_TIMEOUT_MS` | AI request timeout | `30000` |
| `AI_MAX_RETRIES` | Max retry attempts | `3` |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window | `60000` |
| `RATE_LIMIT_MAX_REQUESTS` | Max requests per window | `30` |
| `GROUP_AI_ENABLED` | Enable AI in groups by default | `false` |
| `GROUP_AI_MENTION_ONLY` | Only reply when mentioned | `true` |
| `GROUP_WELCOME_ENABLED` | Enable welcome messages | `false` |
| `GROUP_WELCOME_MESSAGE` | Welcome message template | `Welcome to the group, @user!` |
| `QUIET_HOURS_START` | Quiet hours start (`HH:MM`) | `22:00` |
| `QUIET_HOURS_END` | Quiet hours end (`HH:MM`) | `08:00` |
| `TIMEZONE` | Timezone for scheduling | `Asia/Jakarta` |

> `OWNER_JID` is **your** number (the admin), not the bot's number. The bot number is whatever phone you link for it.

## 9Router Setup

1. Install and run 9Router locally (or use a hosted instance).
2. Ensure it exposes an OpenAI-compatible endpoint at `http://localhost:20128/v1`.
3. Set `BASE_URL`, `API_KEY`, and `MODEL` in `.env`.
4. Quick check:

```bash
curl http://localhost:20128/v1/chat/completions \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"'"$MODEL"'","messages":[{"role":"user","content":"Say OK"}]}'
```

## WhatsApp Login

NekoAI supports two login methods. Use **exactly one bot instance per auth folder** — running two instances against the same `data/auth` makes WhatsApp replace the connection (`440`) in a loop.

### Method 1: QR Code (default)

```env
LOGIN_METHOD=qr
```

1. Run `npm run dev`.
2. A QR code appears in the terminal.
3. On the **bot's phone**: WhatsApp → **Linked Devices** → **Link a device**.
4. Scan the QR.
5. Wait for `✅ Connected to WhatsApp!`.

### Method 2: Pairing Code (phone number)

```env
LOGIN_METHOD=pairing
PAIRING_PHONE_NUMBER=6281234567890   # digits only, country code, no +, no spaces
```

1. Delete `data/auth` if it contains an older session:
   ```bash
   rm -rf data/auth          # Windows CMD: rmdir /s /q data\auth
   ```
2. Run `npm run dev`.
3. An **8-character** pairing code appears, e.g. `3E8EBDTF` (not `ABCD-EFGH`).
4. On the **bot's phone**: WhatsApp → **Linked Devices** → **Link a device** → **Link with phone number instead**.
5. Enter the code within ~60 seconds.
6. Wait for `✅ Connected to WhatsApp!`.

> The pairing request waits for the socket handshake to finish before asking WhatsApp for a code. Requesting too early makes WhatsApp close the socket (`401` / `428`), so the code never appears.

## Available Commands

### General

| Command | Description | Usage |
|---------|-------------|-------|
| `/menu` | List all commands | `/menu` |
| `/help` | Show help | `/help` |
| `/ping` | Check latency | `/ping` |
| `/ai` | Ask AI | `/ai <question>` |
| `/reset` | Clear conversation | `/reset` |
| `/status` | Bot status | `/status` |
| `/info` | Bot info | `/info` |
| `/owner` | Owner info | `/owner` |
| `/time` | Current time | `/time` |
| `/calc` | Calculate math | `/calc 2+2*3` |
| `/translate` | Translate text | `/translate id Hello` |
| `/summarize` | Summarize text | `/summarize <text>` |
| `/notifications` | Opt in/out of announcements | `/notifications on` |

### Admin (Owner/Admin only)

| Command | Description | Usage |
|---------|-------------|-------|
| `/block` | Block user | `/block @user [reason]` |
| `/unblock` | Unblock user | `/unblock @user` |
| `/addadmin` | Promote a user to admin | `/addadmin @user` (owner) |
| `/removeadmin` | Demote an admin | `/removeadmin @user` (owner) |
| `/admins` | List bot admins | `/admins` |
| `/broadcast` | Broadcast to opted-in users | `/broadcast <msg>` (owner) |
| `/enable` | Re-enable the bot | `/enable` (owner) |
| `/disable` | Disable bot for non-owners | `/disable` (owner) |
| `/maintenance` | Toggle maintenance | `/maintenance on/off` (owner) |

### Group (Admin only)

| Command | Description | Usage |
|---------|-------------|-------|
| `/groupai` | Toggle group AI | `/groupai on/off` |
| `/welcome` | Toggle welcome | `/welcome on/off [msg]` |

### Reminders

| Command | Description | Usage |
|---------|-------------|-------|
| `/remind` | Set reminder | `/remind "0 9 * * *" "Take break"` |
| `/reminders` | List reminders | `/reminders` |
| `/cancelreminder` | Cancel reminder | `/cancelreminder <id>` |

## Admin Setup

1. Set `OWNER_JID` in `.env` to the owner's WhatsApp JID.
2. Restart the bot. The owner is added as admin automatically.
3. Add or remove extra admins with `/addadmin @user` and `/removeadmin @user`.
4. Owners and admins can use moderation commands such as `/block` and `/groupai`.

> Owner detection works with both phone-number JIDs (`628...@s.whatsapp.net`) and WhatsApp LIDs (`...@lid`). A known owner LID can be registered as a fallback in `src/middleware/access.ts`.

## Project Structure

```
src/
├── index.ts              # Entry point
├── config/               # Configuration
├── connection/           # WhatsApp connection (Baileys) & message handling
├── commands/             # Command registry & implementations
├── handlers/             # Message handler exports
├── ai/                   # AI integration (9Router/OpenAI)
├── database/             # SQLite operations (sql.js)
├── middleware/           # Access control (owner/admin/blocklist/maintenance)
├── services/             # WhatsApp sender, status helpers
├── utils/                # Logger, validation, safe math, cron, time/quiet hours
├── scheduler/            # Cron jobs (reminders, quiet hours)
├── types/                # TypeScript types
└── __tests__/            # Unit tests
data/                     # Database & auth files (git-ignored)
logs/                     # Log files (git-ignored)
```

## Development

```bash
npm run dev       # Run in development mode (ts-node)
npm run build     # Compile TypeScript to dist/
npm run start     # Run compiled build
npm run test      # Run Jest test suite
npm run typecheck # Type-check without emitting
```

## Testing

Tests run with Jest and ts-jest using an in-memory `sql.js` database and mocked AI/config dependencies, so no real WhatsApp connection or API key is required.

```bash
npm test
```

The suite covers command parsing (including quoted arguments), permissions, rate limiting, AI errors/retries, conversation memory, database operations, safe math evaluation, and quiet hours.

## Security Notes

- All secrets live in `.env` (git-ignored — never commit it).
- Input validation on all commands.
- Per-user rate limiting.
- Safe math evaluation: expressions are validated against a strict AST whitelist before evaluation (no assignments, imports, or arbitrary code).
- No arbitrary code or shell execution.
- Blocklist and admin verification by JID (including LID resolution for the owner).
- Maintenance mode restricts access.
- Quiet hours defer reminder delivery.
- Message content is not written to logs.

## Known Limitations

- Baileys v6 API (v7 is ESM-only and not currently used).
- Group welcome mentions depend on WhatsApp client support.
- Media is not transcribed or downloaded; images/documents/audio get a graceful text fallback.
- Single-process only (no clustering); **never run two instances with the same `data/auth`**.
- QR code is rendered in the terminal only (no web UI).
- `sql.js` keeps the database in memory and writes the full file after each change; fine for small bots, not for high write volume.

## Troubleshooting

**QR code not scanning**
- Enlarge the terminal / use a monospace font.
- Delete `data/auth` and restart.

**Pairing code never appears / `401` or `428` on connect**
- Make sure `PAIRING_PHONE_NUMBER` is digits only with country code (e.g. `6281234567890`), no `+`, no leading `0`, no spaces.
- Make sure the number is **active on WhatsApp** (you can open WhatsApp on that phone) and is not at the 4-linked-device limit.
- Delete `data/auth` before retrying a failed pairing attempt.
- Enter the 8-character code within ~60 seconds.

**Connection drops with `440` "replaced"**
- Another process or device is using the same WhatsApp session. Ensure **only one** `npm run dev` is running.
- Check for leftover bot processes:
  ```powershell
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'ts-node|nekoai' } | Select-Object ProcessId, ParentProcessId, CreationDate, CommandLine
  ```
- Kill the whole process tree if a child process lingers:
  ```powershell
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'ts-node|nekoai' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F }
  ```
- Remove stale linked devices from the bot phone: WhatsApp → Linked Devices.

**Stopping the bot**
- Press `Ctrl+C` in the terminal that runs it. Closing the window may leave the child `node` process alive on Windows.
- Verify it stopped: `tasklist /fi "imagename eq node.exe"` — the bot's `node ... run dev` and `ts-node ... src/index.ts` processes should be gone.

**AI not responding**
- Verify 9Router is running at `BASE_URL`.
- Check `API_KEY` and `MODEL`.
- Look for `404 No active credentials for provider` (9Router credential issue) or `Empty response from AI` in the logs.

**Database errors**
- Delete `data/nekoai.sqlite` and restart; it is recreated automatically.
- `sql.js` is pure JavaScript, so no C++ build tools are required.

## License

MIT License.

## Contributing

1. Fork the repository.
2. Create a feature branch.
3. Commit your changes.
4. Push and open a pull request.

---

Built with ❤️ using Node.js, TypeScript, Baileys, and 9Router.
