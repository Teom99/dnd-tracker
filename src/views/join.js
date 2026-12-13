// Ingresso in sessione del giocatore (form "Entra" e tasto "Entra" della libreria): caricato al primo uso (lazy.js).
// _enterCombatView arriva come argomento: un modulo al primo uso non importa app.js.
import { state } from '../utils/state.js';
import { CharacterLibrary } from '../data/CharacterLibrary.js';
import { initCombatManagers } from './core.js';
import { initSheet } from './sheet.js';
import { saveUserSession } from './home.js';
import { askChoice } from '../ui/dialogs.js';

// Logica condivisa di ingresso in sessione: usata sia dal form "Entra nella
// sessione" (con eventuale personaggio scelto dal picker) sia dal tasto
// "Entra" diretto sotto ogni personaggio in libreria (dnd:join-with-character).
//
// _joinInProgress blocca chiamate concorrenti (es. doppio click su un tasto
// senza feedback immediato): due chiamate sovrapposte possono entrambe trovare
// lo stesso combattente esistente, aprire ciascuna il proprio confirm() (che
// blocca l'intero thread JS, quindi i due dialoghi si accodano invece di
// escludersi a vicenda), e finire per scrivere risultati incoerenti tra loro
// sullo stesso record — causa concreta di un personaggio corrotto in sessione.
let _joinInProgress = false;

export async function joinAsCharacter(code, name, charId, initiative = '0', { enterCombatView }) {
  if (_joinInProgress) return;
  _joinInProgress = true;
  try {
    await _doJoinSessionAsCharacter(code, name, charId, initiative, enterCombatView);
  } finally {
    _joinInProgress = false;
  }
}

async function _doJoinSessionAsCharacter(code, name, charId, initiative, _enterCombatView) {
  // join() sovrascrive il rientro automatico: se l'ingresso viene annullato si rimette com'era
  const prev = { code: localStorage.getItem('dnd_session_code'), combatant: localStorage.getItem('dnd_combatant_id') };
  state.myUid = await state.session.join(code);
  initCombatManagers(code);

  let createdCharId = null;   // scheda nuova creata da questa chiamata: se si annulla l'ingresso, si toglie
  if (!state.library && state.auth.currentUser) state.library = new CharacterLibrary(state.db, state.auth.currentUser.uid);
  if (!charId && state.library) {
    // Nessun personaggio scelto: se in libreria ce n'è uno con lo stesso nome si usa quello (con la sua scheda),
    // invece di crearne uno vuoto che lascerebbe il giocatore senza incantesimi e senza HP max
    try {
      const all = (await state.library.getAll()) || {};
      const key = String(name).trim().toLowerCase();
      const match = Object.entries(all).find(([, c]) => c?.type !== 'creature' && String(c?.name ?? '').trim().toLowerCase() === key);
      if (match) charId = match[0];
    } catch { /* libreria illeggibile: si crea una scheda nuova */ }
  }
  const chosenCharId = charId;   // scelto dall'utente (o trovato per nome): da preferire a quello salvato sul combattente
  if (!charId && state.library) charId = createdCharId = await state.library.create(name, 'player');

  const existing = await state.combatantManager.findByOwner(state.myUid);
  let savedCharName = name;
  if (existing) {
    const existingName = existing.name || 'il tuo personaggio';
    const choice = await askChoice({
      title: 'Sei già in questa sessione',
      text: `Sei già presente con il personaggio "${existingName}".`,
      primaryLabel: `Rientra con "${existingName}"`,
      secondaryLabel: `Sostituisci con "${name}"`,
    });
    if (choice === null) {
      if (createdCharId) { try { await state.library.delete(createdCharId); } catch { /* resta una scheda in più */ } }
      for (const [key, v] of [['dnd_session_code', prev.code], ['dnd_combatant_id', prev.combatant]]) {
        if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, v);
      }
      state.session.code = null;
      const cancelled = new Error('Ingresso annullato.');
      cancelled.cancelled = true;
      throw cancelled;
    }
    if (choice === 'primary') {
      state.myCombatantId = existing.id;
      if (createdCharId && existing.charId && existing.charId !== createdCharId) {
        // la scheda appena creata per questo ingresso resterebbe orfana in libreria
        try { await state.library.delete(createdCharId); } catch { /* resta una scheda in più */ }
      }
      savedCharName = existing.name || name;
      if (!existing.name) await state.combatantManager.setName(existing.id, name);
      if (chosenCharId && existing.charId !== chosenCharId) {
        // Si rientra col personaggio scelto: il combattente (che poteva non avere scheda, o averne una vuota) viene ricollegato
        await state.combatantManager.setCharId(existing.id, chosenCharId);
        charId = chosenCharId;
      } else {
        charId = existing.charId ?? charId;
      }
    } else {
      await state.combatantManager.remove(existing.id);
      state.myCombatantId = await state.combatantManager.add(name, initiative, null, 'player', state.myUid, charId);
    }
  } else {
    state.myCombatantId = await state.combatantManager.add(name, initiative, null, 'player', state.myUid, charId);
  }

  // Avviato solo ora che myCombatantId e charId sono definitivi: la primissima
  // sincronizzazione HP max/avatar/nome dalla scheda (dentro setupSheetListener,
  // condizionata su state.myCombatantId) deve trovarlo già valorizzato, altrimenti
  // viene scartata silenziosamente e il combattente resta bloccato ai placeholder
  // (hpMax 1, nessun avatar) finché la scheda non cambia di nuovo per altri motivi.
  initSheet(state.myUid, charId);

  state.selectedJoinCharId = null;
  localStorage.setItem('dnd_combatant_id', state.myCombatantId);
  await saveUserSession(state.myUid, code, state.myCombatantId, savedCharName, 'player', charId);
  state.lastKnownHp = null;
  state.seenLogIds  = null;
  _enterCombatView(code, false);
}
