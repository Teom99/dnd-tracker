// Traiettoria: freccia da chi attacca a un bersaglio (un combattente o una cella)
// con la distanza in metri. Logica pura: cosa disegnare e quanto è lunga.
import { footprintOf, squareDistance } from './gridMath.js';

const isInt = (v) => Number.isInteger(v);

// Estremi in coordinate griglia con il lato del footprint, oppure null se la
// traiettoria non si può disegnare (attaccante o bersaglio rimosso o tolto
// dalla mappa, dato incompleto). Null = non si disegna e non genera errori.
export function trajectoryEndpoints(traj, gridPos, combatants) {
  if (!traj || !gridPos || !combatants) return null;
  const fromC = combatants[traj.fromId];
  const fromP = gridPos[traj.fromId];
  if (!fromC || !fromP || !isInt(fromP.col) || !isInt(fromP.row)) return null;
  const from = { col: fromP.col, row: fromP.row, n: footprintOf(fromC.size) };

  if (traj.toId != null) {
    const toC = combatants[traj.toId];
    const toP = gridPos[traj.toId];
    if (!toC || !toP || !isInt(toP.col) || !isInt(toP.row)) return null;
    return { from, to: { col: toP.col, row: toP.row, n: footprintOf(toC.size) } };
  }
  if (isInt(traj.toCol) && isInt(traj.toRow)) {
    return { from, to: { col: traj.toCol, row: traj.toRow, n: 1 } };
  }
  return null;
}

export function trajectoryDistance({ from, to }) {
  return squareDistance(from.col, from.row, from.n, to.col, to.row, to.n);
}

// Massimo di traiettorie per giocatore: oltre, si toglie la più vecchia.
export const MAX_TRAJECTORIES_PER_PLAYER = 6;

// Il proprietario si legge da ownerUid; le voci vecchie (chiave = uid) non l'hanno sempre.
export function trajectoryOwner(key, t) {
  return (t && t.ownerUid) || key;
}

// Chiavi delle traiettorie di un giocatore.
export function trajectoryKeysOf(trajectories, uid) {
  return Object.entries(trajectories || {})
    .filter(([k, t]) => trajectoryOwner(k, t) === uid)
    .map(([k]) => k);
}

// Chiave di una traiettoria dello stesso giocatore con stessa partenza e stesso bersaglio
// (stesso segnalino, o stessa casella), oppure null: tracciare due volte la stessa freccia
// non crea un doppione.
export function findSameTrajectory(trajectories, uid, data) {
  if (!data) return null;
  for (const [k, t] of Object.entries(trajectories || {})) {
    if (!t || trajectoryOwner(k, t) !== uid || t.fromId !== data.fromId) continue;
    if (data.toId != null) { if (t.toId === data.toId) return k; }
    else if (t.toId == null && t.toCol === data.toCol && t.toRow === data.toRow) return k;
  }
  return null;
}

// Chiavi da togliere prima di aggiungerne una nuova, perché il giocatore resti entro `max`
// (le più vecchie per prime; le voci senza createdAt valgono 0).
export function trajectoriesToDrop(trajectories, uid, max = MAX_TRAJECTORIES_PER_PLAYER) {
  const mine = trajectoryKeysOf(trajectories, uid)
    .map(k => [k, Number(trajectories[k]?.createdAt) || 0])
    .sort((a, b) => a[1] - b[1]);
  const excess = mine.length - (max - 1);
  return excess > 0 ? mine.slice(0, excess).map(([k]) => k) : [];
}

// Quali pulsanti di rimozione mostrare: "le mie" a chi ne ha almeno una; "tutte" al master
// non appena c'è almeno una traiettoria che non è sua (altrimenti non potrebbe toglierla).
export function trajectoryClearButtons(trajectories, myUid, isMaster) {
  const t = trajectories || {};
  const owners = Object.entries(t).map(([k, v]) => trajectoryOwner(k, v));
  return {
    mine: owners.some(o => o === myUid),
    all:  !!isMaster && owners.some(o => o !== myUid),
  };
}
