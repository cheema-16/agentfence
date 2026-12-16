// Dashboard (app.js) aur report page (report.js) dono ke shared helpers

const $ = (id) => document.getElementById(id);

// HTML escape: email ka text attacker ka likha ho sakta hai, isliye kabhi seedha page mein nahi daalte
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Agar page server (port 3000) se nahi khula (jaise VS Code "Go Live" ya seedha file),
// to API ko seedha http://localhost:3000 par bhejo.
const SERVER_URL = 'http://localhost:3000';
// Online (Render wagaira) par ya port 3000 par: usi address se API. Sirf localhost ke dusre port
// (jaise Live Server :5500) se khola ho to API ko http://localhost:3000 par bhejo.
const onLocalhost = ['localhost', '127.0.0.1'].includes(location.hostname) || location.protocol === 'file:';
const API_BASE = onLocalhost && location.port !== '3000' ? SERVER_URL : '';

const HELP = 'Open the app at http://localhost:3000 and make sure the server is running (npm start).';

async function api(path, options) {
  let res;
  try {
    res = await fetch(API_BASE + path, options);
  } catch (e) {
    throw new Error('Cannot reach the AgentFence server. ' + HELP);
  }

  // Pehle text parhte hain, taake khaali ya HTML jawab par "Unexpected end of JSON" na aaye
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error(`The server sent an unexpected reply (HTTP ${res.status}). ${HELP}`);
    }
  }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (HTTP ${res.status}). ${HELP}`);
  if (data === null) throw new Error(`The server sent an empty reply (HTTP ${res.status}). ${HELP}`);
  return data;
}

// "100% (12/12)" ya "-" agar rate maujood nahi
const pctText = (rate, n, d) => (rate === null || rate === undefined ? '-' : `${rate}% (${n}/${d})`);
