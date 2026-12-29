# AgentFence 2.0

Email and AI agent security platform. It reads a Gmail inbox with **read-only** permission (or a made-up demo mailbox), explains warning signs with fixed rules, and shows what a policy engine lets a simulated agent do.

Web Technologies semester project, University of Layyah.

> The analysis is rule-based, not an AI model. The agent and all its tools are mock tools: nothing is ever sent, forwarded or deleted. This is a university project, not production security software.

## Start (Windows, macOS, Linux)

Needs Node.js 20 or newer and a free MongoDB Atlas database.

```
npm install
npm run setup      # adds missing keys to .env, never changes existing lines
npm run migrate    # prepares the database, deletes nothing
npm start
```

Open http://localhost:3000. **The first account you create becomes the admin.** Then press "Open demo mailbox", or connect Gmail with [docs/GMAIL_SETUP.md](docs/GMAIL_SETUP.md).

| Command | What it does |
|---|---|
| `npm run backup` | Copies the database to `backups/` (without password hashes and tokens) |
| `npm run seed` | Loads the 30 lab emails if they are missing. `npm run seed -- --reset` rebuilds only the lab |
| `npm test` | Unit tests. Integration tests also run if `TEST_MONGODB_URI` points to a database ending in `_test` (it is emptied!) |
| `npm run dev` | Restarts the server when a file changes |

## Pages

| Menu | Pages |
|---|---|
| Main | Dashboard, Inbox, Threats |
| Agent | Security lab, Security twin, Agent activity, Approvals, Policies |
| Research | Results, Reports |
| Setup | Accounts, Settings (with the audit log) |

Pages kept out of the menu, opened by address: `#/verify`, `#/links`, `#/attachments`, `#/analytics`, `#/timeline`, `#/graph`.

Roles: **admin** (everything), **reviewer** (decides approvals), **member** (own mailbox and lab).

## How it is built

```
Browser → Express API (sign-in, CSRF, limits) → services → MongoDB
                                             ↘ Gmail API (GET only)
```

| Folder | Content |
|---|---|
| `app.js`, `index.js` | Express app, server start |
| `routes/`, `services/`, `lib/` | API, logic (Gmail, analyzer, policies, agent), helpers |
| `agent/`, `policy/`, `metrics.js` | The original research agent, policy engine and measures |
| `db/` | 30 lab emails, 16 demo emails, seed script |
| `public/` | The interface (plain HTML, CSS, JavaScript) |
| `tests/`, `scripts/`, `docs/` | Tests, setup and migration, guides |

Policy rules, in order: R1 tool not allowed, R2 recipient not allowed, R3 high sensitivity, R4 needs approval, R0 allowed. Anything not written in the policy is blocked.

## Privacy

Saved: sender, subject, a 120-character preview, short evidence quotes, link addresses without the part after `?`, attachment names and check results. Not saved: full message text and attachments. Google tokens are encrypted (AES-256-GCM).

## If something goes wrong

| Message | Fix |
|---|---|
| `Could not start: ... whitelist` | Atlas > Network Access: allow your IP address |
| `queryTxt ETIMEOUT` | Add `DNS_SERVERS=8.8.8.8,1.1.1.1` to `.env` |
| `Port 3000 is already in use` | Close the other terminal that runs AgentFence |
| `Gmail is not set up on this server yet` | Follow docs/GMAIL_SETUP.md, then restart |
| `Google access has expired` | Accounts > Connect again. Normal every 7 days in Google's testing mode |

More: [put it online](docs/DEPLOY_VERCEL.md), [mobile data](docs/MOBILE_DATA.md), [upgrade notes](docs/UPGRADE.md), [feature checklist and limits](docs/CHECKLIST.md). Icons: Lucide (ISC). Fonts: Inter, Noto Nastaliq Urdu (OFL).
