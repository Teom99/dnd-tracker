// Incontri preparati: salva creature e mappa correnti, ricaricali in qualunque sessione (solo master).
import { revealFog } from './fog.js';
import { state } from '../utils/state.js';
import { askText, askChoice, askConfirm, openSheet } from '../ui/dialogs.js';
import { showNotification, showError } from '../ui/UI.js';
import { loadMonsterData, monsterByKey } from '../utils/monsterData.js';
import { isPermissionError, RULE_MSG } from '../data/PlotGraphStore.js';
import { EncounterStore } from '../data/EncounterStore.js';
import { captureEncounter, encounterSummary, loadUpdates, ENCOUNTER_LIMITS } from '../logic/encounters.js';
import { lastSeenLabel } from '../logic/homeView.js';
import { ref, update, push } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

const fail = (err, what) => showError(isPermissionError(err) ? RULE_MSG : err?.message || what);
// la sessione può finire durante un'attesa (uscita, altra sessione): ogni await è seguito da questo controllo
const gone = (code) => !state.snapshot || state.session.code !== code;
const store = () => new EncounterStore(state.db, state.session.currentUid);

export async function saveCurrentEncounter() {
  if (!state.session?.isMaster || !state.snapshot) return;
  const code = state.session.code;
  if (!captureEncounter(state.snapshot, '', Date.now())) { showNotification('Niente da salvare: aggiungi creature o disegna la mappa.'); return; }
  try {
    const s = store(), n = (await s.list()).length;
    if (gone(code)) return;
    if (n >= ENCOUNTER_LIMITS.encounters) { showNotification(`Al massimo ${ENCOUNTER_LIMITS.encounters} incontri: eliminane uno.`); return; }
    const title = await askText({ title: 'Salva incontro', label: 'Titolo', value: `Incontro ${n + 1}`, maxLength: ENCOUNTER_LIMITS.title, confirmLabel: 'Salva' });
    if (!title || gone(code)) return;
    const cap = captureEncounter(state.snapshot, title, Date.now());   // dallo snapshot di adesso: quello che si vede alla conferma
    if (!cap) { showNotification('Niente da salvare: aggiungi creature o disegna la mappa.'); return; }
    await s.save(cap.encounter);
    if (gone(code)) return;
    showNotification(`Incontro «${title}» salvato` + (cap.truncated ? `: solo le prime ${ENCOUNTER_LIMITS.creatures} creature.` : '.'));
  } catch (err) { if (!gone(code)) fail(err, 'Salvataggio non riuscito.'); }
}

async function loadEncounter(enc, code) {
  let replaceMap = false;
  if (enc.map) {
    const c = await askChoice({ title: 'Carica la mappa?', text: 'L\'incontro ha una mappa salvata.', primaryLabel: 'Sostituisci la mappa', secondaryLabel: 'Tieni la mappa attuale' });
    if (!c || gone(code)) return;
    replaceMap = c === 'primary';
  }
  try { await loadMonsterData(); } catch { /* senza dati i mostri tengono l'iniziativa salvata */ }
  if (gone(code)) return;
  const { updates, placed, total } = loadUpdates(enc, state.snapshot, {
    replaceMap, newKey: () => push(ref(state.db, `sessions/${code}/combatants`)).key, ownerUid: state.myUid, monsterByKey,
  });
  await update(ref(state.db, `sessions/${code}`), updates);
  if (gone(code)) return;
  revealFog();
  try { await state.session.addLogEvent(`Il master ha caricato ${state.snapshot?.fog?.on === true ? 'un incontro' : `l'incontro «${enc.title}»`} (${total} ${total === 1 ? 'creatura' : 'creature'})`, 'info'); } catch { /* il diario non annulla il caricamento */ }
  showNotification(placed < total ? `Incontro caricato: ${total - placed} ${total - placed === 1 ? 'creatura' : 'creature'} fuori mappa.` : 'Incontro caricato.');
}

export async function openEncounterPicker() {
  if (!state.session?.isMaster || !state.snapshot) return;
  const code = state.session.code;
  while (!gone(code)) {
    let list = null, error = null;
    try { list = await store().list(); } catch (err) { error = isPermissionError(err) ? RULE_MSG : 'Impossibile leggere gli incontri.'; }
    if (gone(code)) return;
    const r = await openSheet({
      title: 'Incontri preparati',
      text: error || (list.length ? '' : 'Nessun incontro: usa «Salva incontro» nel menu per salvare quello attuale.'),
      content: list?.length ? (done) => {
        const box = document.createElement('div');
        box.className = 'plot-pick';
        for (const e of list) {
          const row = document.createElement('div');
          row.className = 'plot-pick-item';
          const t = document.createElement('span'); t.className = 'lib-name'; t.textContent = e.title;
          const m = document.createElement('span'); m.className = 'lib-meta';
          m.textContent = [encounterSummary(e), lastSeenLabel(e.updatedAt)].filter(Boolean).join(' · ');
          row.append(t, m);
          const acts = document.createElement('div');
          acts.className = 'lib-actions';
          row.append(acts);
          for (const [id, label] of [['load', 'Carica'], ['rename', 'Rinomina'], ['delete', 'Elimina']]) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'btn btn--ghost btn--sm'; b.textContent = label;
            b.addEventListener('click', () => done(id, e.id));
            acts.append(b);
          }
          box.append(row);
        }
        return box;
      } : null,
      buttons: [{ id: 'no', label: 'Chiudi', kind: 'plain' }],
    });
    if (gone(code)) return;
    const enc = list?.find((e) => e.id === r?.value);
    if (!enc) return;
    try {
      if (r.id === 'load') { await loadEncounter(enc, code); return; }
      if (r.id === 'rename') {
        const t = await askText({ title: 'Rinomina l\'incontro', label: 'Titolo', value: enc.title, maxLength: ENCOUNTER_LIMITS.title, confirmLabel: 'Rinomina' });
        if (gone(code)) return;
        if (t && t !== enc.title) await store().rename(enc.id, t);
      } else if (r.id === 'delete' && await askConfirm({ title: `Eliminare «${enc.title}»?`, text: 'L\'incontro salvato sarà perso.', confirmLabel: 'Elimina', danger: true }) && !gone(code)) {
        await store().remove(enc.id);
      }
    } catch (err) { if (!gone(code)) fail(err, 'Operazione non riuscita.'); return; }
  }
}
