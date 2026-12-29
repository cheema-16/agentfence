// npm run setup : .env mein jo cheez kam hai sirf woh jorta hai. Pehle se likhi hui koi line nahi badalta.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function addMissing(text) {
  const has = (k) => new RegExp(`^\\s*${k}\\s*=`, 'm').test(text);
  const add = [];
  if (!has('MONGODB_URI')) add.push('MONGODB_URI=');
  if (!has('PORT')) add.push('PORT=3000');
  if (!/^\s*TOKEN_ENCRYPTION_KEY\s*=[ \t]*[^\s#]/m.test(text))      // khaali ho to bhi nayi line: aakhri wali chalti hai
    add.push('# Gmail tokens isi chabi se band hote hain. Badlen ge to Gmail dobara connect karna hoga.', `TOKEN_ENCRYPTION_KEY=${crypto.randomBytes(32).toString('hex')}`);
  if (!has('GOOGLE_CLIENT_ID')) add.push('# docs/GMAIL_SETUP.md dekhein', 'GOOGLE_CLIENT_ID=');
  if (!has('GOOGLE_CLIENT_SECRET')) add.push('GOOGLE_CLIENT_SECRET=');
  return { text: add.length ? `${text}${text && !text.endsWith('\n') ? '\n' : ''}${add.join('\n')}\n` : text, added: add.filter((l) => l[0] !== '#').map((l) => l.split('=')[0]) };
}
module.exports = { addMissing };

if (require.main === module) {
  const file = path.join(__dirname, '..', '.env');
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const r = addMissing(old);
  if (r.added.length) fs.writeFileSync(file, r.text);
  console.log(r.added.length ? `Added to .env: ${r.added.join(', ')}. Your old lines were not changed.` : '.env already has everything. Nothing was changed.');
  if (!/^\s*MONGODB_URI\s*=\s*mongodb/m.test(r.text)) console.log('Next: open .env and paste your MongoDB Atlas address after MONGODB_URI=');
}
