// Nomi delle classi. La scheda salva la chiave inglese (quella di json/classes.json), a schermo va il nome italiano.
import { foldText } from './actionLink.js';

export const CLASS_NAMES = {
  Barbarian: 'Barbaro', Bard: 'Bardo', Cleric: 'Chierico', Druid: 'Druido', Fighter: 'Guerriero', Rogue: 'Ladro',
  Wizard: 'Mago', Monk: 'Monaco', Paladin: 'Paladino', Ranger: 'Ranger', Sorcerer: 'Stregone', Warlock: 'Warlock',
};
const KEYS = new Map(Object.entries(CLASS_NAMES).flatMap(([key, name]) => [[foldText(key), key], [foldText(name), key]]));

// Una classe che non è tra queste resta com'è scritta
export const className = (key) => (Object.hasOwn(CLASS_NAMES, key ?? '') ? CLASS_NAMES[key] : String(key ?? '').trim());

// "Barbaro", "barbarian", "Ladra" → chiave; null se non è una di queste classi
export function classKey(text) {
  const t = foldText(text);
  return KEYS.get(t) ?? KEYS.get(t.replace(/a$/, 'o')) ?? null;
}

// Dado vita della classe, per una scheda su cui non è scritto (lo stesso di json/classes.json: test/levelUp.html); null se non è una di queste
const HIT_DICE = { Barbarian: 'd12', Fighter: 'd10', Paladin: 'd10', Ranger: 'd10', Sorcerer: 'd6', Wizard: 'd6' };
export const hitDie = (cls) => { const key = classKey(cls); return key && (HIT_DICE[key] ?? 'd8'); };
