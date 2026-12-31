// Finestra delle classi (#levelup-modal): personaggio nuovo e "Sali di livello". Che cosa cambia lo dice logic/LevelUp.js.
import { classOptions, creationData, dieAverage } from '../logic/LevelUp.js';
import { className } from '../logic/classes.js';
import { unarmoredAc } from '../logic/sheetView.js';
import { mod } from '../logic/actionLink.js';
import { icon } from './icons.js';
import { showNotification } from './UI.js';
import { attr as esc } from '../utils/sanitize.js';
import { captureEdits, restoreEdits } from '../utils/domPreserve.js';

const ABILITIES = [['str', 'FOR'], ['dex', 'DES'], ['con', 'COS'], ['int', 'INT'], ['wis', 'SAG'], ['cha', 'CAR']];
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi, or) => { const n = parseInt(v); return Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : or; };

const section = (title, html) => (html ? `<div class="lu-section">${title ? `<h4 class="lu-section-title">${title}</h4>` : ''}${html}</div>` : '');
const row = (label, value) => `<div class="lu-stat-row"><span class="lu-stat-label">${esc(label)}</span>${value}</div>`;
const strong = (v) => `<strong>${esc(v)}</strong>`;
const slotRows = (slots) => Object.entries(slots).map(([lv, max]) => row(`${lv}° livello`, strong(max))).join('');
const conText = (con) => (con ? ` ${con > 0 ? '+' : '−'} ${Math.abs(con)} (COS)` : '');

export class LevelUpUI {
  static #onConfirmCb = null;

  // changesFor(sottoclasse) → levelChanges(...). La sottoclasse si può scegliere qui, se la scheda non ce l'ha.
  // onConfirm({ hpGained, features, subclass, changes })
  static openLevelUp(changesFor, con, onConfirm) {
    let ch = changesFor(), hp = null;
    const average = () => Math.max(1, dieAverage(ch.hitDie) + con) + ch.hpBonus;
    $('levelup-modal-title').innerHTML = `${icon('crown', { size: 18 })} ${esc(ch.name)}: livello ${ch.from} → ${ch.to}`;
    $('levelup-modal-body').innerHTML = (ch.pickSubclass ? section('Sottoclasse', LevelUpUI.#subclassField(ch.subclassName, ch.subclass)) : '') + '<div id="lu-changes"></div>';
    const draw = () => {
      const avg = average(), box = $('lu-changes'), edits = captureEdits(box, '.lu-feature-name, .lu-feature-desc');
      box.innerHTML = [
        section('Punti ferita', `<div class="lu-hp-row"><label class="lu-hint" for="lu-hp-input">Tira ${ch.hitDie}${conText(con)}, o tieni la media: ${avg}</label>
          <input type="number" id="lu-hp-input" class="lu-hp-input" min="1" max="99" value="${hp ?? avg}" aria-label="Punti ferita guadagnati"></div>`),
        section('Che cosa cambia', ch.rows.map(r => row(r.label, `<span class="lu-stat-change">${esc(r.old)} → ${strong(r.new)}</span>`)).join('')),
        section('Slot incantesimo', slotRows(ch.spellSlots)),
        section('Nuove capacità', LevelUpUI.#featuresForm(ch.features)),
      ].join('');
      restoreEdits(box, edits);
      $('lu-hp-input').addEventListener('input', (e) => { hp = e.target.value; });
    };
    draw();
    // Mentre si scrive, non all'uscita dal campo: lì il ridisegno sposterebbe "Sali di livello" da sotto il puntatore e il clic andrebbe perso
    $('lu-subclass-input')?.addEventListener('input', (e) => {
      const next = changesFor(e.target.value.trim()), same = JSON.stringify({ ...next, subclass: '' }) === JSON.stringify({ ...ch, subclass: '' });
      ch = next;
      if (!same) draw();
    });
    $('btn-levelup-confirm').textContent = 'Sali di livello';
    LevelUpUI.#onConfirmCb = () => onConfirm({
      changes: ch, subclass: ch.subclass, features: LevelUpUI.#readFeatures(ch.features),
      hpGained: clamp($('lu-hp-input').value, 1, 99, average()),
    });
    LevelUpUI.#show();
  }

  static openCreation(classes, onConfirm) {
    $('levelup-modal-title').textContent = 'Nuovo personaggio';
    $('levelup-modal-body').innerHTML = `
      <div class="lu-section">
        <div class="field-row"><label for="lu-char-name">Nome</label>
          <input type="text" id="lu-char-name" placeholder="Nome del personaggio" maxlength="40"></div>
        <div class="field-row"><label for="lu-class-select">Classe</label>
          <select id="lu-class-select" class="select">
            <option value="">— Scegli la classe —</option>
            ${classOptions(classes).map(([k, name]) => `<option value="${esc(k)}">${esc(name)}</option>`).join('')}
          </select></div>
        <div class="field-row"><label for="lu-level-select">Livello</label>
          <select id="lu-level-select" class="select">
            ${Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}
          </select></div>
        <div class="field-row"><label for="lu-subclass-input">Sottoclasse <small>(dal 3° livello)</small></label>
          ${LevelUpUI.#subclassField('Cammino del Berserker', '')}</div>
      </div>
      <div class="lu-section">
        <h4 class="lu-section-title">Caratteristiche</h4>
        <div class="lu-ability-grid">
          ${ABILITIES.map(([k, label]) => `
            <div class="lu-ability-block">
              <label class="lu-ability-label" for="lu-ab-${k}">${label}</label>
              <input type="number" id="lu-ab-${k}" class="lu-ability-input" min="1" max="30" value="10">
            </div>`).join('')}
        </div>
      </div>`;
    $('lu-class-select').addEventListener('change', (e) => {
      const sub = classes[e.target.value]?.subclass.name ?? '';
      $('lu-subclass-input').placeholder = sub ? `es. ${sub}` : '';
      $('lu-subclass-list').innerHTML = sub ? `<option value="${esc(sub)}">` : '';
    });
    $('btn-levelup-confirm').textContent = 'Avanti';
    LevelUpUI.#onConfirmCb = () => {
      const name = $('lu-char-name').value.trim(), key = $('lu-class-select').value;
      if (!name || !key) {
        showNotification(name ? 'Scegli la classe.' : 'Manca il nome.', 'error');
        $(name ? 'lu-class-select' : 'lu-char-name').focus();
        return;
      }
      const level = Number($('lu-level-select').value) || 1, subclass = $('lu-subclass-input').value.trim();
      const abilities = Object.fromEntries(ABILITIES.map(([k]) => [k, clamp($(`lu-ab-${k}`).value, 1, 30, 10)]));
      LevelUpUI.#creationReview({ name, className: key, subclass, level, abilities }, creationData(classes, key, level, { subclass, abilities }), onConfirm);
    };
    LevelUpUI.#show();
  }

  static #creationReview(who, data, onConfirm) {
    const { level } = who, con = mod(who.abilities.con), top = parseInt(data.hitDie.slice(1));   // la Costituzione conta a ogni livello
    const armorClass = unarmoredAc({ ...who, class: who.className });
    const hp = Math.max(1, top + con) + Math.max(1, dieAverage(data.hitDie) + con) * (level - 1) + data.hpBonus;
    $('levelup-modal-title').textContent = `${className(who.className)}${who.subclass ? ` · ${who.subclass}` : ''}, livello ${level}`;
    $('levelup-modal-body').innerHTML = [
      section('Punti ferita massimi', `<div class="lu-hp-row"><label class="lu-hint" for="lu-hp-input">${data.hitDie} pieno al 1° livello${level > 1 ? ', poi la media' : ''}${con ? `, ${con > 0 ? '+' : '−'}${Math.abs(con)} COS a livello` : ''}: ${hp}</label>
        <input type="number" id="lu-hp-input" class="lu-hp-input" min="1" max="999" value="${hp}"></div>`),
      section('Al ' + level + '° livello', row('Bonus di competenza', strong(`+${data.profBonus}`)) + row('CA senza armatura', strong(armorClass))
        + [...data.stats, ...data.info].map(s => row(s.label, strong(s.value))).join('')),
      section('Slot incantesimo', slotRows(data.spellSlots)),
      section('Capacità', LevelUpUI.#featuresForm(data.features)),
    ].join('');
    $('levelup-modal-body').closest('.modal-frame').scrollTop = 0;
    $('btn-levelup-confirm').textContent = 'Crea il personaggio';
    LevelUpUI.#onConfirmCb = () => onConfirm({
      ...who, armorClass, hpMax: clamp($('lu-hp-input').value, 1, 999, hp), profBonus: data.profBonus, spellSlots: data.spellSlots, hitDiceType: data.hitDie,
      saves: data.saves, spellAbility: data.spellAbility, stats: data.stats, features: LevelUpUI.#readFeatures(data.features),
    });
  }

  static close() {
    $('levelup-modal')?.classList.add('hidden');
    LevelUpUI.#onConfirmCb = null;
  }

  static bindConfirm() { LevelUpUI.#bind('btn-levelup-confirm', () => LevelUpUI.#onConfirmCb?.()); }
  static bindCancel()  { LevelUpUI.#bind('btn-levelup-cancel', () => LevelUpUI.close()); }

  static #bind(id, fn) {
    const btn = $(id);
    if (!btn || btn._luBound) return;
    btn._luBound = true;
    btn.addEventListener('click', fn);
    // Invio in un campo = il pulsante principale (non nei testi delle capacità). Senza preventDefault lo stesso Invio
    // premerebbe anche il pulsante su cui torna il fuoco quando la finestra si chiude
    if (id === 'btn-levelup-confirm') $('levelup-modal-body').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || !e.target.matches('input') || e.target.closest('.lu-feature-card')) return;
      e.preventDefault(); btn.click();
    });
  }

  static #show() { $('levelup-modal')?.classList.remove('hidden'); }

  static #subclassField(example, value) {
    return `<input type="text" id="lu-subclass-input" class="lu-subclass" list="lu-subclass-list" maxlength="60" placeholder="es. ${esc(example)}" value="${esc(value)}" aria-label="Sottoclasse" autocomplete="off">
      <datalist id="lu-subclass-list"><option value="${esc(example)}"></datalist>`;
  }

  static #featuresForm(features) {
    return features.map((f) => `
      <div class="lu-feature-card">
        <div class="lu-feature-header">
          <span class="lu-feature-level">Lv.${f.level}</span>
          <input type="text" class="lu-feature-name" data-id="${esc(f.name)}" value="${esc(f.name)}" placeholder="Nome" aria-label="Nome della capacità">
        </div>
        <textarea class="lu-feature-desc" data-id="${esc(f.name)}" rows="3" placeholder="Descrizione (opz.)" aria-label="Descrizione">${esc(f.description)}</textarea>
      </div>`).join('');
  }

  // Il livello resta quello in cui si ottiene; una capacità a cui si toglie il nome non si aggiunge
  static #readFeatures(features) {
    return [...document.querySelectorAll('#levelup-modal-body .lu-feature-card')].map((card, i) => ({
      name: card.querySelector('.lu-feature-name').value.trim(), description: card.querySelector('.lu-feature-desc').value.trim(), level: features[i].level,
    })).filter(f => f.name);
  }
}
