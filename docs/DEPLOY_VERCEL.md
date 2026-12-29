# Vercel par online chalana

Database wahi MongoDB Atlas rehta hai. Atlas > Network Access mein `0.0.0.0/0` Active hona chahiye.

## 1. Code GitHub par

```
git init
git branch -M main
git remote add origin https://github.com/cheema-16/agentfence.git
git fetch origin
git reset --soft origin/main
git add .
git status
```

`git status` mein `.env` aur `node_modules` nazar **nahi** aane chahiye. Phir:

```
git commit -m "AgentFence 2.0"
git push -u origin main
```

## 2. Vercel

1. https://vercel.com par GitHub se sign up karein, plan **Hobby**.
2. **Add New > Project**, `agentfence` repository par **Import**.
3. Framework, Build Command aur Root Directory ko na chherein (`vercel.json` mein likha hai).
4. **Environment Variables** mein apni `.env` se yeh daalein:

| Key | Value |
|---|---|
| `MONGODB_URI` | `.env` wali poori value |
| `TOKEN_ENCRYPTION_KEY` | `.env` wali **wahi** value |
| `GOOGLE_CLIENT_ID` | agar Gmail use karni hai |
| `GOOGLE_CLIENT_SECRET` | agar Gmail use karni hai |

`PORT` aur `DNS_SERVERS` na daalein.

5. **Deploy**. Link milega, jaise `https://agentfence-xxx.vercel.app`.
6. Check: link ke aage `/api/health` lagayein, `{"ok":true}` aana chahiye.

## 3. Gmail (agar chahiye)

1. Google Auth Platform > Clients > apna client > Authorised redirect URIs mein **ek aur** jorein (localhost wala rehne dein):
   `https://APNA-LINK.vercel.app/api/accounts/google/callback`
2. Vercel > Settings > Environment Variables: `GOOGLE_REDIRECT_URI` = wahi pata.
3. Deployments > sab se upar wali > **Redeploy**.

## Yaad rakhein

- Naye logon ka sign-up band karna ho: `ALLOW_REGISTRATION` = `false`, phir Redeploy.
- "Check Gmail by itself" online nahi chalta, **Sync now** dabana hota hai.
- Requests ki had (rate limit) har server copy ke liye alag ginti hai, is liye online utni pakki nahi jitni ek server par.
- Code badal kar `git push` karein to Vercel khud naya version laga deta hai.
- Hobby plan sirf zaati, ghair-tijarati kaam ke liye hai.
