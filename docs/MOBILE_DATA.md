# Mobile data (Jazz wagaira) par database na chale

Pehle wajah dekhein, usi internet par jis par masla hai:

```
npm run testdb
```

| Nateeja | Hal |
|---|---|
| Address lookup: blocked | Kuch nahi karna, app khud doosra raasta leti hai |
| Database port: BLOCKED | Neeche hal 1 ya hal 2 |
| check Atlas > Network Access | Atlas mein `0.0.0.0/0` Active hona chahiye, mobile data par IP badalta rehta hai |

## Hal 1: Cloudflare WARP (free, database Atlas par hi rehta hai)

1. https://one.one.one.one se Windows wali app install karein.
2. WARP on karein, phir `npm start`.

Yeh har network par chale, iski guarantee nahi. University ke computer par lagane se pehle pooch lein.

## Hal 2: Database isi laptop par (internet ki zaroorat nahi)

Ek dafa, WiFi par:

1. https://www.mongodb.com/try/download/community se MongoDB Community Server (Windows, msi) install karein. "Install MongoDB as a Service" par tick rehne dein.
2. `npm run copy:local` (Atlas ka data laptop par copy hota hai, Atlas mein kuch nahi badalta)

Us ke baad jab internet kharab ho:

```
npm run start:local
```

- Login wahi email aur password hai.
- Demo mailbox, Security lab, Policies, Results sab chalte hain. Gmail sync ke liye internet phir bhi chahiye.
- Laptop aur Atlas do alag database hain: ek mein kiya kaam doosre mein khud nahi jata.
- Dobara Atlas se copy karna ho: `npm run copy:local -- --replace` (laptop wala data badal jata hai).
