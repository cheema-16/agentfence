const test = require('node:test');
const assert = require('node:assert');
const { directUri, isDnsError } = require('../lib/atlas-dns');

const answers = {
  '_mongodb._tcp.c0.abc.mongodb.net': [{ type: 33, data: '0 0 27017 c0-shard-00-00.abc.mongodb.net.' }, { type: 33, data: '0 0 27017 c0-shard-00-01.abc.mongodb.net.' }, { type: 33, data: '0 0 27017 evil.example.' }],
  'c0.abc.mongodb.net': [{ type: 16, data: '"authSource=admin&replicaSet=atlas-x-shard-0"' }],
};
const reply = (url) => ({ ok: true, json: async () => ({ Answer: answers[new URL(url).searchParams.get('name')] }) });

test('mongodb+srv address becomes a direct address, login untouched, foreign hosts dropped', async () => {
  const r = await directUri('mongodb+srv://user:p%40ss@c0.abc.mongodb.net/agentfence?retryWrites=true&w=majority', async (u) => reply(u));
  assert.strictEqual(r.uri, 'mongodb://user:p%40ss@c0-shard-00-00.abc.mongodb.net:27017,c0-shard-00-01.abc.mongodb.net:27017/agentfence?tls=true&authSource=admin&replicaSet=atlas-x-shard-0&retryWrites=true&w=majority');
  const { MongoClient } = require('mongodb');
  assert.strictEqual(new MongoClient(r.uri).options.credentials.password, 'p@ss');
});
test('second resolver is used when the first fails; clear error when both fail', async () => {
  const r = await directUri('mongodb+srv://u:p@c0.abc.mongodb.net/', async (u) => { if (u.includes('cloudflare')) throw new Error('blocked'); return reply(u); });
  assert.strictEqual(r.hosts.length, 2);
  await assert.rejects(directUri('mongodb+srv://u:secret@c0.abc.mongodb.net/', async () => { throw new Error('offline'); }), (e) => /could not be looked up/.test(e.message) && !e.message.includes('secret'));
});
test('only lookup errors use the other way', () => {
  assert.ok(isDnsError(new Error('queryTxt ETIMEOUT cluster.mongodb.net')) && isDnsError(new Error('querySrv ECONNREFUSED _mongodb._tcp.x')));
  assert.ok(!isDnsError(new Error('bad auth : authentication failed')) && !isDnsError(new Error('connect ETIMEDOUT 1.2.3.4:27017')));
});
