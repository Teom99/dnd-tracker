// Condizioni (pure): nomi ufficiali italiani, colore, che cosa fanno (regole 2024), livelli di indebolimento.
// Sul combattente: combatants/{id}/conditions = { nome: true } (Indebolimento: il livello, 1-6).
// Il testo è riscritto dalle regole dell'SRD 5.2.1 (CC-BY-4.0); il soggetto è sempre "la creatura".
export const EXHAUSTION = 'Indebolimento';
export const MAX_EXHAUSTION = 6;
export const CONCENTRATING = 'Concentrato';

export const CONDITIONS = [
  { name: 'Accecato',       color: '#6b7280', text: 'Non vede: fallisce le prove che richiedono la vista. Attacca con svantaggio, chi l\'attacca ha vantaggio.' },
  { name: 'Affascinato',    color: '#ec4899', text: 'Non può attaccare chi l\'ha affascinata né bersagliarlo con capacità o magie dannose. Chi l\'ha affascinata ha vantaggio alle prove per interagire con lei.' },
  { name: 'Afferrato',      color: '#b45309', text: 'Velocità 0. Svantaggio agli attacchi contro chiunque non sia chi l\'afferra, che può trascinarla con sé (ogni metro ne costa uno in più). Per liberarsi: un\'azione e una prova di Atletica o Acrobazia contro la CD della presa.' },
  { name: 'Assordato',      color: '#6b7280', text: 'Non sente: fallisce le prove che richiedono l\'udito.' },
  { name: 'Avvelenato',     color: 'var(--c-heading)', text: 'Svantaggio agli attacchi e alle prove di caratteristica.' },
  { name: 'Incapacitato',   color: '#d97706', text: 'Niente azioni, azioni bonus né reazioni. Non può parlare, la sua concentrazione finisce e tira l\'iniziativa con svantaggio.' },
  { name: EXHAUSTION,       color: '#dc2626', levels: MAX_EXHAUSTION, text: 'Da 1 a 6 livelli. Ogni livello toglie 2 a tutti i tiri di d20 (attacchi, prove, tiri salvezza) e 1,5 m alla velocità. Un riposo lungo toglie un livello; al sesto si muore.' },
  { name: 'Invisibile',     color: '#0891b2', text: 'Evita gli effetti che richiedono di vederla. Attacca con vantaggio, chi l\'attacca ha svantaggio, e tira l\'iniziativa con vantaggio.' },
  { name: 'Paralizzato',    color: 'var(--c-heading)', text: 'Incapacitata, velocità 0. Fallisce i tiri salvezza su Forza e Destrezza. Chi l\'attacca ha vantaggio, e un colpo da non più di 1,5 m è un critico.' },
  { name: 'Pietrificato',   color: 'var(--c-heading)', text: 'È di pietra: incapacitata, velocità 0. Fallisce i tiri salvezza su Forza e Destrezza e chi l\'attacca ha vantaggio, ma ha resistenza a tutti i danni ed è immune al veleno.' },
  { name: 'Privo di sensi', color: '#7c6ff0', text: 'Incapacitata, prona, velocità 0: lascia cadere ciò che impugna e non sa cosa le accade intorno. Fallisce i tiri salvezza su Forza e Destrezza. Chi l\'attacca ha vantaggio, e un colpo da non più di 1,5 m è un critico.' },
  { name: 'Prono',          color: '#9ca3af', text: 'Può solo strisciare, o spendere metà della velocità per rialzarsi. Attacca con svantaggio. Chi l\'attacca ha vantaggio da non più di 1,5 m, svantaggio da più lontano.' },
  { name: 'Spaventato',     color: '#dc2626', text: 'Svantaggio agli attacchi e alle prove finché vede ciò che la spaventa, e non può avvicinarglisi di sua volontà.' },
  { name: 'Stordito',       color: '#d97706', text: 'Incapacitata. Fallisce i tiri salvezza su Forza e Destrezza, e chi l\'attacca ha vantaggio.' },
  { name: 'Trattenuto',     color: '#ea580c', text: 'Velocità 0. Attacca con svantaggio, chi l\'attacca ha vantaggio, e ha svantaggio ai tiri salvezza su Destrezza.' },
  // Non sono condizioni del manuale, ma al tavolo servono
  { name: 'Nascosto',       color: '#0891b2', text: 'Vale come Invisibile finché qualcuno non la trova (Percezione contro la sua prova di Furtività), oppure attacca o fa rumore.' },
  { name: CONCENTRATING,    color: '#e484ff', text: 'Mantiene un incantesimo. Se subisce danni fa un tiro salvezza su Costituzione: CD 10 o metà dei danni, la più alta (massimo 30). La concentrazione finisce anche se è incapacitata.' },
];

// Nomi usati prima di quelli ufficiali: restano nelle sessioni e nei diari già scritti
const OLD_NAMES = { Bloccato: 'Trattenuto', Esausto: EXHAUSTION, Assordata: 'Assordato' };
const BY_NAME = new Map(CONDITIONS.map(c => [c.name, c]));
const newName = (n) => (Object.hasOwn(OLD_NAMES, n) ? OLD_NAMES[n] : n);

export const findCondition = (name) => BY_NAME.get(newName(name)) ?? null;

// Con queste addosso si è incapacitati: niente azioni né reazioni, e la concentrazione finisce
export const INCAPACITATING = new Set(['Incapacitato', 'Paralizzato', 'Pietrificato', 'Privo di sensi', 'Stordito']);

const levelIn = (name, v) => (v ? (findCondition(name)?.levels ? Math.max(1, Math.min(MAX_EXHAUSTION, Math.floor(Number(v)) || 1)) : 1) : 0);

// Condizioni attive: [{ name, level, label, color, text }]. Un nome sconosciuto resta (chi lo stampa lo escapa).
export function activeConditions(raw) {
  const out = new Map();
  for (const [key, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    const name = newName(key), level = levelIn(name, v);
    if (level) out.set(name, Math.max(level, out.get(name) ?? 0));
  }
  return [...out].map(([name, level]) => {
    const c = findCondition(name);
    return { name, level, label: c?.levels ? `${name} ${level}` : name, color: c?.color ?? 'var(--c-mute)', text: c?.text ?? '' };
  });
}

// Quanto ci si può muovere: { speed (metri), crawl: si striscia, stuck: la condizione che ferma, o null }
const HOLD = new Set(['Afferrato', 'Trattenuto', 'Paralizzato', 'Pietrificato', 'Privo di sensi']);
export function moveOf(c) {
  const on = activeConditions(c?.conditions);
  const stuck = on.find(x => HOLD.has(x.name))?.name ?? null;
  const base = Number(c?.speed) > 0 ? Number(c.speed) : 9;   // velocità dalla scheda, 9 m se manca
  return { speed: stuck ? 0 : Math.max(0, base - 1.5 * (on.find(x => x.name === EXHAUSTION)?.level ?? 0)), crawl: on.some(x => x.name === 'Prono'), stuck };
}

export const conditionLevel = (raw, name) => activeConditions(raw).find(c => c.name === name)?.level ?? 0;

// La condizione al livello dato (0 = tolta), senza toccare le altre; il nome di prima, se c'è, sparisce
export function withCondition(raw, name, level) {
  const next = Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([k]) => newName(k) !== name));
  const n = levelIn(name, level);
  if (n) next[name] = findCondition(name)?.levels ? n : true;
  return next;
}

// Riposo lungo: un livello di indebolimento in meno (null = non cambia niente)
export function restConditions(raw) {
  const level = conditionLevel(raw, EXHAUSTION);
  return level ? withCondition(raw, EXHAUSTION, level - 1) : null;
}
