# Upgrade notes: version 1 to 2.0

Nothing is deleted. Steps on the computer that has version 1:

1. Copy the whole project folder as a backup (or commit it to Git).
2. Delete the old `public` folder, then copy the new files over the project. **Keep your own `.env`.**
3. `npm install`, `npm run backup`, `npm run setup`, `npm run migrate`, `npm start`.

`npm run migrate` can be repeated safely. It:

- marks old runs and actions as lab experiments (`kind: "experiment"`)
- creates indexes for the new collections
- adds one policy, "Standard protection", if there is none
- loads the 30 lab emails only if they are missing

New collections: users, sessions, connectedaccounts, emails, scanresults, policies, policyversions, approvals, auditevents, notifications, settings. The old ones are reused.

What behaves differently:

- Every page and API route now needs sign-in. Only `/api/health` is open.
- Opening the page through VS Code Live Server (port 5500) no longer works. Use http://localhost:3000.
- `npm run seed` no longer wipes data. Use `-- --reset` to rebuild the lab only.
- `DELETE /api/runs` is for admins and removes lab experiments only.

To go back: restore the folder copy. Version 1 ignores the new collections.
