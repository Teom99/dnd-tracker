// Aree incantesimo (template): più per giocatore, sessions/{code}/templates/{chiave}.
// Logica pura: elenco valido, proprietari, limite per giocatore, cosa si può rimuovere.
// Il vecchio nodo singolo sessions/{code}/template si mostra come un'area in più (chiave `legacy`).
import { validTemplate, fmtM } from './gridMath.js';

export const MAX_AREAS_PER_PLAYER = 4;
export const LEGACY_AREA_KEY = 'legacy';
export const AREA_LABEL = { circle: 'Cerchio', cone: 'Cono', line: 'Linea' };

// Aree valide dello snapshot, dalla più vecchia (le voci senza createdAt, e la legacy, valgono 0).
// Dati scritti da chiunque: quelle non valide si scartano in silenzio.
export function listAreas(snapshot) {
  const list = [];
  const legacy = snapshot?.template;
  if (validTemplate(legacy)) list.push({ key: LEGACY_AREA_KEY, area: legacy, legacy: true, at: 0 });
  const all = snapshot?.templates;
  if (all && typeof all === 'object') {
    for (const [key, area] of Object.entries(all)) {
      if (key === LEGACY_AREA_KEY || !validTemplate(area)) continue;
      list.push({ key, area, legacy: false, at: Number(area.createdAt) || 0 });
    }
  }
  list.sort((a, b) => a.at - b.at);
  return list.map(({ key, area, legacy }) => ({ key, area, legacy }));
}

export function areaOwner(item) {
  return (item && item.area && item.area.ownerUid) || null;
}

// Chiavi delle aree di un giocatore (dalla più vecchia)
export function areaKeysOf(list, uid) {
  return (list || []).filter(i => areaOwner(i) === uid).map(i => i.key);
}

// Chiavi da togliere prima di aggiungerne una, perché il giocatore resti entro `max`
export function areasToDrop(list, uid, max = MAX_AREAS_PER_PLAYER) {
  const mine = areaKeysOf(list, uid);
  const excess = mine.length - (max - 1);
  return excess > 0 ? mine.slice(0, excess) : [];
}

// Aree che chi guarda può togliere: il master tutte, gli altri le proprie
export function removableAreas(list, myUid, isMaster) {
  return (list || []).filter(i => isMaster || (!!myUid && areaOwner(i) === myUid));
}

// "Cerchio 6m": forma e misura
export function areaLabel(area) {
  return `${AREA_LABEL[area?.shape] || 'Area'} ${fmtM(area?.size)}`;
}

// Chi ha piazzato l'area: il nome del suo personaggio; senza personaggio è il master
export function areaAuthor(ownerUid, combatants) {
  if (!ownerUid) return '';
  const own = Object.values(combatants || {}).find(c => c && c.ownerUid === ownerUid && c.type === 'player');
  return own?.name || 'Master';
}
