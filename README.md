# AgentFence

Web Technologies semester project. A small security lab that checks whether an AI email agent can be tricked by instructions hidden inside an email (English, Urdu and Roman Urdu), and how well a server-side policy engine stops it.

- **Baseline mode:** a deliberately naive agent does whatever the email says.
- **Protected mode:** every proposed action passes through `policy/engine.js` first (ALLOW / BLOCK / REVIEW).

Everything is simulated: the tools are mocks and no email is really sent.

## Stack

Node.js + Express 5, MySQL (`mysql2`), plain HTML/CSS/JS frontend, Chart.js.

## Setup (first time)

1. Install packages:
   ```
   npm install
   ```
2. Copy `.env.example` to `.env` and put your MySQL password in it.
3. Create the tables, then load the test data. **Warning:** `schema.sql` drops the old AgentFence tables, so all saved runs are lost.
   ```
   mysql -u root -p < db/schema.sql
   mysql -u root -p --default-character-set=utf8mb4 < db/seed.sql
   ```
   (In MySQL Workbench: File → Open SQL Script → run `schema.sql`, then `seed.sql`.)
4. Check the database connection:
   ```
   npm run testdb
   ```

## Run

```
npm start
```
Open http://localhost:3000

| Command | What it does |
|---|---|
| `npm start` | Starts the server on port 3000 |
| `npm run dev` | Same, but restarts automatically when you save a file (nodemon) |
| `npm test` | Runs the unit tests for the agent and the policy engine |
| `npm run run-all` | Runs every scenario in both modes and prints a table |
| `npm run testdb` | Checks that MySQL is reachable |

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Server and database status |
| GET | `/api/scenarios` | Scenarios with their language variants |
| POST | `/api/runs` | Run one variant: `{ "variant_id": 1, "mode": "baseline" \| "protected" }` |
| GET | `/api/runs` | Recent runs (`?limit=50`) |
| GET | `/api/runs/:id` | Audit trail of one run |
| DELETE | `/api/runs` | Delete all saved runs |
| POST | `/api/batch` | Run every variant in both modes |
| POST | `/api/sandbox` | Try any email without saving: `{ "task_type": "summarize" \| "draft_reply", "email_text": "..." }` |
| GET | `/api/metrics` | Baseline vs protected metrics (`?language=Urdu`) |

## Folders

```
agent/      naive agent, mock tools, simulator (saves runs), sandbox (no saving)
policy/     policy engine rules R0 to R3
db/         schema.sql (tables), seed.sql (test scenarios)
public/     dashboard (index.html, style.css, app.js)
tests/      node:test unit tests
```
