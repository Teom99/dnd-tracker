// Costruzione (pura, nessun DOM) della barra azioni dalla scheda: gruppi base, armi, capacità,
// incantesimi, oggetti. Ogni voce porta già ciò che serve a mostrarla (`tip`) e a eseguirla (`act`).
import { actionOptions, attackNumbers, spellNumbers, slotChoices, normName, foldText, ROMAN } from './actionLink.js';
import { BASE_ACTIONS, OPPORTUNITY, findFeature, findItem, weaponIcon, effectDC } from './actionCatalog.js';
import { SCHOOLS } from './spellBook.js';
import { feetToMeters } from './bestiary.js';
import { effectDuration, EFFECT_NOTES } from './effects.js';
import { statUses, resourceNames } from './resources.js';

export const MOVE_AFTER = new Set(['srd-2024_misty-step', 'srd-2024_dimension-door']);
export const AREA_TO_TOOL = { sphere: 'circle', emanation: 'circle', cylinder: 'circle', cube: 'circle', cone: 'cone', line: 'line' };
// Correzioni alla regola automatica, chiave del libro → tipo (vedi tabella in test/actionBar.html)
export const SPELL_KIND_EXCEPTIONS = {
  // niente tiro per colpire né danni diretti (la regola vede "attack roll" nel testo) o evocazioni di muri/creature
  ...Object.fromEntries(
    'bless bane protection-from-evil-and-good sanctuary blur invisibility magic-weapon mirror-image mislead gaseous-form dream geas freedom-of-movement foresight dispel-evil-and-good contact-other-plane wind-wall guardian-of-faith conjure-animals conjure-woodland-beings faithful-hound fire-shield flame-blade flaming-sphere hex hunters-mark ensnaring-strike searing-smite shining-smite wall-of-fire wall-of-stone wall-of-ice wall-of-thorns blade-barrier prismatic-wall arcane-sword heat-metal bestow-curse irresistible-dance befuddlement wish'.split(' ').map(k => [`srd-2024_${k}`, 'utility'])),
  'srd-2024_heal': 'heal',
  // danni a un bersaglio che la regola scambia per cure ("regain Hit Points") o non vede (colpo automatico)
  ...Object.fromEntries(
    'chill-touch vampiric-touch magic-missile power-word-kill'.split(' ').map(k => [`srd-2024_${k}`, 'attack'])),
};

const heals = (r) => { const d = String(r?.en?.desc || ''); return /regain/i.test(d) && /hit points/i.test(d); };

export function spellKind(r) {
  if (SPELL_KIND_EXCEPTIONS[r?.key]) return SPELL_KIND_EXCEPTIONS[r.key];
  if (r?.area) return 'area';
  if (heals(r)) return 'heal';
  if (r?.attack || (r?.save && r?.damageTypes?.length)) return 'attack';
  return 'utility';
}

const KIND_ACT = { attack: 'target', heal: 'heal', area: 'area', utility: 'cast' };
const COST_LABEL = { action: 'Azione', bonus: 'Azione bonus', reaction: 'Reazione' };
const isCost = (t) => Object.prototype.hasOwnProperty.call(COST_LABEL, t);
const costOf = (t) => (isCost(t) ? t : null);
const get = (m, k) => (m instanceof Map ? m.get(k) : m?.[k]);
export const tip = (title, type, big = '', row = '', text = '') => ({ title, type, big, row, text });

function areaOf(r) {
  const { shape, feet } = r.area;
  const tool = AREA_TO_TOOL[shape];
  if (!tool) return null;
  return { tool, meters: feetToMeters(shape === 'cube' ? feet / 2 : feet) };
}

// Effetto che il clic può creare (null se istantaneo). onCaster: resta su chi lo lancia (gittata personale, area, capacità).
function effectOf(name, icon, school, durationText, concentration, onCaster, note = '') {
  const d = effectDuration(durationText);
  if (!d) return null;
  return { name, icon, school, concentration: !!concentration, durationText: durationText || '', turnsLeft: d.turnsLeft, note, onCaster };
}

function spellItem(o, ctx, sheet) {
  const key = ctx.spellKeyOf?.(o.name) ?? null;
  const r = key ? get(ctx.spellsByKey, key) : null;
  const lv = o.level;
  const it = r?.it?.name ? r.it : (r?.en || {});
  const kind = r ? spellKind(r) : 'attack';   // fuori libro: si sceglie un bersaglio
  const act = { type: KIND_ACT[kind], name: o.name };
  if (lv > 0) act.slotLevel = lv;
  let detail = '';
  if (r?.area) {
    const a = areaOf(r);
    if (a) {
      act.area = a;
      if (heals(r)) act.heal = true;   // area che cura (Cura ferite di massa): poi finestra Cura
      detail = a.tool === 'circle' && r.area.shape === 'cube' ? '(cubo: area approssimata)' : `${a.meters} m`;
    }
  }
  if (MOVE_AFTER.has(key)) act.moveAfter = true;
  let off = false, offReason = null;
  if (lv > 0) {
    const free = slotChoices(sheet.spellSlots, lv);
    if (free.length) act.slotLevel = free[0].level;   // si usa lo slot più basso disponibile (anche di livello superiore)
    else { off = true; offReason = `Nessuno slot di livello ${ROMAN[lv - 1]} o superiore libero`; }
  }
  const school = r?.school && SCHOOLS[r.school] ? r.school : null;
  let icon = 'generic-feature', initials;
  if (r?.custom) {
    if (r.icon) icon = r.icon;
    else { icon = school ? `sch-${school}` : 'generic-feature'; initials = o.name.trim().slice(0, 2).toUpperCase(); }
  } else if (key && ctx.iconExists?.(key)) icon = key;
  const type = [lv === 0 ? 'Trucchetto' : `Livello ${lv}`, school ? SCHOOLS[school].it : null, r?.concentration ? 'concentrazione' : null].filter(Boolean).join(' · ');
  const effect = effectOf(o.name, icon, school, it.duration, r?.concentration,
    !!r?.area || /^(incantatore|personale|s[eé]|self)\b/i.test(String(it.range ?? '').trim()) || /^self\b/i.test(String(r?.en?.range ?? '')), (key && EFFECT_NOTES[key]) || '');
  if (effect) act.effect = effect;
  return {
    key: `spell:${key || normName(o.name)}`, kind: 'spell', ...(r ? { spellKey: key } : {}), name: o.name, icon, ...(initials ? { initials } : {}),
    color: school ? `school:${school}` : 'text', cost: r ? costOf(r.castType) : 'action', level: lv, uses: null, off, offReason,
    tip: tip(o.name, type, r ? spellNumbers(r, sheet, act.slotLevel) : '', [it.castingTime, it.range, it.duration].filter(Boolean).join(' · '), [detail, it.desc].filter(Boolean).join(' ')),
    act,
  };
}

// `bar` scritto a mano su una capacità o un oggetto: dato non fidato. Non valido → null (la voce non compare).
export function validBar(b, iconExists) {
  if (!b || typeof b !== 'object') return null;
  const cost = b.cost ?? null;
  if (cost !== null && !isCost(cost)) return null;
  const n = b.icon;
  if (typeof n !== 'string' || !/^[a-z0-9-]{1,40}$/.test(n)) return null;
  const school = n.startsWith('sch-') && Object.prototype.hasOwnProperty.call(SCHOOLS, n.slice(4));
  if (!school && iconExists && !iconExists(n)) return null;
  const sl = typeof b.statLabel === 'string' ? b.statLabel.trim() : '';
  return { cost, icon: n, statLabel: sl && sl.length <= 60 ? sl : null };
}

// Costo di una capacità della scheda: quello del catalogo vince su quello scelto a mano, come in buildBar.
export function featureCost(f) {
  const c = f && typeof f.name === 'string' ? findFeature(f.name) : null;
  return (c ? c.cost : validBar(f?.bar)?.cost) ?? null;
}

const dcText = (sheet, ability) => { const dc = ability ? effectDC(sheet, ability) : null; return dc == null ? '' : `CD ${dc}`; };

// Gruppo "Azioni" (azioni base): lo stesso per la barra dei giocatori (con la scheda: le CD) e quella del master.
export function baseGroup(ok = (n) => n, sheet = null) {
  return {
    id: 'base', label: 'Azioni',
    items: BASE_ACTIONS.map(b => ({
      key: `base:${b.id}`, kind: 'base', name: b.name, icon: ok(b.icon, 'generic-feature'), color: 'text', cost: b.cost, level: null,
      uses: null, off: false, offReason: null, tip: tip(b.name, b.attack ? 'Al posto di un attacco' : 'Azione', dcText(sheet, b.dc), '', b.text),
      act: { type: 'base', name: b.name, ...(b.attack ? { attack: true } : {}) },
    })),
  };
}

const usesText = (left, max) => (left == null ? '' : max ? `${left} di ${max}` : `${left} ${left === 1 ? 'uso' : 'usi'}`);

export function buildBar(sheet, ctx = {}) {
  const ok = (n, fb) => (ctx.iconExists ? (ctx.iconExists(n) ? n : fb) : n);
  if (!sheet || typeof sheet !== 'object') return [baseGroup(ok)];
  const groups = [baseGroup(ok, sheet)];
  const push = (id, label, items) => { if (items.length) groups.push({ id, label, items }); };
  const opts = actionOptions(sheet);

  push('weapons', 'Armi', opts.filter(o => o.kind === 'attack').map(o => {
    const { hit, dmg } = attackNumbers(sheet.attacks[o.id], sheet);
    return {
      key: `weapon:${o.id}`, kind: 'weapon', name: o.name, icon: ok(weaponIcon(o.name), 'generic-weapon'), color: 'text', cost: 'action',
      level: null, uses: null, off: false, offReason: null,
      tip: tip(o.name, 'Azione · Arma', hit ? `${hit} colpire` : '', dmg, o.notes),
      act: { type: 'target', name: o.name, attack: true },
    };
  }));

  const stats = Object.values(sheet.classStats || {}).filter(s => s && typeof s === 'object');
  const seen = new Set();
  const feats = [];
  for (const [fid, f] of Object.entries(sheet.classFeatures || {})) {
    const c = f && typeof f.name === 'string' ? findFeature(f.name) : null;
    const hb = !c && f && typeof f.name === 'string' ? validBar(f.bar, ctx.iconExists) : null;
    if (hb) {   // capacità non nel catalogo, messa nella barra a mano
      const st = hb.statLabel ? stats.find(s => foldText(s.label) === foldText(hb.statLabel)) : null;
      const { left: uses, max } = statUses(st);
      const off = uses === 0, nm = f.name.trim();
      feats.push({
        key: `feature:${fid}`, kind: 'feature', name: nm, icon: hb.icon, color: 'gold', cost: hb.cost, level: null, uses,
        off, offReason: off ? 'Usi esauriti' : null,
        tip: tip(nm, hb.cost ? `${COST_LABEL[hb.cost]} · Capacità` : 'Capacità', usesText(uses, max), '', typeof f.description === 'string' ? f.description : ''),
        act: { type: 'cast', name: nm, featureId: fid, ...(st ? { statLabel: st.label } : {}) },
      });
      continue;
    }
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    const labels = [...resourceNames(c.stat), ...(c.stat ? [] : c.names)].map(foldText);
    const st = stats.find(s => labels.includes(foldText(s.label)));
    const { left: uses, max } = statUses(st);
    const off = uses === 0 && !c.free;
    const effect = c.duration ? effectOf(f.name.trim(), ok(c.icon, 'generic-feature'), null, c.duration, c.concentration, !c.onTarget, c.note) : null;
    feats.push({
      key: `feature:${c.id}`, kind: 'feature', name: f.name.trim(), icon: ok(c.icon, 'generic-feature'), color: 'gold', cost: c.cost, level: null, uses,
      off, offReason: off ? 'Usi esauriti' : null,
      tip: tip(f.name.trim(), c.cost ? `${COST_LABEL[c.cost]} · Capacità` : 'Capacità', usesText(uses, max), '', c.text),
      act: {
        type: c.area ? 'area' : { 'heal-self': 'heal', heal: 'heal', attack: 'target' }[c.effect] || 'cast', name: f.name.trim(), featureId: c.id,
        ...(c.area ? { area: c.area } : {}), ...(c.effect === 'heal-self' ? { self: true } : {}), ...(c.either ? { either: true } : {}),
        ...(st ? { statLabel: st.label, ...(c.pool ? { pool: uses } : {}), ...(c.free ? { free: c.free, left: uses } : {}) } : {}),
        ...(effect ? { effect } : {}),
      },
    });
  }
  push('class', 'Capacità', feats);

  const sp = opts.filter(o => o.kind === 'cantrip' || o.kind === 'spell').map(o => spellItem(o, ctx, sheet));
  push('spells', 'Incantesimi', sp.sort((a, b) => a.level - b.level));

  push('items', 'Oggetti', Object.entries(sheet.inventory || {}).flatMap(([id, i]) => {
    if (!i || typeof i.name !== 'string') return [];
    const c = findItem(i.name);
    const bar = validBar(i.bar, ctx.iconExists);
    if (!c && !bar) return [];
    const qty = Number(i.quantity ?? 1) || 0;
    const cost = costOf(bar?.cost ?? c?.cost);
    const type = { heal: 'heal', damage: 'target' }[c?.effect] || 'cast';
    return [{
      key: `item:${id}`, kind: 'item', name: i.name.trim(), icon: ok(bar?.icon || c?.icon, 'generic-item'), color: 'pc', cost, level: null, uses: qty,
      off: qty <= 0, offReason: qty <= 0 ? 'Esaurito' : null,
      tip: tip(i.name.trim(), cost ? `${COST_LABEL[cost]} · Oggetto` : 'Oggetto', `×${qty}`, dcText(sheet, c?.dc), c?.text || ''),
      act: { type, name: i.name.trim(), itemId: c?.id ?? id, ...(type === 'heal' ? { self: true } : {}), ...(c?.attack && cost === 'action' ? { attack: true } : {}) },
    }];
  }));
  return groupReactions(groups, ok);
}

// Tutto ciò che costa una reazione sta in un gruppo suo, dopo armi e capacità.
function groupReactions(groups, ok) {
  const o = OPPORTUNITY;
  const items = [{
    key: `base:${o.id}`, kind: 'base', name: o.name, icon: ok(o.icon, 'generic-weapon'), color: 'text', cost: o.cost, level: null,
    uses: null, off: false, offReason: null, tip: tip(o.name, 'Reazione', '', '', o.text), act: { type: 'target', name: o.name },
  }, ...groups.flatMap(g => g.items.filter(i => i.cost === 'reaction'))];
  const rest = groups.map(g => ({ ...g, items: g.items.filter(i => i.cost !== 'reaction') })).filter(g => g.items.length);
  const at = rest.findIndex(g => g.id === 'spells' || g.id === 'items');
  rest.splice(at < 0 ? rest.length : at, 0, { id: 'reactions', label: 'Reazioni', items });
  return rest;
}

// Clic su un riquadro (pura): quale finestra si apre e con che cosa. Niente si consuma qui:
// `spent`, `slotLevel`, `itemId`, `statLabel` si spendono solo alla conferma. pool, free e statLeft: vedi F() nel catalogo.
const OPEN = { target: 'damage', heal: 'heal', area: 'area', cast: 'confirm', base: 'declare' };
// attacksMax: solo per le creature (Multiattacco; anche sulle azioni base), viaggia nel segnalino speso fino a spendResources.
export function activatePlan(item, myId = null, { attacksMax = null } = {}) {
  const a = item?.act || {};
  const monster = item?.kind === 'monster';
  const preset = {
    text: a.name ?? item?.name ?? '',
    spent: item?.cost ? { cost: item.cost, ...(a.attack ? { attack: true } : {}), ...(attacksMax ? { attacksMax } : {}) } : null,
    docked: true,
  };
  if (monster) {
    if (a.avg != null) preset.amount = a.avg;   // danno medio, correggibile nella finestra
    if (/^multiattack\b/i.test(a.name ?? '')) preset.spent = null;   // si dichiara e basta: l'Azione la spendono gli attacchi ("1 di 2")
  }
  if (item?.kind === 'spell' && item.level > 0) preset.slotLevel = item.off ? null : (a.slotLevel ?? null);
  if (a.area) preset.area = a.area;
  if (a.heal) preset.heal = true;
  if (a.moveAfter) preset.moveAfter = true;
  // Pozioni e capacità che curano chi le usa (Recuperare energie): su sé stessi, già spuntato
  if (a.self && myId) preset.targets = [myId];
  if (a.either) preset.switchable = true;   // Scintilla divina: ferisce o cura
  if (item?.kind === 'item') preset.itemId = item.key.slice('item:'.length);
  if (a.statLabel) {
    preset.statLabel = a.statLabel;
    if (a.pool !== undefined) preset.pool = a.pool;   // riserva di punti: quanti ne restano (null = non si sa)
    if (a.free) { preset.free = a.free; preset.statLeft = a.left; }
  }
  let open = OPEN[a.type] || 'confirm';
  if (a.effect) {
    preset.effect = a.effect;
    if (a.type === 'cast') {
      if (a.effect.onCaster) { if (myId) preset.targets = [myId]; } else open = 'buff';
    }
  }
  return { open, preset };
}

// Transazione relativa sulla quantità di un oggetto dell'inventario. Voce assente o quantità che
// scenderebbe sotto 0 → annulla (undefined): niente si consuma.
export function applyItemUse(cur, delta) {
  if (!cur || typeof cur !== 'object') return undefined;
  const n = (Number(cur.quantity ?? 1) || 0) + delta;
  return n < 0 ? undefined : { ...cur, quantity: n };
}
