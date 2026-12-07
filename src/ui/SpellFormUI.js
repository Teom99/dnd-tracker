// Modulo "Aggiungi / Modifica incantesimo" del Libro e eliminazione degli incantesimi aggiunti.
// Vive dentro il pannello di dettaglio (il contenitore lo passa SpellBookUI). Nessun import da SpellBookUI:
// il libro lo comanda con renderForm/isDirty/discard e riceve gli esiti dai callback.
import { state } from '../utils/state.js';
import { icon } from './icons.js';
import { SCHOOLS, CLASSES, CAST_TYPES, levelLabel, formLang } from '../logic/spellBook.js';
import { askConfirm } from './dialogs.js';
import { allSpells } from '../utils/spellData.js';
import { SpellBookStore } from '../data/SpellBookStore.js';
import { pickIcon } from './IconPicker.js';
import { loadActionIcons, actionIconSvg } from '../utils/actionIcons.js';

const FT = {
  it: {
    back: 'Indietro', shareNote: 'Lo vedranno i giocatori di questa sessione.',
    fNew: 'Nuovo incantesimo', fEdit: 'Modifica incantesimo',
    fName: (l) => `Nome (${l})`, fNameOther: (l) => `Nome in ${l} (facoltativo)`, fLevel: 'Livello', fSchool: 'Scuola',
    fClasses: 'Classi', fCast: 'Tempo di lancio', fCastText: 'Tempo di lancio, a parole', fRange: 'Gittata', fComps: 'Componenti',
    fMat: 'Materiale', fDur: 'Durata', fDesc: 'Descrizione', fHigher: 'Ai livelli superiori (facoltativo)',
    fIcon: 'Icona nella barra azioni', iconPick: 'Scegli', iconClear: 'Togli', iconNone: 'Nessuna: la barra usa la scuola e le iniziali.',
    langName: { it: 'italiano', en: 'inglese' }, ritual: 'Rituale', concentration: 'Concentrazione',
    save: 'Salva', saving: 'Salvo…', cancel: 'Annulla', nameReq: 'Serve almeno il nome.',
    writeErr: 'Scrittura non riuscita. Riprova.', gone: 'Questo incantesimo è stato eliminato da un altro giocatore.',
    delTitle: 'Eliminare l\'incantesimo?', delText: 'Sparirà per tutti i giocatori della sessione.', delOk: 'Elimina',
  },
  en: {
    back: 'Back', shareNote: 'The players of this session will see it.',
    fNew: 'New spell', fEdit: 'Edit spell',
    fName: (l) => `Name (${l})`, fNameOther: (l) => `Name in ${l} (optional)`, fLevel: 'Level', fSchool: 'School',
    fClasses: 'Classes', fCast: 'Casting time', fCastText: 'Casting time, in words', fRange: 'Range', fComps: 'Components',
    fMat: 'Material', fDur: 'Duration', fDesc: 'Description', fHigher: 'At Higher Levels (optional)',
    fIcon: 'Action bar icon', iconPick: 'Choose', iconClear: 'Remove', iconNone: 'None: the bar uses the school and initials.',
    langName: { it: 'Italian', en: 'English' }, ritual: 'Ritual', concentration: 'Concentration',
    save: 'Save', saving: 'Saving…', cancel: 'Cancel', nameReq: 'A name is required.',
    writeErr: 'The write failed. Try again.', gone: 'This spell was deleted by another player.',
    delTitle: 'Delete the spell?', delText: 'It will disappear for all the players of the session.', delOk: 'Delete',
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (id) => document.getElementById(id);

// Gli incantesimi aggiunti vivono nella sessione: senza una sessione attiva non si aggiungono né si modificano.
export const inSession = () => !!(state.session?.code && state.snapshot);

// Chi firma un incantesimo: il proprio combattente, altrimenti la scheda, altrimenti il ruolo.
function authorName() {
  const snap = state.snapshot;
  const n = snap?.combatants?.[state.myCombatantId]?.name || state.sheetData?.characterName;
  if (typeof n === 'string' && n.trim()) return n.trim().slice(0, 80);
  return snap?.masterUid && snap.masterUid === state.myUid ? 'Master' : 'Giocatore';
}

// Modulo aperto: { id, lang, saving, initial, opts } (il testo vive nel DOM)
let _form = null;

export const isOpen = () => !!_form;
export const editingId = () => _form?.id ?? null;
// Chiude il modulo senza chiedere: chi chiama ha già deciso (vedi isDirty).
export function discard() { _form = null; }

// Valori correnti di tutti i campi: serve a sapere se c'è qualcosa da perdere.
function snapshot() {
  const fm = $('sb-form');
  if (!fm) return '';
  const vals = [...fm.querySelectorAll('input, select, textarea')].map((el) => (el.type === 'checkbox' ? el.checked : el.value));
  const cls = [...fm.querySelectorAll('[data-fc]')].map((b) => b.getAttribute('aria-pressed'));
  return JSON.stringify([vals, cls]);
}

// Modificato e non ancora salvato. Durante il salvataggio no: la scrittura è già partita.
export function isDirty() {
  return !!_form && !_form.saving && snapshot() !== _form.initial;
}

export function renderForm(container, { spell, lang: wanted, onSaved, onCancel, onLostSession } = {}) {
  const lang = formLang(spell, wanted), tt = FT[lang], o = lang === 'it' ? 'en' : 'it';
  _form = { id: spell ? spell.key.slice('custom_'.length) : null, lang, saving: false, initial: '', opts: { onSaved, onCancel, onLostSession } };
  const L = spell?.[lang] || {}, O = spell?.[o] || {};
  const fld = (id, label, body) => `<div class="field"><label for="${id}">${esc(label)}</label>${body}</div>`;
  const txt = (id, val, max = 120) => `<input class="input" type="text" id="${id}" name="${id}" maxlength="${max}" value="${esc(val || '')}" autocomplete="off">`;
  const sel = (id, opts, cur) => `<select class="select" id="${id}" name="${id}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const chk = (id, label, on) => `<label class="sb-check"><input type="checkbox" id="${id}" name="${id}"${on ? ' checked' : ''}><span>${esc(label)}</span></label>`;
  const cls = new Set(spell?.classes || []);
  container.innerHTML = `
    <button type="button" class="btn btn--sm sb-back" data-act="back">${icon('back', { size: 16 })}<span class="lbl">${esc(tt.back)}</span></button>
    <form class="sb-form" id="sb-form" novalidate aria-labelledby="sb-form-title">
      <h3 class="sb-dname" id="sb-form-title" tabindex="-1">${esc(spell ? tt.fEdit : tt.fNew)}</h3>
      <p class="sb-note">${icon('quill', { size: 15 })}<span>${esc(tt.shareNote)}</span></p>
      <div class="sb-grid2">
        ${fld('sf-name', tt.fName(tt.langName[lang]), txt('sf-name', L.name, 80))}
        ${fld('sf-name2', tt.fNameOther(tt.langName[o]), txt('sf-name2', O.name, 80))}
        ${fld('sf-level', tt.fLevel, sel('sf-level', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, levelLabel(n, lang)]), spell?.level ?? 0))}
        ${fld('sf-school', tt.fSchool, sel('sf-school', Object.keys(SCHOOLS).map((k) => [k, SCHOOLS[k][lang]]), spell?.school || 'evocation'))}
      </div>
      <div class="field"><span class="sb-flabel" id="sf-cls-l">${esc(tt.fClasses)}</span>
        <div class="sb-chips" role="group" aria-labelledby="sf-cls-l">${Object.keys(CLASSES).map((k) =>
          `<button type="button" class="sb-chip" data-fc="${k}" aria-pressed="${cls.has(k)}">${esc(CLASSES[k][lang])}</button>`).join('')}</div></div>
      <div class="sb-grid2">
        ${fld('sf-cast', tt.fCast, sel('sf-cast', Object.keys(CAST_TYPES).map((k) => [k, CAST_TYPES[k][lang]]), spell?.castType || 'action'))}
        ${fld('sf-casttext', tt.fCastText, txt('sf-casttext', L.castingTime))}
        ${fld('sf-range', tt.fRange, txt('sf-range', L.range))}
        ${fld('sf-dur', tt.fDur, txt('sf-dur', L.duration))}
      </div>
      <div class="sb-checks">
        ${chk('sf-ritual', tt.ritual, spell?.ritual)}${chk('sf-conc', tt.concentration, spell?.concentration)}
        <span class="sb-flabel">${esc(tt.fComps)}</span>
        ${chk('sf-v', 'V', spell?.components?.v)}${chk('sf-s', 'S', spell?.components?.s)}${chk('sf-m', 'M', spell?.components?.m)}
      </div>
      ${fld('sf-mat', tt.fMat, txt('sf-mat', L.material))}
      ${fld('sf-desc', tt.fDesc, `<textarea class="input" id="sf-desc" name="sf-desc" rows="8" maxlength="8000">${esc(L.desc || '')}</textarea>`)}
      <div class="field"><span class="sb-flabel">${esc(tt.fIcon)}</span>
        <input type="hidden" id="sf-icon" name="sf-icon" value="${esc(spell?.icon || '')}">
        <div class="sf-iconrow"><span id="sf-iconprev" class="bar-mark"></span><span id="sf-iconname"></span>
          <button type="button" class="btn btn--sm" data-act="icon-pick">${esc(tt.iconPick)}</button>
          <button type="button" class="btn btn--sm btn--ghost" data-act="icon-clear">${esc(tt.iconClear)}</button></div></div>
      ${fld('sf-higher', tt.fHigher, `<textarea class="input" id="sf-higher" name="sf-higher" rows="3" maxlength="8000">${esc(L.higher || '')}</textarea>`)}
      <p class="sb-formerr" id="sf-err" role="alert"></p>
      <div class="sb-formact">
        <button type="submit" class="btn btn--primary" id="sf-save">${esc(tt.save)}</button>
        <button type="button" class="btn" data-act="form-cancel">${esc(tt.cancel)}</button>
      </div>
    </form>`;
  const fm = $('sb-form');
  fm.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  fm.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.fc) b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    else if (b.dataset.act === 'form-cancel') _form?.opts.onCancel?.();
    else if (b.dataset.act === 'icon-pick') pickIcon({ current: $('sf-icon').value || null }).then((n) => { if (n && $('sf-icon')) { $('sf-icon').value = n; showIcon(tt); } });
    else if (b.dataset.act === 'icon-clear') { $('sf-icon').value = ''; showIcon(tt); }
  });
  showIcon(tt);
  loadActionIcons().then(() => showIcon(tt), () => {});
  _form.initial = snapshot();
  container.scrollTop = 0;
  $('sf-name').focus({ preventScroll: true });
}

function showIcon(tt) {
  const n = $('sf-icon')?.value || '';
  if (!$('sf-iconprev')) return;
  $('sf-iconprev').innerHTML = n ? actionIconSvg(n, { size: 28 }) : '';
  $('sf-iconname').textContent = n ? n.replace(/-/g, ' ') : tt.iconNone;
}

function setBusy(on) {
  if (!_form) return;
  _form.saving = on;
  const b = $('sf-save');
  if (b) { b.disabled = on; b.textContent = on ? FT[_form.lang].saving : FT[_form.lang].save; }
  $('sb-form')?.querySelectorAll('input, select, textarea, button[data-fc], [data-act="form-cancel"]').forEach((el) => { el.disabled = on; });
}

// Tutto ciò che il modulo non mostra (attacco, tiro salvezza, danni, testi dell'altra lingua) si conserva.
function payloadFrom(base) {
  const lang = _form.lang, o = lang === 'it' ? 'en' : 'it', g = (id) => $(id).value;
  const lg = { name: g('sf-name').trim(), castingTime: g('sf-casttext').trim(), range: g('sf-range').trim(), duration: g('sf-dur').trim(), material: g('sf-mat').trim(), desc: g('sf-desc').trim(), higher: g('sf-higher').trim() };
  const other = { name: '', castingTime: '', range: '', duration: '', material: '', desc: '', higher: '', ...(base?.[o] || {}), name: g('sf-name2').trim() };
  const p = {
    level: Number(g('sf-level')), school: g('sf-school'),
    classes: [...document.querySelectorAll('#sb-form [data-fc][aria-pressed="true"]')].map((b) => b.dataset.fc),
    castType: g('sf-cast'), ritual: $('sf-ritual').checked, concentration: $('sf-conc').checked,
    components: { v: $('sf-v').checked, s: $('sf-s').checked, m: $('sf-m').checked },
    [lang]: lg, [o]: other,
  };
  if (/^[a-z0-9-]{1,40}$/.test($('sf-icon').value)) p.icon = $('sf-icon').value;
  if (base) {
    p.attack = !!base.attack;
    if (base.save) p.save = base.save;
    if (base.damageTypes?.length) p.damageTypes = base.damageTypes;
  }
  return p;
}

async function submit() {
  const fm = _form;
  if (!fm || fm.saving) return;
  const err = $('sf-err'), tt = FT[fm.lang];
  // Basta il nome in una delle due lingue
  if (!$('sf-name').value.trim() && !$('sf-name2').value.trim()) { err.textContent = tt.nameReq; $('sf-name').focus(); return; }
  if (!inSession()) { fm.opts.onLostSession?.(); return; }
  const id = fm.id;
  // Modifica che arriva dopo l'eliminazione da parte di un altro giocatore: `set` lo farebbe rinascere
  if (id && !state.customSpells?.[id]) { err.textContent = tt.gone; return; }
  err.textContent = '';
  const base = id ? (allSpells() || []).find((x) => x.key === `custom_${id}`) : null;
  const raw = id ? state.customSpells[id] : {};
  const payload = payloadFrom(base);
  // `set` sostituisce il record: chi l'ha aggiunto non si perde nella modifica
  if (id) {
    if (typeof raw.createdByUid === 'string') payload.createdByUid = raw.createdByUid;
    if (typeof raw.createdByName === 'string') payload.createdByName = raw.createdByName;
  } else if (state.myUid) payload.createdByUid = state.myUid;
  setBusy(true);
  try {
    const newId = await new SpellBookStore(state.db, state.session.code).saveCustom(id, payload, authorName());
    if (newId == null) {   // eliminato da un altro giocatore mentre si modificava: la transazione non l'ha fatto rinascere
      if (_form === fm) { setBusy(false); $('sf-err').textContent = tt.gone; }
      return;
    }
    if (!state.customSpells?.[newId]) {   // l'eco locale di Firebase non è ancora arrivata: la anticipo
      state.customSpells = { ...state.customSpells, [newId]: { ...payload, createdByName: payload.createdByName ?? authorName(), updatedByName: authorName() } };
    }
    const still = _form === fm;   // se nel frattempo si è lasciato il modulo, non c'è nulla da selezionare
    if (still) _form = null;
    fm.opts.onSaved?.(newId, still);
  } catch (e) {
    console.error(e);
    if (_form !== fm) return;
    setBusy(false);
    $('sf-err').textContent = tt.writeErr;
  }
}

// Conferma ed elimina un incantesimo aggiunto. true se è stato eliminato; gli errori di scrittura risalgono.
export async function deleteCustomSpell(id, lang) {
  const tt = FT[lang] || FT.it;
  const ok = await askConfirm({ title: tt.delTitle, text: tt.delText, confirmLabel: tt.delOk, danger: true });
  if (!ok || !inSession()) return false;
  await new SpellBookStore(state.db, state.session.code).removeCustom(id);
  if (state.customSpells?.[id]) {   // l'eco locale non è ancora arrivata
    const { [id]: _gone, ...rest } = state.customSpells;
    state.customSpells = rest;
  }
  return true;
}
