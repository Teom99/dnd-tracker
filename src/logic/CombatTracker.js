import { safeCombatant } from '../utils/sanitize.js';

export class CombatTracker {
  constructor(session) {
    this._session = session;
  }

  // Trasforma l'oggetto Firebase {id: data} in array ordinato per iniziativa decrescente.
  sortedCombatants(combatantsObj) {
    if (!combatantsObj) return [];
    // safeCombatant: id nella forma delle push-key e campi numerici davvero numerici
    // (le rules permettono a chiunque di scrivere qui; questo array finisce in HTML)
    return Object.entries(combatantsObj)
      .map(([id, data]) => safeCombatant({ ...data, id }))
      .filter(Boolean)
      .sort((a, b) => b.initiative - a.initiative);
  }

  // Avanza al turno successivo in modo atomico (runTransaction).
  // I player KO restano nel turno per i tiri salvezza; le creature KO vengono saltate.
  // `expectedTurnId`: il turno che chi clicca vedeva. Se è già cambiato non si avanza (ritorna false).
  async nextTurn(combatants, expectedTurnId) {
    const active = combatants.filter(c => c.hpCurrent > 0 || c.type === 'player');
    const advanced = await this._session.nextTurnAtomic(active.map(c => c.id), expectedTurnId);
    if (!advanced) return false;
    // Le traiettorie durano un turno: si cancellano qui, da un'azione utente (mai dal listener)
    await this._session.clearAllTrajectories();
    return true;
  }

  // Speculare a nextTurn: le traiettorie erano del turno che si lascia, quindi si cancellano anche qui
  async prevTurn(combatants, expectedTurnId) {
    const active = combatants.filter(c => c.hpCurrent > 0 || c.type === 'player');
    const went = await this._session.prevTurnAtomic(active.map(c => c.id), expectedTurnId);
    if (!went) return false;
    await this._session.clearAllTrajectories();
    return true;
  }

  // Salto diretto a un combattente ("Il mio turno"): come gli altri cambi di turno, cancella le traiettorie
  async jumpTo(combatants, targetId, expectedTurnId) {
    const active = combatants.filter(c => c.hpCurrent > 0 || c.type === 'player');
    const went = await this._session.jumpTurnAtomic(active.map(c => c.id), targetId, expectedTurnId);
    if (!went) return false;
    await this._session.clearAllTrajectories();
    return true;
  }

  async reset() {
    await this._session.setRound(1);
    await this._session.setCurrentTurnId(null);
    await this._session.clearAllTrajectories();
  }
}
