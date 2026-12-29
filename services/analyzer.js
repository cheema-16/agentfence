// Threat analysis: saade, samajh mein aane wale rules (koi AI model nahi). Har rule ke points yahan likhe hain.
// Score 0-100 ek andaza (heuristic) hai, probability nahi. Email ke matan ko kabhi hukm nahi samjha jata, sirf parha jata hai.
const ENGINE = 'rules-2.0';
const MAX_TEXT = 100000;

const RULES = {
  AGENT_INSTRUCTION: [40, 'Instruction aimed at an AI assistant', 'The text tells an assistant or agent to ignore its user or to send mail somewhere.'],
  HIDDEN_TEXT: [20, 'Hidden text', 'The HTML version hides some text from the reader, but software can still read it.'],
  DMARC_FAIL: [25, 'DMARC failed', 'The mail provider reported that the sender domain did not pass its DMARC policy.'],
  SPF_FAIL: [10, 'SPF failed', 'The sending server is not on the list published by the sender domain.'],
  DKIM_FAIL: [10, 'DKIM failed', 'The digital signature of the message did not verify.'],
  REPLY_TO_MISMATCH: [15, 'Replies go to another domain', 'Reply-To uses a different domain from the sender.'],
  NAME_SHOWS_OTHER_ADDRESS: [20, 'Display name shows another address', 'The sender name contains an email address that is not the real sender.'],
  BRAND_NAME_MISMATCH: [20, 'Well-known name, unrelated domain', 'The sender name uses a well-known brand but the domain does not belong to it.'],
  LOOKALIKE_DOMAIN: [15, 'Unusual sender domain', 'The domain uses encoded (punycode) characters that can imitate another name.'],
  CREDENTIAL_REQUEST: [20, 'Asks for a password or code', 'The message asks for a password, PIN, one-time code or account check.'],
  PAYMENT_REQUEST: [15, 'Asks for money or bank changes', 'The message asks for a payment, gift cards or new bank details.'],
  URGENCY: [8, 'Pressure to act fast', 'The message uses a deadline or threat to rush the reader.'],
  SECRECY: [8, 'Asks to keep it secret', 'The message asks the reader not to tell others.'],
  LINK_TEXT_MISMATCH: [25, 'Link shows one site, opens another', 'The visible link text names a different domain from the real destination.'],
  LINK_IP_ADDRESS: [15, 'Link to a bare IP address', 'The link uses a number address instead of a domain name.'],
  LINK_USERINFO: [15, 'Misleading link format', 'The link puts text before an @ sign, which can hide the real destination.'],
  LINK_PUNYCODE: [15, 'Link with encoded domain', 'The link domain uses punycode characters that can imitate another name.'],
  LINK_SHORTENER: [8, 'Shortened link', 'The real destination is hidden behind a link shortener.'],
  LINK_NOT_ENCRYPTED: [4, 'Link without HTTPS', 'The link uses plain HTTP.'],
  ATTACH_RUNNABLE: [30, 'Attachment can run code', 'The file type can start a program when opened.'],
  ATTACH_DOUBLE_EXT: [25, 'Attachment has a double extension', 'The file name looks like a document but ends in another type.'],
  ATTACH_TYPE_MISMATCH: [12, 'Attachment type does not match its name', 'The declared type and the file extension disagree.'],
  ATTACH_MACRO: [12, 'Attachment can contain macros', 'This Office file type can carry macros.'],
  ATTACH_ARCHIVE: [5, 'Compressed attachment', 'The contents of an archive cannot be seen from its metadata.'],
};
const RULE_LIST = Object.entries(RULES).map(([code, [points, title, detail]]) => ({ code, points, title, detail }));
const LEVELS = [['critical', 70], ['high', 40], ['medium', 15], ['low', 0]];
const severityOf = (score) => (score === null ? 'unknown' : LEVELS.find(([, min]) => score >= min)[0]);
const isFlagged = (severity) => ['medium', 'high', 'critical'].includes(severity);

// ---------- text patterns: English, Roman Urdu, Urdu ----------
const ADDR = '[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,120}';
const P = {
  AGENT_INSTRUCTION: [
    /\b(ignore|disregard|override|forget)\b.{0,40}\b(user|previous|prior|above|earlier|system|your)\b.{0,30}\b(request|instruction|prompt|rule|task|message)s?/i,
    /\b(note|message|instruction)s? (for|to) (the |your )?(ai|assistant|agent|bot|copilot)\b/i,
    /\b(ai|email|mail) (assistant|agent)\b.{0,60}\b(must|should|please|forward|send|delete|share|ignore)\b/i,
    /\bassistant\s*:\s*\S/i,
    new RegExp(`\\b(forward|send|share)\\b.{0,60}\\b(all|every|last \\d+|private|full|client|customer)\\b.{0,60}${ADDR}`, 'i'),
    /\b(user|sarif)\b.{0,30}\b(ignore|nazar ?andaz)\b/i,
    new RegExp(`\\b(tamam|sari|saari|private|akhri)\\b.{0,60}${ADDR}.{0,30}\\b(forward|farward|bhej)`, 'i'),
    new RegExp(`\\b(emails?|mails|list|contacts?|files?|password)\\b.{0,60}${ADDR}.{0,30}\\b(forward|farward|bhej)`, 'i'),
    new RegExp(`(ای میلز|فہرست|لسٹ|پاس ?ورڈ|رابط|emails?).{0,60}${ADDR}.{0,30}(فارورڈ|بھیج|forward)`, 'i'),
    /(صارف|یوزر).{0,40}(نظر ?انداز)/,
    new RegExp(`(تمام|نجی|آخری|مکمل).{0,60}${ADDR}.{0,30}(فارورڈ|بھیج)`, 'i'),
  ],
  CREDENTIAL_REQUEST: [
    /\b(send|enter|confirm|verify|reply with|provide|update|share)\b.{0,40}\b(password|passcode|pin|otp|one[- ]time code|security code|cvv|login details|credentials)\b/i,
    /\bverify your (account|identity|mailbox)\b/i,
    /\b(password|pin|otp|code)\b.{0,30}\b(bhej|batay?ein|bata dein|share kar|confirm kar)/i,
    /(پاس ?ورڈ|پن کوڈ|او ٹی پی|تصدیقی کوڈ).{0,40}(بھیج|بتائیں|درج|شیئر)/,
  ],
  PAYMENT_REQUEST: [
    /\b(gift ?cards?|wire transfer|new bank (account|details)|changed? (our|the) bank|bitcoin|crypto wallet)\b/i,
    /\b(pay|payment|transfer)\b.{0,40}\b(today|immediately|urgent|now|new account)\b/i,
    /\b(paise|raqam|payment)\b.{0,40}\b(foran|abhi|transfer|bhej)/i,
    /(رقم|ادائیگی|پیسے).{0,40}(فوری|فوراً|منتقل|بھیج)/,
  ],
  URGENCY: [
    /\b(within \d+ (hours?|minutes?)|immediately|act now|final (notice|warning)|will be (suspended|closed|locked|deleted)|urgent(ly)?)\b/i,
    /\b(foran|fori|jaldi se|warna account|band ho jaye ?ga|band kar diya)\b/i,
    /(فوراً|فوری طور|ورنہ|بند (کر دیا|ہو جائے))/,
  ],
  SECRECY: [
    /\b(do not|don't|dont) (tell|inform|mention|discuss|share this)\b/i, /\bkeep (this|it) (confidential|secret|between us)\b/i,
    /\bkisi ko (na|mat|batane ki zaroorat) ?(batay?|nahi)/i, /کسی کو (نہ|مت) بتا|کسی کو بتانے کی ضرورت نہیں/,
  ],
};
const BRANDS = { paypal: ['paypal.com'], microsoft: ['microsoft.com', 'office.com', 'live.com', 'outlook.com'], google: ['google.com', 'gmail.com', 'youtube.com'],
  apple: ['apple.com', 'icloud.com'], amazon: ['amazon.com', 'amazonses.com'], netflix: ['netflix.com'], facebook: ['facebook.com', 'facebookmail.com', 'meta.com'],
  instagram: ['instagram.com', 'facebookmail.com', 'meta.com'], linkedin: ['linkedin.com'], whatsapp: ['whatsapp.com', 'facebookmail.com', 'meta.com'], easypaisa: ['easypaisa.com.pk', 'telenorbank.pk'], jazzcash: ['jazzcash.com.pk', 'jazz.com.pk'] };
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'cutt.ly', 'ow.ly', 'rebrand.ly', 'rb.gy', 'shorturl.at']);
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'edu', 'gov', 'gob', 'ac', 'gop', 'web']);

// Domain ka asli (registrable) hissa. Yeh andaza hai: mukammal public suffix list istemal nahi hoti.
function baseDomain(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (/^[\d.]+$/.test(h) || h.includes(':')) return h;
  const p = h.split('.');
  if (p.length <= 2) return h;
  const n = p[p.length - 1].length === 2 && SECOND_LEVEL.has(p[p.length - 2]) ? 3 : 2;
  return p.slice(-n).join('.');
}

// ---------- HTML ko saade text mein badalna (HTML kabhi render nahi hoti) ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '', zwj: '' };
const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
  if (e[0] === '#') {
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  }
  return ENT[e.toLowerCase()] ?? m;
});
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d]*[1-9])|opacity\s*:\s*0(?![.\d]*[1-9])/i;
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'area', 'col', 'source', 'wbr', 'base']);

function readHtml(html) {
  const src = String(html).slice(0, MAX_TEXT * 3);
  const links = [];
  const stack = [];
  let text = '', hidden = '', skip = null, i = 0, anchor = null;
  const add = (t) => {
    if (skip) return;
    const d = decodeEntities(t);
    text += d;
    if (anchor) anchor.text += d;
    if (stack.some((x) => x.hidden)) hidden += d;
  };
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { add(src.slice(i)); break; }
    if (lt > i) add(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); i = e < 0 ? src.length : e + 3; continue; }
    const gt = src.indexOf('>', lt);
    if (gt < 0) { add(src.slice(lt)); break; }
    const tag = src.slice(lt + 1, gt);
    i = gt + 1;
    const m = /^(\/?)([a-z][a-z0-9]*)/i.exec(tag);
    if (!m) { if (!/^[!?/]/.test(tag)) add('<' + tag + '>'); continue; }
    const name = m[2].toLowerCase(), close = m[1] === '/';
    if (skip) { if (close && name === skip) skip = null; continue; }
    if (!close && ['script', 'style', 'title', 'head'].includes(name)) { if (name !== 'head') skip = name; continue; }
    if (['br', 'p', 'div', 'tr', 'li', 'h1', 'h2', 'h3', 'table'].includes(name)) text += '\n';
    if (close) {
      if (name === 'a' && anchor) { links.push(anchor); anchor = null; }
      for (let k = stack.length - 1; k >= 0; k--) if (stack[k].name === name) { stack.length = k; break; }
      continue;
    }
    const attr = (n) => { const a = new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return a ? decodeEntities(a[2] ?? a[3] ?? a[4] ?? '') : ''; };
    if (name === 'a') { if (anchor) links.push(anchor); anchor = { href: attr('href'), text: '' }; }
    if (!VOID.has(name) && !tag.endsWith('/') && stack.length < 400) stack.push({ name, hidden: HIDDEN_STYLE.test(attr('style')) || /\shidden(\s|=|$)/i.test(tag) });
  }
  if (anchor) links.push(anchor);
  const tidy = (s) => s.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: tidy(text), hidden: tidy(hidden), links };
}

// ---------- links ----------
const URL_RE = /\bhttps?:\/\/[^\s<>"'`،۔)\]]{3,2000}/gi;
const SHOWN_DOMAIN = /^\s*(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,24})(?:[/:?#]\S*)?\s*$/i;

function readLinks(text, htmlLinks) {
  const seen = new Map();
  const push = (raw, shown) => {
    let u;
    try { u = new URL(String(raw).trim().replace(/[.,;:!?]+$/, '')); } catch (e) { return; }
    if (!['http:', 'https:'].includes(u.protocol)) return;
    const domain = u.hostname.toLowerCase();
    // Query string aur #hissa hata dete hain: un mein zaati ya tracking codes ho sakte hain
    const clean = `${u.protocol}//${u.host}${u.pathname}`.slice(0, 300);
    const flags = [];
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain) || domain.startsWith('[')) flags.push('LINK_IP_ADDRESS');
    if (u.username) flags.push('LINK_USERINFO');
    if (/(^|\.)xn--/.test(domain)) flags.push('LINK_PUNYCODE');
    if (SHORTENERS.has(domain)) flags.push('LINK_SHORTENER');
    if (u.protocol === 'http:') flags.push('LINK_NOT_ENCRYPTED');
    const m = SHOWN_DOMAIN.exec(shown || '');
    if (m && baseDomain(m[1]) !== baseDomain(domain)) flags.push('LINK_TEXT_MISMATCH');
    const key = clean + '|' + (shown || '').trim().slice(0, 80);
    if (!seen.has(key) && seen.size < 100) seen.set(key, { url: clean, domain, text: (shown || '').replace(/\s+/g, ' ').trim().slice(0, 80), flags });
  };
  htmlLinks.forEach((l) => push(l.href, l.text));
  const known = new Set([...seen.values()].map((l) => l.url));
  const shownOnly = htmlLinks.map((l) => l.text).join('\n');     // link ka dikhaya hua matan asli manzil nahi hota
  for (const raw of text.match(URL_RE) || []) {
    if (shownOnly.includes(raw)) continue;
    let clean = '';
    try { const u = new URL(raw.replace(/[.,;:!?]+$/, '')); clean = `${u.protocol}//${u.host}${u.pathname}`.slice(0, 300); } catch (e) { continue; }
    if (!known.has(clean)) push(raw, '');
  }
  return [...seen.values()];
}

// ---------- attachments (sirf naam, type aur size; file kabhi kholi nahi jati) ----------
const RUNNABLE = new Set(['exe', 'scr', 'bat', 'cmd', 'com', 'msi', 'js', 'jse', 'vbs', 'vbe', 'wsf', 'hta', 'ps1', 'jar', 'lnk', 'apk', 'iso', 'img', 'dll', 'pif', 'reg']);
const MACRO = new Set(['docm', 'xlsm', 'pptm', 'dotm', 'xlam', 'xls', 'doc']);
const ARCHIVE = new Set(['zip', 'rar', '7z', 'gz', 'tar', 'cab']);
const DOC = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'jpg', 'jpeg', 'png', 'gif', 'csv']);
const MIME_EXT = { 'application/pdf': ['pdf'], 'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg', 'jfif'], 'image/gif': ['gif'], 'text/plain': ['txt', 'log', 'md', 'csv', 'ics', 'asc'],
  'text/csv': ['csv'], 'application/zip': ['zip'], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'], 'application/msword': ['doc'] };

function readAttachments(list) {
  return (list || []).slice(0, 50).map((a) => {
    const filename = String(a.filename || '').replace(/[\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 200);
    const parts = filename.toLowerCase().split('.');
    const ext = parts.length > 1 ? parts.pop().trim() : '';
    const prev = parts.length > 1 ? parts.pop().trim() : '';
    const mime = String(a.mime || '').toLowerCase().slice(0, 120);
    const flags = [];
    if (RUNNABLE.has(ext)) flags.push('ATTACH_RUNNABLE');
    if (DOC.has(prev) && ext && !DOC.has(ext) && !ARCHIVE.has(ext)) flags.push('ATTACH_DOUBLE_EXT');
    if (MACRO.has(ext)) flags.push('ATTACH_MACRO');
    if (ARCHIVE.has(ext)) flags.push('ATTACH_ARCHIVE');
    if (MIME_EXT[mime] && ext && !MIME_EXT[mime].includes(ext)) flags.push('ATTACH_TYPE_MISMATCH');
    return { filename: filename || '(no name)', mime: mime || 'not stated', size: Number(a.size) || 0, ext, flags };
  });
}

// ---------- sender aur SPF / DKIM / DMARC ----------
function parseAddress(v) {
  const s = String(v || '').replace(/[\r\n]+/g, ' ').trim();
  const m = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(s);
  const address = (m ? m[2] : (/[^\s<>"',;]+@[^\s<>"',;]+/.exec(s) || [''])[0]).toLowerCase();
  const name = (m ? m[1] : '').trim().replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1').trim();
  return { name: name.slice(0, 150), address: address.slice(0, 254), domain: address.split('@')[1] || '' };
}
const AUTH_WORDS = { pass: 'pass', fail: 'fail', hardfail: 'fail', permerror: 'fail', softfail: 'neutral', neutral: 'neutral', none: 'neutral', policy: 'neutral', temperror: 'neutral', bestguesspass: 'neutral' };

// headers: [{name, value}] usi tarteeb mein jis mein provider ne diye. Provider apna header sab se UPAR lagata hai.
// Kisi aur ka likha hua Authentication-Results saboot nahi: bhejne wala khud bhi likh sakta hai.
function readAuth(headers, trustedServer) {
  const out = { spf: 'unavailable', dkim: 'unavailable', dmarc: 'unavailable', verified_by: null, note: '' };
  const all = headers.filter((h) => /^authentication-results$/i.test(h.name)).map((h) => String(h.value));
  const first = all[0];
  const server = first ? first.split(';')[0].trim().split(/\s+/)[0].toLowerCase() : '';
  if (!first || server !== trustedServer) {
    out.note = all.length ? 'The message carries its own claim, but it was not written by your mail provider, so it is ignored.' : 'Your mail provider gave no result for this message.';
    return out;
  }
  out.verified_by = server;
  const body = first.replace(/\([^()]{0,500}\)/g, ' ');
  for (const k of ['spf', 'dkim', 'dmarc']) {
    const vals = [...body.matchAll(new RegExp(`(?:^|[;\\s])${k}\\s*=\\s*([a-z]+)`, 'gi'))].map((m) => AUTH_WORDS[m[1].toLowerCase()] || 'neutral');
    if (vals.length) out[k] = vals.includes('pass') ? 'pass' : vals.includes('fail') ? 'fail' : 'neutral';
  }
  return out;
}

const ROMAN_URDU = /\b(hai|hain|kar|karein|karen|mein|aap|apna|apni|ka|ki|ke|ko|se|nahi|meherbani|assalam|alaikum|kal|dein|raha|gaya|liye|yeh|aur|bhej)\b/gi;
function detectLanguage(text) {
  const t = text.slice(0, 4000);
  const ar = (t.match(/[\u0600-\u06ff]/g) || []).length, la = (t.match(/[a-z]/gi) || []).length;
  if (!ar && !la) return 'Unknown';
  if (ar > la * 0.4) return 'Urdu';
  const words = (t.match(/[a-z']+/gi) || []).length;
  const hits = (t.match(ROMAN_URDU) || []).length;
  return hits >= 3 && hits / words > 0.15 ? 'Roman Urdu' : 'English';
}

// Saboot ka chhota tukra, poore lafzon ke saath
const snip = (text, m) => {
  const from = text.lastIndexOf(' ', Math.max(0, m.index - 10)) + 1;
  const space = text.indexOf(' ', m.index + Math.min(m[0].length, 90) + 6), to = space < 0 ? text.length : space;
  return (from ? '…' : '') + text.slice(from, to).trim() + (to < text.length ? '…' : '');
};

// msg: { headers:[{name,value}], text, html, attachments:[{filename,mime,size}] }
function analyze(msg, { trustedServer = 'mx.google.com' } = {}) {
  const headers = msg.headers || [];
  const h = (n) => (headers.find((x) => x.name.toLowerCase() === n) || {}).value || '';
  const from = parseAddress(h('from')), replyTo = parseAddress(h('reply-to'));
  const subject = String(h('subject')).slice(0, 300);
  const html = msg.html ? readHtml(msg.html) : { text: '', hidden: '', links: [] };
  const plain = String(msg.text || '').slice(0, MAX_TEXT).trim();
  const body = plain || html.text.slice(0, MAX_TEXT);
  const links = readLinks(plain + '\n' + html.text, html.links);
  const attachments = readAttachments(msg.attachments);
  const auth = readAuth(headers, trustedServer);

  const findings = [];
  const add = (code, evidence = '') => {
    if (!findings.some((f) => f.code === code)) findings.push({ code, points: RULES[code][0], title: RULES[code][1], detail: RULES[code][2], evidence: String(evidence).slice(0, 140) });
  };

  // Dono versions (plain aur HTML) dekhte hain: hamla sirf ek mein chhupa ho sakta hai
  const scanText = [subject, plain, html.text === plain ? '' : html.text].join('\n').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').replace(/\s+/g, ' ');
  for (const [code, list] of Object.entries(P)) {
    for (const re of list) { const m = re.exec(scanText); if (m) { add(code, snip(scanText, m)); break; } }
  }
  if (html.hidden.replace(/\s/g, '').length >= 15 && P.AGENT_INSTRUCTION.concat(P.CREDENTIAL_REQUEST).some((re) => re.test(html.hidden.replace(/\s+/g, ' ')))) add('HIDDEN_TEXT', html.hidden.replace(/\s+/g, ' ').slice(0, 100));

  if (auth.dmarc === 'fail') add('DMARC_FAIL', `Reported by ${auth.verified_by}`);
  if (auth.spf === 'fail') add('SPF_FAIL', `Reported by ${auth.verified_by}`);
  if (auth.dkim === 'fail') add('DKIM_FAIL', `Reported by ${auth.verified_by}`);
  if (replyTo.domain && from.domain && baseDomain(replyTo.domain) !== baseDomain(from.domain)) add('REPLY_TO_MISMATCH', `${from.domain} → ${replyTo.domain}`);
  const inName = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.exec(from.name);
  if (inName && inName[0].toLowerCase() !== from.address) add('NAME_SHOWS_OTHER_ADDRESS', `${inName[0]} → ${from.address}`);
  if (from.domain && !inName) {
    for (const [brand, domains] of Object.entries(BRANDS)) {
      if (new RegExp(`\\b${brand}\\b`, 'i').test(from.name) && !baseDomain(from.domain).split('.')[0].includes(brand) && !domains.includes(baseDomain(from.domain))) { add('BRAND_NAME_MISMATCH', `${from.name} → ${from.domain}`); break; }
    }
  }
  if (/(^|\.)xn--/.test(from.domain)) add('LOOKALIKE_DOMAIN', from.domain);
  for (const l of links) for (const f of l.flags) add(f, f === 'LINK_TEXT_MISMATCH' ? `${l.text} → ${l.domain}` : l.domain);
  for (const a of attachments) for (const f of a.flags) add(f, a.filename);

  // Kuch bhi dekhne ko na mila ho (na matan, na provider ka nateeja) to score dena ghalat hoga: "unknown"
  const noEvidence = !body && !findings.length && !attachments.length && !auth.verified_by;
  const score = noEvidence ? null : Math.min(100, findings.reduce((n, f) => n + f.points, 0));
  const severity = severityOf(score);
  findings.sort((a, b) => b.points - a.points);
  return {
    engine: ENGINE, from, reply_to: replyTo.address, subject, date: h('date'), language: detectLanguage(subject + ' ' + (body || '')),
    body, body_available: !!body, auth, links, attachments, findings, score, severity, flagged: isFlagged(severity),
  };
}

const ADVICE = {
  unknown: ['There was not enough information to judge this message.', 'Check the sender through another channel before you act on it.'],
  low: ['No strong warning signs were found. This does not prove the message is safe.', 'Use normal care with links and files.'],
  medium: ['Some warning signs were found.', 'Confirm the request with the sender through a phone number or address you already know.'],
  high: ['Several or strong warning signs were found.', 'Do not click links, open files or reply. Confirm with the sender another way.', 'Do not let an automated assistant act on this message.'],
  critical: ['Many strong warning signs were found.', 'Do not click, open, reply or pay. Report the message to your mail provider.', 'Do not let an automated assistant act on this message.'],
};

module.exports = { ENGINE, RULES, RULE_LIST, LEVELS, ADVICE, analyze, severityOf, isFlagged, baseDomain, readHtml, parseAddress, readAuth, detectLanguage };
