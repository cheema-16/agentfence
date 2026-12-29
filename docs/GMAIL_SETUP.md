# Gmail connect karna (sirf parhne ki ijazat)

Demo ke liye apna zaati Gmail nahi, ek **alag test Gmail** istemal karein. Yeh sab free hai.

1. https://console.cloud.google.com kholein aur naya project banayein, naam `AgentFence`.
2. Upar search mein **Gmail API** likhein, kholein, **Enable** dabayein.
3. Menu > **Google Auth Platform** > **Get started**. App name `AgentFence`, apna email, Audience: **External**.
4. **Audience** page > **Test users** > **Add users** > apna test Gmail likhein. Publishing status **Testing** hi rehne dein.
5. **Data Access** page > **Add or remove scopes** > `https://www.googleapis.com/auth/gmail.readonly` > Save. Koi aur scope na dein.
6. **Clients** page > **Create client** > type **Web application**. *Authorized redirect URIs* mein bilkul yeh likhein:

   ```
   http://localhost:3000/api/accounts/google/callback
   ```
7. Client ID aur Client secret copy karke `.env` mein likhein:

   ```
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   ```
   `TOKEN_ENCRYPTION_KEY` pehle se hona chahiye (`npm run setup` banata hai).
8. Server band karke dobara `npm start`. App mein **Accounts > Connect Gmail**.

Google "app isn't verified" dikhayega. Yeh Testing mode mein aam baat hai: apni hi app hai to **Continue**. Permission wale page par Gmail ka box tick karein.

## Yaad rakhein

- Testing mode mein Google ki ijazat **7 din** baad khatam ho jati hai. Phir **Connect again** dabayein. **Viva se ek din pehle dobara connect kar lein.**
- `redirect_uri_mismatch` aaye to step 6 ka pata dekhein: `localhost` aur `127.0.0.1` alag hain.
- `access_denied` aaye to step 4 mein woh Gmail Test users mein nahi hai.
- `.env` kabhi GitHub par na dalein.
- Online hosting par `GOOGLE_REDIRECT_URI` mein us site ka pata likhein aur wahi pata step 6 mein bhi jorein. Aam logon ke liye kholna ho to Google ki verification lagti hai, jis par kharcha bhi aa sakta hai.
