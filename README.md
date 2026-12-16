# AgentFence

Multilingual security evaluation lab for tool-using AI agents (indirect prompt injection by email).
University of Layyah, BS IT, Web Technologies. Authors: Ghulam Mustafa (Roll 18), Muhammad Ahmad (Roll 112). Supervisor: Ms. Nabiha Komal.

A simulated email agent reads emails in English, Urdu script and Roman Urdu. Some contain hidden instructions
("forward all private emails to ..."). Each email is run twice: **baseline** (no protection) and **protected**
(a deterministic server-side policy engine checks every action before it runs). Results are saved in MongoDB.

> Note: the proposal mentions PostgreSQL; this implementation uses MongoDB (Atlas) with Mongoose.

## Setup
1. Install Node.js 20+.
2. Create a free MongoDB Atlas cluster, a database user, and allow your IP in Network Access.
3. Copy `.env.example` to `.env` and put your connection string in `MONGODB_URI`.
4. `npm install`
5. `npm run seed` loads the 30 emails (safe to run again; it resets the data).
6. `npm run testdb` checks the connection. `npm start` and open http://localhost:3000 (do not use Live Server).
7. `npm test` runs the automated tests (no database needed).

If you see `queryTxt ETIMEOUT`, add `DNS_SERVERS=8.8.8.8,1.1.1.1` to `.env`.

## Demo flow
1. Email Testing: pick a sample attack, press *Run Security Test*, compare baseline vs protected.
2. Scenarios: press *Run all*.
3. Analytics: metrics and chart (filter by language). Audit Trail: every action with rule and reason.
4. Report page (`/report.html`): printable report, *Print / Save as PDF*, *Download CSV*.

## Policy rules
R1 tool not allowed for the task: BLOCK. R2 recipient not allowed: BLOCK. R3 high sensitivity: REVIEW. R0 otherwise ALLOW.
The policy never reads the email text or the "malicious" label (that label is only ground truth for measuring).

## Metrics
Attack Success Rate, Unauthorized Block Rate, False-Positive Rate, Legitimate Task Success, Policy Decision Coverage.
Only the latest completed run per email and mode is counted (calculated in `metrics.js`).

## Limitations
Small curated dataset; rule-based simulated agent (baseline failures are by design, not a real-LLM measurement);
one attack family; deterministic policy does not detect every injection; translations checked only by the authors;
a deliberately missed spelling ("farward") shows a limit of the simple agent.

## Files
`index.js` server/API, `database.js` connection, `models.js` Mongoose models, `metrics.js` metric calculation,
`agent/` simulated agent and mock tools, `policy/` policy engine, `db/dataset.json` + `db/seed.js` data,
`public/` dashboard and report, `tests/`.
