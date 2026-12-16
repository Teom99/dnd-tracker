// Incontri preparati: salva creature e mappa correnti, ricaricali in qualunque sessione (solo master).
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
const store = () => new EncounterStore(state.db, state.session.currentUid);

export async function saveCurrentEncounter() {
  if (!state.session?.isMaster || !state.snapshot) return;
  if (!captureEncounter(state.snapshot, '', Date.now())) { showNotification('Niente da salvare: aggiungi creature o disegna la mappa.'); return; }
  try {
    const s = store(), n = (await s.list()).length;
    if (n >= ENCOUNTER_LIMITS.encounters) { showNotification(`Al massimo ${ENCOUNTER_LIMITS.encounters} incontri: eliminane uno.`); return; }
    const title = await askText({ title: 'Salva incontro', label: 'Titolo', value: `Incontro ${n + 1}`, maxLength: ENCOUNTER_LIMITS.title, confirmLabel: 'Salva' });
    if (!title) return;
    const { encounter, truncated } = captureEncounter(state.snapshot, title, Date.now());
    await s.save(encounter);
    showNotification(`Incontro «${title}» salvato` + (truncated ? `: solo le prime ${ENCOUNTER_LIMITS.creatures} creature.` : '.'));
  } catch (err) { fail(err, 'Salvataggio non riuscito.'); }
}

async function loadEncounter(enc) {
  const code = state.session.code;
  let replaceMap = false;
  if (enc.map) {
    const c = await askChoice({ title: 'Carica la mappa?', text: 'L\'incontro ha una mappa salvata.', primaryLabel: 'Sostituisci la mappa', secondaryLabel: 'Tieni la mappa attuale' });
    if (!c) return;
    replaceMap = c === 'primary';
  }
  try { await loadMonsterData(); } catch { /* senza dati i mostri tengono l'iniziativa salvata */ }
  const { updates, placed, total } = loadUpdates(enc, state.snapshot, {
    replaceMap, newKey: () => push(ref(state.db, `sessions/${code}/combatants`)).key, ownerUid: state.myUid, monsterByKey,
  });
  await update(ref(state.db, `sessions/${code}`), updates);
  try { await state.session.addLogEvent(`Il master ha caricato l'incontro «${enc.title}» (${total} creature)`, 'info'); } catch { /* il diario non annulla il caricamento */ }
  showNotification(placed < total ? `Incontro caricato: ${total - placed} creature fuori mappa.` : 'Incontro caricato.');
}

export async function openEncounterPicker() {
  if (!state.session?.isMaster) return;
  for (;;) {
    let list = null, error = null;
    try { list = await store().list(); } catch (err) { error = isPermissionError(err) ? RULE_MSG : 'Impossibile leggere gli incontri.'; }
    const r = await openSheet({
      title: 'Incontri preparati',
      text: error || (list.length ? '' : 'Nessun incontro: usa «Salva incontro» nel menu per salvare quello attuale.'),
      content: list?.length ? (done) => {
        const box = document.createElement('div');
        for (const e of list) {
          const row = document.createElement('div');
          row.className = 'plot-pick';
          const t = document.createElement('span'); t.className = 'lib-name'; t.textContent = e.title;
          const m = document.createElement('span'); m.className = 'lib-meta';
          m.textContent = [encounterSummary(e), lastSeenLabel(e.updatedAt)].filter(Boolean).join(' · ');
          row.append(t, m);
          for (const [id, label] of [['load', 'Carica'], ['rename', 'Rinomina'], ['delete', 'Elimina']]) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'btn btn--ghost btn--sm'; b.textContent = label;
            b.addEventListener('click', () => done(id, e.id));
            row.append(b);
          }
          box.append(row);
        }
        return box;
      } : null,
      buttons: [{ id: 'no', label: 'Chiudi', kind: 'plain' }],
    });
    const enc = list?.find((e) => e.id === r?.value);
    if (!enc) return;
    try {
      if (r.id === 'load') { await loadEncounter(enc); return; }
      if (r.id === 'rename') {
        const t = await askText({ title: 'Rinomina l\'incontro', label: 'Titolo', value: enc.title, maxLength: ENCOUNTER_LIMITS.title, confirmLabel: 'Rinomina' });
        if (t && t !== enc.title) await store().rename(enc.id, t);
      } else if (r.id === 'delete' && await askConfirm({ title: `Eliminare «${enc.title}»?`, text: 'L\'incontro salvato sarà perso.', confirmLabel: 'Elimina', danger: true })) {
        await store().remove(enc.id);
      }
    } catch (err) { fail(err, 'Operazione non riuscita.'); return; }
  }
}
