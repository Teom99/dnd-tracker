// Prova delle regole del database (database.rules.json) sugli emulatori: mai sul progetto vero.
//   firebase emulators:start --only auth,database --project demo-dnd     (serve Java)
//   node test/rules.mjs
import { readFileSync } from 'node:fs';

const DB = 'http://127.0.0.1:9000', AUTH = 'http://127.0.0.1:9099', NS = 'demo-dnd-default-rtdb';
const owner = { Authorization: 'Bearer owner' };
const call = async (method, path, value, headers = {}, token = '') => {
  const r = await fetch(`${DB}/${path}.json?ns=${NS}${token ? `&auth=${token}` : ''}`, { method, headers, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
  return r.ok;
};
const person = async () => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' });
  const { idToken, localId } = await r.json();
  return { uid: localId, get: (p) => call('GET', p, undefined, {}, idToken), put: (p, v) => call('PUT', p, v, {}, idToken), patch: (p, v) => call('PATCH', p, v, {}, idToken), del: (p) => call('DELETE', p, undefined, {}, idToken) };
};
const guest = { get: (p) => call('GET', p), put: (p, v) => call('PUT', p, v) };

let fails = 0, n = 0;
const ok = async (label, promise, want) => { n++; const got = await promise; if (got !== want) { fails++; console.log(`  FAIL: ${label} (atteso ${want ? 'sì' : 'no'})`); } };
const can = (label, p) => ok(label, p, true), cannot = (label, p) => ok(label, p, false);

const set = await fetch(`${DB}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: owner, body: readFileSync(new URL('../database.rules.json', import.meta.url)) });
if (!set.ok) { console.log('regole non valide:', await set.text()); process.exit(1); }

const [M, G, X] = await Promise.all([person(), person(), person()]);
const C = 'T' + Date.now().toString(36).slice(-5).toUpperCase(), S = `sessions/${C}`, P = `presence/${C}`;
const fresh = { masterUid: M.uid, round: 1, progressionMode: 'xp', shipEnabled: false, ship: { hp: 200 } };

// Sessione
await cannot('elenco delle sessioni', M.get('sessions'));
await cannot('creare senza accesso', guest.put(S, fresh));
await cannot('creare a nome di un altro', G.put(S, fresh));
await cannot('scrivere in una sessione che non esiste (resterebbe un guscio senza master)', G.patch(S, { round: 2 }));
await can('il master crea', M.put(S, fresh));
await can('chi ha il codice legge', guest.get(S));
await can('un giocatore entra', G.patch(S, { 'combatants/c1': { name: 'Lia', ownerUid: G.uid, initiative: 3 }, 'grid/c1': { col: 1, row: 1 } }));
await can('un giocatore passa il turno (riscrive tutta la sessione)', G.put(S, { ...fresh, round: 2, currentTurnId: 'c1', combatants: { c1: { name: 'Lia', ownerUid: G.uid } } }));
await cannot('diventare master', G.put(`${S}/masterUid`, G.uid));
await cannot('diventare master riscrivendo la sessione', G.put(S, { ...fresh, masterUid: G.uid }));
await cannot('togliere il master', G.del(`${S}/masterUid`));
await cannot('un giocatore cancella la partita', G.del(S));
await cannot('scrivere senza accesso', guest.put(`${S}/round`, 9));

// Presenza: cursori, note in modifica, scena
await can('il mio cursore', G.put(`${P}/cursors/${G.uid}`, { col: 1, row: 1, name: 'Lia', color: '#fff' }));
await cannot('il cursore di un altro', G.put(`${P}/cursors/${M.uid}`, { col: 1, row: 1 }));
await can('nota che sto modificando', G.put(`${P}/noteLocks/n1`, { uid: G.uid, name: 'Lia', color: '#fff' }));
await cannot('nota a nome di un altro', G.put(`${P}/noteLocks/n2`, { uid: M.uid, name: 'M' }));
await can('liberare una nota', M.del(`${P}/noteLocks/n1`));
await can('scena', G.put(`${P}/scene`, { id: '-Oabcdef', image: 'data:image/jpeg;base64,AAAA' }));
await cannot('scena senza immagine', G.put(`${P}/scene`, { id: '-Oabcdef' }));
await cannot('scena enorme', G.put(`${P}/scene`, { id: '-Oabcdef', image: 'x'.repeat(3000001) }));
await can('togliere la scena', M.del(`${P}/scene`));

// Dati personali
for (const node of ['characters', 'plotGraphs', 'userSessions']) {
  await can(`${node}: i miei`, G.put(`${node}/${G.uid}/a`, { name: 'x' }));
  await can(`${node}: li rileggo`, G.get(`${node}/${G.uid}`));
  await cannot(`${node}: quelli di un altro`, X.get(`${node}/${G.uid}`));
  await cannot(`${node}: scrivere in quelli di un altro`, X.put(`${node}/${G.uid}/a`, { name: 'y' }));
  await cannot(`${node}: senza accesso`, guest.get(`${node}/${G.uid}`));
  await cannot(`${node}: elenco di tutti`, M.get(node));
}

// Messaggi privati
const W = `whispers/${C}/${G.uid}`, msg = (from, text = 'ciao') => ({ fromUid: from, fromName: 'M', text, createdAt: { '.sv': 'timestamp' } });
await can('mandare un messaggio', M.put(`${W}/a`, msg(M.uid)));
await cannot('fingersi un altro', X.put(`${W}/b`, msg(M.uid)));
await cannot('messaggio vuoto', M.put(`${W}/c`, msg(M.uid, '')));
await cannot('messaggio troppo lungo', M.put(`${W}/d`, msg(M.uid, 'x'.repeat(501))));
await cannot('cambiare un messaggio mandato', M.put(`${W}/a`, msg(M.uid, 'altro')));
await cannot('leggere i messaggi di un altro', M.get(W));
await can('leggere i miei', G.get(W));
await can('cancellare i miei', G.del(`${W}/a`));
await cannot('scrivere fuori dai nodi previsti', M.put('altro', 1));

await can('il master cancella la partita', M.del(S));
for (const p of [S, P, `whispers/${C}`, ...['characters', 'plotGraphs', 'userSessions'].map((x) => `${x}/${G.uid}`)]) await call('DELETE', p, undefined, owner);
console.log(fails ? `✗ ${fails} falliti · ${n - fails} passati` : `✓ ${n} controlli sulle regole passati`);
process.exit(fails ? 1 : 0);
