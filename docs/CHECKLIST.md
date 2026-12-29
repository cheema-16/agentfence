# Feature checklist

**Tested** = checked by an automated test or a scripted browser run. **Unverified** = written, but not tried against the real service.

| Area | Status | Notes |
|---|---|---|
| Version 1 lab, 30 emails, measures, report, CSV | Tested | Same result as before: 15/15 attacks run without protection, 0/15 with it, 0/60 false positives |
| Sign-in, roles, CSRF, rate limits, ownership | Tested | |
| Gmail connect, sync, older mail, reconnect, disconnect | Tested with a **fake Google server** | **Unverified with real Gmail.** Needs your Google client ID and secret |
| Background Gmail check, record clean-up | Tested with a fake Google server | Runs only while the server is on |
| Real MongoDB Atlas | Unverified for 2.0 | Tested on FerretDB, a MongoDB-compatible server |
| Threat rules, links, attachments, sender checks | Tested | |
| Policies, versions, tester | Tested | |
| Approvals, second check, no double approval | Tested | A policy block always wins over an approval |
| Security twin, agent activity | Tested | Mock tools only |
| Dashboard, analytics, timeline, map, notifications, audit log | Tested | |
| Reports: research, one email, security, CSV | Tested | PDF through the browser's print window |
| Light and dark, 360, 768 and 1440 px, keyboard, Urdu | Tested | No page scrolls sideways |
| Online hosting (Vercel) | Built with Vercel's own tool and tested on this computer | **Unverified on vercel.com itself.** See docs/DEPLOY_VERCEL.md |

## Known limits

- The rules were tuned on the 30 lab emails, so 15 of 15 there is not a detection rate for real mail. They miss new wording.
- The agent is a keyword program, not a language model.
- The main domain of an address is worked out with a short list, not the full public suffix list.
- Attachments are never opened. File hashing (optional in the plan) is not included.
- The 30 lab emails contain no case where an attacker writes to an allowed recipient.
- Limits on requests are kept in memory, for one server.
- Test runs are saved as one batch, so "Run all" shows a spinner and not a percentage.
- Interface language is English. Email text is shown in English, Urdu and Roman Urdu.

## Class demo, about 6 minutes

1. **Accounts**: connect the test Gmail (or open the demo mailbox) and press **Sync now**.
2. **Inbox**: open a risky email. Show the score and the reasons.
3. **Security twin**: the same email without and with protection.
4. **Security lab > Your own text**: pick "Attack in a forward job", then **Run and save**. One action is blocked, one waits.
5. **Approvals**: approve it. The policy is checked again first.
6. **Policies > Edit**: remove `team@company.test` from the last job, press Test, show what would break. Do not save.
7. **Results** and **Reports**: open the printable report.

If the internet fails, the demo mailbox and lab still need MongoDB. For a fully offline demo, set `MONGODB_URI` to a local MongoDB.
