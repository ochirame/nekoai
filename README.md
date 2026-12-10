# NekoAI

**A modular, self-hosted WhatsApp AI assistant built with Node.js, TypeScript, [Baileys](https://github.com/WhiskeySockets/Baileys) and any OpenAI-compatible API (9Router, OpenAI, OpenRouter, Groq, ...).**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Baileys](https://img.shields.io/badge/WhatsApp-Baileys%206.7-25D366?logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)
[![GitHub stars](https://img.shields.io/github/stars/ochirame/nekoai?style=social)](https://github.com/ochirame/nekoai)

NekoAI links to a WhatsApp account (its own number, separate from yours) and answers messages with an AI model, while also exposing 28 commands for admins, groups, reminders, utilities and stickers. It runs as a single Node.js process, stores everything in a local SQLite file, and needs no database server, no Docker and no native build tools.

> **Disclaimer:** This is an unofficial project. It is not affiliated with WhatsApp or Meta. Automating a WhatsApp account may violate WhatsApp's Terms of Service. Use it on a number you control and at your own risk.

---

## Table of contents

- [What it does](#what-it-does)
- [Features](#features)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Installation](#installation)
- [Configuration](#configuration)
- [AI provider](#ai-provider)
- [WhatsApp login](#whatsapp-login)
- [Commands](#commands)
- [Owner and admins](#owner-and-admins)
- [Reminders and quiet hours](#reminders-and-quiet-hours)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Data and files](#data-and-files)
- [Scripts](#scripts)
- [Testing](#testing)
- [Running 24/7](#running-247)
- [Security](#security)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)
- [Contributors](#contributors)
- [Contributing](#contributing)
- [License](#license)

---

## What it does

| Situation | Behaviour |
|---|---|
| **Private chat** | Every text message that is not a command is sent to the AI and answered automatically. No prefix needed. |
| **Group chat** | AI is **off by default**. Enable it per group with `/groupai on`. By default the bot only replies when mentioned or when the message starts with `/ai`. |
| **Commands** | Messages starting with the prefix (default `/`) are parsed as commands. Unknown commands get a hint in private chat and are ignored in groups. |
| **Media** | Images, videos, documents, audio and stickers are not downloaded. Captions are treated as text; media without a caption gets a short fallback reply. |
| **Calls** | Incoming WhatsApp calls to the bot number are rejected automatically. |
| **Memory** | Each user has a persistent conversation stored in SQLite (last `MAX_CONTEXT_MESSAGES` messages are sent as context). `/reset` clears it. |

---

## Features

- 🤖 **AI conversations** — any OpenAI-compatible endpoint, per-user context memory, automatic retries with backoff
- 💬 **28 commands** — permissions, aliases, quoted-argument parsing, per-user rate limiting
- 👑 **Owner / admin system** — owner is auto-promoted, extra admins, blocklist, maintenance mode
- 👥 **Group management** — per-group AI toggle, mention-only mode, welcome messages
- ⏰ **Reminders** — cron-based personal reminders, timezone aware, deferred during quiet hours
- 📢 **Broadcast** — message every user who opted in with `/notifications on`
- 🗄️ **SQLite storage** — pure-JavaScript `sql.js`, no native build tools, no external database
- 🔐 **Security** — secrets only in `.env`, input validation, strict safe-math parser, no shell execution
- 📝 **Logging** — structured Pino logs to stdout and `logs/app.log`
- 🧪 **Tests** — 60 Jest unit tests, no WhatsApp connection or API key required
- 🔁 **Resilient connection** — auto-reconnect with exponential backoff, progressive backoff on `440`, automatic auth cleanup on logout, latest WhatsApp Web version fetched at startup

---

## Requirements

| Requirement | Notes |
|---|---|
| **Node.js 18+** | Node 20 LTS recommended. Check with `node -v`. |
| **npm 9+** | Ships with Node. |
| **A WhatsApp account for the bot** | Must be a **different number** than the owner's. Can be a spare phone, a second SIM, or a WhatsApp Business number. |
| **An OpenAI-compatible API** | 9Router locally, or OpenAI / OpenRouter / Groq / any compatible endpoint. |
| **An always-on machine** | Optional for testing. A PC, Raspberry Pi, VPS or old laptop works. |

> The **owner number** (`OWNER_JID`) is *you*, the human admin. The **bot number** is the WhatsApp account the bot logs into. They must be different accounts.

---

## Quick start

```bash
# 1. Clone
git clone https://github.com/ochirame/nekoai.git
cd nekoai

# 2. Install dependencies
npm install

# 3. Create your environment file
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env

# 4. Edit .env — at minimum: API_KEY, MODEL, OWNER_JID
#    For pairing login also set: LOGIN_METHOD=pairing, PAIRING_PHONE_NUMBER

# 5. Run
npm run dev
```

Then link the bot's WhatsApp account:

- **QR mode (default):** scan the QR in the terminal with the bot's phone.
- **Pairing mode:** the terminal prints an 8-character code; enter it on the bot's phone under *Linked Devices → Link with phone number instead*.

When you see `✅ Connected to WhatsApp!`, send `/menu` from the owner number.

---

## Installation

```bash
git clone https://github.com/ochirame/nekoai.git
cd nekoai
npm install
cp .env.example .env
```

Open `.env` and fill in the values from [Configuration](#configuration). Never commit `.env` — it is already in `.gitignore`.

For production, compile first:

```bash
npm run build
npm start
```

---

## Configuration

All configuration lives in `.env`. The full template is in [`.env.example`](.env.example).

### AI provider

| Variable | Description | Default |
|---|---|---|
| `BASE_URL` | OpenAI-compatible base URL | `http://localhost:20128/v1` |
| `API_KEY` | API key for that provider | *required* |
| `MODEL` | Model name exactly as the provider expects it | `gpt-3.5-turbo` |
| `DEFAULT_SYSTEM_PROMPT` | System prompt for conversations | `You are NekoAI, a helpful WhatsApp assistant.` |
| `MAX_CONTEXT_MESSAGES` | How many recent messages to send as context | `20` |
| `AI_TIMEOUT_MS` | Request timeout in milliseconds | `30000` |
| `AI_MAX_RETRIES` | Retry attempts on failure | `3` |

### WhatsApp and identity

| Variable | Description | Default |
|---|---|---|
| `OWNER_JID` | Owner's WhatsApp JID, e.g. `6281234567890@s.whatsapp.net` | *required* |
| `OWNER_LID` | Optional owner LID fallback, e.g. `123456789012345@lid` (rarely needed) | – |
| `LOGIN_METHOD` | `qr` or `pairing` | `qr` |
| `PAIRING_PHONE_NUMBER` | Bot's number for pairing login: digits only, country code, no `+`, no leading `0`, no spaces | – |

### Bot

| Variable | Description | Default |
|---|---|---|
| `BOT_NAME` | Name used in messages and `/info` | `NekoAI` |
| `PREFIX` | Command prefix | `/` |
| `LOG_LEVEL` | `debug`, `info`, `warn` or `error` | `info` |
| `DB_PATH` | SQLite file path | `./data/nekoai.sqlite` |

### Rate limiting

| Variable | Description | Default |
|---|---|---|
| `RATE_LIMIT_WINDOW_MS` | Sliding window in milliseconds | `60000` |
| `RATE_LIMIT_MAX_REQUESTS` | Max messages per user per window | `30` |

### Groups

| Variable | Description | Default |
|---|---|---|
| `GROUP_AI_ENABLED` | Default AI state for **new** groups | `false` |
| `GROUP_AI_MENTION_ONLY` | Only reply when mentioned or `/ai` is used (anything except `false` enables it) | `true` |
| `GROUP_WELCOME_ENABLED` | Default welcome state for new groups | `false` |
| `GROUP_WELCOME_MESSAGE` | Welcome template; `@user` or `{user}` is replaced with a mention | `Welcome to the group, @user!` |

> These group values are **defaults for groups that have no saved settings yet**. `/groupai` and `/welcome` store per-group overrides in the database.

### Scheduler

| Variable | Description | Default |
|---|---|---|
| `QUIET_HOURS_START` | Quiet hours start, `HH:MM` | `22:00` |
| `QUIET_HOURS_END` | Quiet hours end, `HH:MM` | `08:00` |
| `TIMEZONE` | IANA timezone used by reminders, `/time` and quiet hours | `Asia/Jakarta` |

Quiet hours may cross midnight (`22:00` → `08:00`). Due reminders are held until the window ends; they are not dropped.

### Finding your JID

`OWNER_JID` is your number in international format, digits only, followed by `@s.whatsapp.net`:

```
6281234567890  →  6281234567890@s.whatsapp.net
```

---

## AI provider

NekoAI talks to any endpoint that implements the OpenAI Chat Completions API. The default target is [9Router](https://github.com/decolua/9router) on `http://localhost:20128/v1`.

### 9Router (default)

1. Install and start 9Router locally.
2. Point `BASE_URL` at `http://localhost:20128/v1`.
3. Set `API_KEY` to your 9Router key and `MODEL` to a model it exposes.
4. Verify:

```bash
curl "$BASE_URL/chat/completions" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"model\":\"$MODEL\",\"messages\":[{\"role\":\"user\",\"content\":\"Say OK\"}]}"
```

PowerShell:

```powershell
Invoke-RestMethod -Uri "$env:BASE_URL/chat/completions" `
  -Method Post `
  -Headers @{ Authorization = "Bearer $env:API_KEY"; "Content-Type" = "application/json" } `
  -Body (@{ model = $env:MODEL; messages = @(@{ role = "user"; content = "Say OK" }) } | ConvertTo-Json -Depth 5)
```

### Other providers

Set `BASE_URL` accordingly, e.g.:

| Provider | `BASE_URL` |
|---|---|
| OpenAI | `https://api.openai.com/v1` |
| OpenRouter | `https://openrouter.ai/api/v1` |
| Groq | `https://api.groq.com/openai/v1` |
| Ollama (OpenAI compat.) | `http://localhost:11434/v1` |

Use the provider's model identifier in `MODEL`.

---

## WhatsApp login

NekoAI supports two login methods. Choose one in `.env`.

> ⚠️ **One instance per session.** The session lives in `data/auth`. Running two bot processes against the same folder makes WhatsApp replace the connection (`440`) in a loop. To run multiple bots, use separate project folders (or separate working directories) with separate `data/auth` folders.

### Method 1 — QR code (default)

```env
LOGIN_METHOD=qr
```

1. Run `npm run dev`.
2. A QR code appears in the terminal.
3. On the **bot's phone**: WhatsApp → **Linked Devices** → **Link a device**.
4. Scan the QR.
5. Wait for `✅ Connected to WhatsApp!`.

If the QR expires, Baileys requests a new one automatically.

### Method 2 — Pairing code

```env
LOGIN_METHOD=pairing
PAIRING_PHONE_NUMBER=6281234567890
```

1. Remove any old session:
   ```bash
   rm -rf data/auth          # Windows CMD: rmdir /s /q data\auth
   ```
2. Run `npm run dev`.
3. The terminal prints an **8-character code**, for example `3E8EBDTF` (no dash, not `ABCD-EFGH`):
   ```
   🔗 Pairing Code: 3E8EBDTF
   ```
4. On the **bot's phone**: WhatsApp → **Linked Devices** → **Link a device** → **Link with phone number instead** → enter the code.
5. Enter it within about 60 seconds and wait for `✅ Connected to WhatsApp!`.

**How it works internally:** the code is requested only after the socket completes the WhatsApp/Noise handshake (the first `qr` event). Requesting it earlier — while the socket is still connecting — makes WhatsApp terminate the connection with `401` or `428`, so no usable code is ever produced.

### Which method should I use?

| | QR | Pairing |
|---|---|---|
| Needs the phone at the computer | Yes (to scan) | No (type the code) |
| Works when the screen is shared / headless | Awkward | Yes |
| Most reliable | ✅ | Also fine, but more sensitive to timing and number state |

QR is the most battle-tested path. Pairing is convenient for servers and remote machines.

### Session files and switching numbers

- `data/auth/` contains the WhatsApp credentials. **Treat it like a password** — anyone with it can use the linked session.
- It is git-ignored and must never be committed or shared.
- To **switch the bot to another number**: unlink the old device on the old phone (Linked Devices), delete `data/auth`, update `PAIRING_PHONE_NUMBER` (or use QR), then start again.
- To **log out completely**: unlink the device on the phone. The next start will need a fresh login.

### Connection error codes you may see

| Code | Meaning | What NekoAI does |
|---|---|---|
| `401` / `loggedOut` | Session was logged out or is invalid | Deletes `data/auth` and reconnects — you must link again |
| `405` | Client version rejected / network blocked | Warns and retries; NekoAI fetches the latest WhatsApp Web version at startup |
| `408` | Connection lost / timeout | Reconnects with exponential backoff (5s → 60s) |
| `428` | Connection closed during handshake | Reconnects; usually caused by requesting pairing too early or by a very unstable network |
| `440` | Connection replaced — another process/device uses this session | Progressive backoff (5s × attempt, capped at 60s) and a clear warning |
| `500` | Bad session | Retries; if it persists, delete `data/auth` |
| `515` | Restart required after pairing | Reconnects automatically |

---

## Commands

Default prefix is `/` (configurable with `PREFIX`). Commands support quoted arguments:

```
/remind "0 9 * * *" "Take a break"
```

`/menu` only lists commands **you** are allowed to use.

**Legend:** 🌍 everyone · 🛡️ admin · 👑 owner · 👥 group only

### General

| Command | Aliases | Description | Who |
|---|---|---|---|
| `/menu` | – | List available commands | 🌍 |
| `/help` | – | Short usage guide | 🌍 |
| `/ping` | – | Check latency | 🌍 |
| `/ai <question>` | `/ask` | Ask the AI explicitly | 🌍 |
| `/reset` | – | Clear your conversation memory | 🌍 |
| `/status` | – | Uptime, memory, model, connection state | 🌍 |
| `/info` | – | Bot information | 🌍 |
| `/owner` | – | Owner contact | 🌍 |
| `/time` | – | Current time in `TIMEZONE` | 🌍 |
| `/calc <expression>` | `/calculate`, `/math` | Safe math evaluation | 🌍 |
| `/translate <lang> <text>` | `/tr` | Translate text using the AI | 🌍 |
| `/summarize <text>` | `/summary`, `/tl;dr` | Summarize text using the AI | 🌍 |
| `/notifications [on\|off]` | `/notify` | Opt in/out of broadcasts | 🌍 |
| `/sticker` | `/s`, `/stiker` | Turn an image into a sticker (caption or reply to image) | 🌍 |

### Admin

| Command | Description | Who |
|---|---|---|
| `/block <@user> [reason]` | Block a user (they are silently ignored) | 🛡️ |
| `/unblock <@user>` | Unblock a user | 🛡️ |
| `/admins` | List extra admins | 🛡️ |
| `/addadmin <@user>` | Promote a user to admin | 👑 |
| `/removeadmin <@user>` | Demote an admin | 👑 |
| `/broadcast <message>` | Send to every user with notifications on | 👑 |
| `/disable` | Bot answers only the owner | 👑 |
| `/enable` | Bot answers everyone again | 👑 |
| `/maintenance [on\|off]` | Toggle maintenance mode | 👑 |

### Group

| Command | Description | Who |
|---|---|---|
| `/groupai [on\|off]` | Toggle AI replies in this group | 🛡️ 👥 |
| `/welcome [on\|off] [message]` | Toggle welcome messages and optionally set the template | 🛡️ 👥 |

### Reminders

| Command | Aliases | Description | Who |
|---|---|---|---|
| `/remind "<cron>" "<message>"` | `/reminder` | Create a cron reminder | 🌍 |
| `/reminders` | – | List your reminders | 🌍 |
| `/cancelreminder <id>` | – | Cancel a reminder | 🌍 |

### Automatic behaviour (no command needed)

- **Private chat:** plain messages are answered by the AI automatically.
- **Groups:** only after `/groupai on`; then mentioned messages and `/ai ...` trigger a reply.
- **Calls:** rejected automatically.
- **New members:** welcome message if `/welcome on` is enabled for that group.
- **Rate limit:** after too many messages per window, the bot reacts ⏳ and asks you to slow down.
- **Blocked users:** messages are ignored without a reply.
- **Maintenance mode:** non-owners get a short notice; the owner keeps full access.

### Sticker command details

The `/sticker` command converts images to WhatsApp stickers (WebP format).

**Usage:**
```
/sticker
/sticker Pack Name | Author Name
/sticker Pack Name - Author Name
```

**How to use:**
1. Send an image with caption `/sticker`, **or**
2. Reply to an image with `/sticker`

**Optional:** add a pack name and author after the command (separated by `|` or `-`). If omitted, defaults to the bot name and your WhatsApp name.

**Notes:**
- Only works with images (not videos, GIFs, or documents).
- Output is a standard WhatsApp sticker (WebP, 512×512 max).
- Requires the `wa-sticker-formatter` and `sharp` dependencies (installed automatically).

---

## Owner and admins

1. Set `OWNER_JID` to your own WhatsApp JID and restart.
2. On startup the owner is created in the database and added as an admin automatically.
3. Promote helpers with `/addadmin <@user>`; remove them with `/removeadmin <@user>`.
4. Admins can moderate (`/block`, `/unblock`, `/groupai`, `/welcome`), but only the owner can manage admins, broadcast, and toggle maintenance.

**About LIDs:** some WhatsApp accounts identify users by a *LID* (`123456789012345@lid`) instead of a phone-number JID (`6281234567890@s.whatsapp.net`). NekoAI resolves LIDs from synced contacts automatically and therefore recognizes the owner either way. If your account's LID never resolves on its own, set it explicitly:

```env
OWNER_LID=123456789012345@lid
```

This is only a fallback for unusual accounts; most setups do not need it.

---

## Reminders and quiet hours

`/remind` accepts a standard 5-field cron expression: `minute hour day-of-month month day-of-week`.

```
/remind "0 9 * * *"  "Stand up and stretch"
/remind "*/30 * * * *" "Drink water"
/remind "0 18 * * 1-5" "Wrap up work"
```

- Cron is evaluated in `TIMEZONE`.
- The scheduler checks every minute.
- Quiet hours (`QUIET_HOURS_START` → `QUIET_HOURS_END`) delay delivery until the window ends; reminders are not lost.
- Use `/reminders` to get the IDs and `/cancelreminder <id>` to stop one.

---

## How it works

```
WhatsApp  ⇄  Baileys socket  →  handleMessage()
                                  │
                                  ├─ ignore own messages
                                  ├─ resolve LID → phone-number JID
                                  ├─ create/find user, check blocklist
                                  ├─ check maintenance mode
                                  ├─ check rate limit (per user)
                                  ├─ if prefix → parse command → permissions → handler
                                  └─ else → AI (private always; groups only if enabled/allowed)
```

Startup sequence:

1. Load `.env` and validate configuration.
2. Open `data/auth` (creating it if missing).
3. Fetch the latest WhatsApp Web version (falls back to the bundled one on failure).
4. Connect; print QR or pairing code when needed.
5. Ensure the owner exists and is an admin.
6. Start the reminder scheduler (checks every minute).
7. Print `✅ Connected to WhatsApp!` once the session is open.

Reconnection is automatic with exponential backoff. A `401`/logout forces a fresh login; `440` uses progressive backoff to avoid connection-loop storms.

---

## Project structure

```
src/
├── index.ts                 # Entry point: config → DB → owner → WhatsApp → scheduler
├── config/
│   └── index.ts             # .env parsing and defaults
├── connection/
│   └── index.ts             # Baileys socket, login (QR/pairing), message pipeline, reconnect
├── commands/
│   └── registry.ts          # All 28 commands, parsing, permissions, rate limiting
├── ai/
│   └── index.ts             # OpenAI-compatible client, retries, conversation memory
├── database/
│   └── index.ts             # sql.js schema and repositories (users, admins, messages, ...)
├── middleware/
│   └── access.ts            # Owner/admin/LID checks, blocklist, maintenance
├── scheduler/
│   └── index.ts             # Reminder cron job
├── services/
│   ├── whatsapp.ts          # Socket sender registry and connection state
│   └── status.ts            # /status data
├── utils/
│   ├── cron.ts              # Cron validation and next-run calculation
│   ├── logger.ts            # Pino logger (stdout + logs/app.log)
│   ├── math.ts              # Safe AST-based math evaluator
│   ├── time.ts              # Timezone and quiet-hours helpers
│   └── validation.ts        # JID normalization, truncation
├── types/
│   └── index.ts             # Shared TypeScript types
└── __tests__/               # Jest unit tests
data/                        # SQLite database and WhatsApp auth (git-ignored)
logs/                        # Log files (git-ignored)
```

---

## Data and files

| Path | Contents | Git-ignored |
|---|---|---|
| `data/auth/` | WhatsApp credentials for the linked device | ✅ |
| `data/nekoai.sqlite` | Users, admins, conversations, settings, reminders | ✅ |
| `logs/app.log` | Persistent log file | ✅ |
| `.env` | Your secrets and configuration | ✅ |

**Reset options:**

- Conversations only: `/reset` for one user.
- Settings/reminders/admins: delete `data/nekoai.sqlite` (recreated on next start).
- WhatsApp session: delete `data/auth` and link again.

Back up `data/nekoai.sqlite` if you care about conversation history and reminders.

---

## Scripts

```bash
npm run dev        # Run from TypeScript (ts-node) — development
npm run build      # Compile to dist/
npm start          # Run the compiled build (dist/index.js)
npm test           # Jest test suite
npm run typecheck  # Type-check without emitting
npm run lint       # Alias for typecheck (no separate linter configured)
```

---

## Testing

```bash
npm test
```

- Jest + ts-jest.
- In-memory `sql.js` database.
- AI and config dependencies are mocked.
- No WhatsApp connection and no API key required.

Coverage includes command parsing (quoted arguments), permissions, rate limiting, AI retries and empty responses, conversation memory, database repositories, safe math evaluation, timezones and quiet hours.

---

## Running 24/7

A WhatsApp bot must stay online to receive messages. Options, from simplest to most robust:

### Option A — keep a terminal open

```bash
npm run build
npm start
```

Fine for testing, but it stops when the terminal closes.

### Option B — PM2 (Linux/macOS/Windows)

```bash
npm install -g pm2
npm run build
pm2 start dist/index.js --name nekoai
pm2 save
pm2 startup          # follow the printed instructions
```

Useful commands:

```bash
pm2 logs nekoai
pm2 restart nekoai
pm2 stop nekoai
pm2 delete nekoai
```

PM2 restarts the process on crash, which is safe as long as **only one** instance runs.

### Option C — systemd (Linux)

Create `/etc/systemd/system/nekoai.service`:

```ini
[Unit]
Description=NekoAI WhatsApp bot
After=network-online.target

[Service]
Type=simple
User=youruser
WorkingDirectory=/home/youruser/nekoai
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nekoai
sudo journalctl -u nekoai -f
```

### Rules for any deployment

- Run **exactly one** instance per `data/auth`.
- Give the process write access to `data/` and `logs/`.
- Keep the machine's clock and timezone sane if you rely on reminders.
- Run `npm run build` after pulling changes, then restart.
- Do not put `.env` or `data/auth` in a public backup or repository.

---

## Security

- **Secrets stay in `.env`** — git-ignored, never logged, never committed.
- **`data/auth` is a credential** — it grants access to the linked WhatsApp session. Protect it.
- **No shell or `eval` execution** — math is parsed into an AST and validated against an allowlist before evaluation.
- **Input validation** — commands normalize JIDs and truncate reminder messages.
- **Rate limiting** — per-user sliding window, plus periodic cleanup of stale entries.
- **Maintenance mode and blocklist** — enforced before command execution.
- **Message content is not written to logs** — logs contain metadata (JIDs for debugging, command names, error messages).
- **Conversation history is stored locally** in SQLite and sent only to the AI provider you configure.
- **Least privilege** — the bot only needs a normal WhatsApp account; the owner keeps control through `OWNER_JID`.

If you discover a security issue, please open a private report instead of a public issue with exploitable details.

---

## Known limitations

- **Baileys v6** is used deliberately. Baileys v7 is ESM-only and currently breaks this project's TypeScript build.
- **Baileys 6.7.x retry quirk.** Undecryptable messages received while offline can trigger a `bad-request` in Baileys' internal retry path. NekoAI catches it and skips that message instead of crashing, but the message itself may be lost.
- **Text only.** Images, video, documents, audio and stickers are not downloaded or transcribed; only captions are used.
- **Single process.** No clustering or horizontal scaling; one session per `data/auth`.
- **SQLite via `sql.js`** keeps the database in memory and rewrites the file after writes. Great for small/medium bots, not for very high write volume.
- **No web UI.** QR codes render in the terminal only.
- **Group AI is opt-in per group** and disabled by default.
- **WhatsApp changes can break clients.** NekoAI fetches the latest Web version at startup, but upstream protocol changes may still require a Baileys update.
- **Account risk.** Unusual automation can trigger WhatsApp restrictions. Use a number you can afford to lose.

---

## Troubleshooting

### The pairing code never appears, or you get `401` / `428`

- `PAIRING_PHONE_NUMBER` must be **digits only with the country code**: `6281234567890`. No `+`, no spaces, no leading `0`.
- The number must be **active on WhatsApp** and able to open the app.
- A WhatsApp account can have at most **4 linked devices**; remove an old one first.
- Delete `data/auth` before retrying a failed pairing attempt.
- Enter the 8-character code within about 60 seconds.
- Make sure only one bot process is running.

### Connection drops with `440` (replaced)

- Another process or device is using the same session. Ensure only one `npm run dev` / `node dist/index.js` is running.
- Find leftover bot processes:

  **PowerShell**
  ```powershell
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -match 'ts-node|nekoai|dist/index' } |
    Select-Object ProcessId, ParentProcessId, CreationDate, CommandLine
  ```

  **Linux/macOS**
  ```bash
  ps aux | grep -E 'ts-node|dist/index' | grep -v grep
  ```

- Kill a lingering tree:

  **Windows**
  ```powershell
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -match 'ts-node|nekoai|dist/index' } |
    ForEach-Object { taskkill /PID $_.ProcessId /T /F }
  ```

  **Linux/macOS**
  ```bash
  pkill -f 'ts-node src/index.ts'
  pkill -f 'node dist/index.js'
  ```

- Remove stale entries on the bot phone: WhatsApp → Linked Devices.

### Stopping the bot

- Press **Ctrl+C** in the terminal running it.
- On Windows you may see `Terminate batch job (Y/N)?` — answer `Y`. Pressing Ctrl+C twice also works.
- Closing the terminal window can leave the child `node` process alive. Verify:

  ```bash
  # Windows
  tasklist /fi "imagename eq node.exe"

  # Linux/macOS
  pgrep -af node
  ```

  The bot's processes should be gone. Other `node` processes (other apps, MCP servers) are unrelated.

### `405 Connection Failure`

- Usually an outdated client version or a blocked network/IP.
- NekoAI already fetches the latest WhatsApp Web version at startup. If it persists, check your network/firewall/VPN, update Baileys, or try another network.

### QR code will not scan

- Enlarge the terminal and use a monospace font.
- Delete `data/auth` and restart to get a fresh QR.
- Make sure the phone's clock is correct.

### `Error: bad-request` right after connecting

```
Error: bad-request
    at assertNodeErrorFree (.../WABinary/generic-utils.js)
    at sendRetryRequest (.../Socket/messages-recv.js)
```

- This comes from **inside Baileys**, not from a NekoAI command. When a message that arrived while the bot was offline cannot be decrypted, Baileys asks the primary phone to resend it, and WhatsApp sometimes rejects that request with `bad-request`.
- Baileys 6.7.x does not await that promise, so Node would normally treat it as an unhandled rejection and exit. NekoAI now catches it, logs a warning, skips that one message and keeps the connection alive.
- If it repeats constantly or messages are missing: make sure the bot phone is online, delete `data/auth` and link again, and check for Baileys updates. It is a client-side limitation, not a configuration error.

### AI does not respond

- Verify the provider is reachable at `BASE_URL`.
- Check `API_KEY` and `MODEL` with the `curl`/PowerShell example above.
- Common log messages:
  - `404 No active credentials for provider` → provider-side credential issue.
  - `Empty response from AI` → the model returned no content; try another model.
  - timeout errors → raise `AI_TIMEOUT_MS` or pick a faster model.
- In groups, confirm AI is enabled: send `/groupai` to see the current state.

### The bot ignores me in a group

- Group AI is off by default: `/groupai on`.
- In mention-only mode, mention the bot or start the message with `/ai`.
- Check whether you are blocked (`/unblock` from an admin) or the bot is in maintenance mode (`/maintenance` from the owner).

### Database errors

- Delete `data/nekoai.sqlite` and restart; the schema is recreated automatically.
- `sql.js` is pure JavaScript, so no C++ build tools or Python are needed.
- Ensure the process can write to `data/`.

### `Terminate batch job (Y/N)?` keeps appearing

That is normal Windows `cmd` behaviour when Ctrl+C interrupts `npm run dev`, because `npm` is a batch wrapper. Answer `Y`, or run the compiled app directly (`npm start`) for a cleaner shutdown.

---

## FAQ

**Can I use OpenAI instead of 9Router?**
Yes. Any OpenAI-compatible endpoint works: set `BASE_URL`, `API_KEY` and `MODEL` accordingly.

**Do I need a separate phone number?**
Yes, for practical purposes. The bot logs into a WhatsApp account, so it needs its own number; the owner keeps their personal number.

**Can I run more than one bot?**
Yes, but each bot needs its own project folder / working directory, because the auth folder is `./data/auth` relative to the process. Never share one `data/auth` between processes.

**Does it read images, voice notes or documents?**
No. Only text and captions are processed. Media without a caption gets a fallback reply.

**Where is my data stored?**
Locally in `data/nekoai.sqlite` and `data/auth`. Conversations are sent only to the AI provider you configure.

**Is it free?**
The bot is MIT-licensed and free. You still pay for the AI provider (unless you self-host a model) and for the machine that runs it.

**Does it work on Windows?**
Yes. Use PowerShell/CMD; the README includes Windows-specific commands for session cleanup and process management.

**Can I change the prefix?**
Yes: `PREFIX=!` (for example). Restart afterwards.

**How do I update?**
Pull the latest code, run `npm install` if dependencies changed, `npm run build`, then restart. Keep `data/` and `.env`.

**Will I get banned?**
Automating WhatsApp is against its terms and carries risk. Use a number you control, avoid spammy behaviour, and keep rate limits sensible.

---

## Contributors

- **ochirame** — creator and maintainer ([@ochirame](https://github.com/ochirame))
- **Big Pickle** — AI pair-programming assistant ([OpenCode](https://opencode.ai)) — helped design, build, debug and document this project

Contributions of any size are welcome. See [Contributing](#contributing).

---

## Contributing

1. Fork the repository.
2. Create a branch: `git checkout -b feat/my-feature`.
3. Make your change and keep the style of the surrounding code.
4. Run `npm run typecheck` and `npm test`.
5. Commit, push, and open a pull request describing the change.

Bug reports are welcome — include your OS, Node version, the relevant log lines (with secrets removed), and the steps to reproduce.

---

## License

[MIT](LICENSE) © 2026 ochirame

---

Built with ❤️ using Node.js, TypeScript, Baileys and OpenAI-compatible APIs.

Created by **ochirame**, with code, debugging and documentation assistance from **Big Pickle** ([OpenCode](https://opencode.ai)).
