// Cosa può vedere e modificare ciascun utente di ciascun combattente. Una
// sola fonte per la card (UI.renderCombatantList) e per la riga dell'iniziativa
// (GridUI.renderInitiativeList): prima le regole stavano dentro il renderer
// della card e un secondo renderer le avrebbe duplicate. Nessun accesso al DOM.

export function combatantView(c, myUid, masterUid, acMap = {}) {
  const isMaster   = myUid === masterUid;
  const isCreature = c.type === 'creature';
  const isPet      = c.type === 'pet';
  const isOwnCard  = myUid === c.ownerUid && c.type === 'player';
  const isOwnPet   = myUid === c.ownerUid && isPet;
  return {
    isMaster, isCreature, isPet, isOwnCard, isOwnPet,
    canEdit:      myUid === c.ownerUid || myUid === masterUid,
    // Le condizioni le cambia chiunque sia in sessione, su chiunque e in qualunque turno
    // (chi colpisce mette "Prono" al bersaglio): non serve essere proprietario né master
    canEditConditions: true,
    showFullHp:   isMaster || isOwnCard || !isCreature,
    showHint:     !isOwnCard && !isMaster && isCreature && !!c.showHealthHint,
    canEditMaxHp: isOwnCard || isOwnPet || (isMaster && (isCreature || isPet)),
    canEditAc:    isOwnPet || (isMaster && isCreature),
    // acMap = la CA delle schede, per proprietario: vale per i personaggi, non per le creature dello stesso master
    ac:           (c.type === 'player' ? acMap[c.ownerUid] : null) ?? c.armorClass ?? null,
    acVisible:    !isCreature || isMaster || (c.showAC === true),
  };
}

// Barra della vita con i PV temporanei: verde = vita attuale, azzurro = PV temporanei ancorati
// all'estremità destra. La scala è HP max, e si allarga solo se vita + temporanei la superano:
// così l'azzurro non copre mai la vita. Frazioni 0..1 della barra. Card, dock e iniziativa usano questo.
export function hpBarSegments(hpCurrent, hpMax, tempHp) {
  const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
  const hp = n(hpCurrent), max = n(hpMax), temp = n(tempHp);
  const scale = Math.max(max, hp + temp);
  if (scale <= 0) return { hp: 0, temp: 0 };
  return { hp: Math.min(1, hp / scale), temp: temp / scale };
}

// Accenno alla salute di una creatura per i giocatori: soglia minima esclusa → [chiave del colore, testo].
// Da metà vita in giù è "Sanguinante", il termine delle regole 2024 (alcune capacità dipendono da questo).
const HEALTH_HINTS = [
  [99.99, 'full', 'Nel pieno delle forze'],
  [75,    'good', 'Leggermente ferito'],
  [50,    'hurt', 'Ferito'],
  [25,    'bad',  'Sanguinante'],
  [0,     'critical', 'In fin di vita'],
];
const hintAt = (percent) => HEALTH_HINTS.find(([over]) => percent > over) ?? [0, 'ko', 'A terra'];
export const healthHintKey  = (percent) => hintAt(percent)[1];
export const healthHintText = (percent) => hintAt(percent)[2];
