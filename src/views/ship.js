// Pannello nave Damselfly: disegno e gestori, caricati al primo apri (lazy.js, da _setShipPanelOpen in app.js).
import { listable } from '../logic/fog.js';
import { seesAll } from './fog.js';
import { state } from '../utils/state.js';
import * as ShipUI from '../ui/ShipUI.js';
import { captureFocusState, restoreFocusState } from '../utils/domPreserve.js';

export function renderShipPanel() {
  const el = document.getElementById('ship-panel');
  if (!el || !state.shipPanelOpen) return;
  const combatants = listable(state.snapshot, Object.entries(state.snapshot?.combatants ?? {})
    .map(([id, c]) => ({ id, ...c })), seesAll());
  const focusSnap = captureFocusState(el);
  el.innerHTML = ShipUI.renderShipPanel(
    state.shipData,
    combatants,
    state.myUid,
    state.session.isMaster,
    state._selectedShipToken
  );
  restoreFocusState(el, focusSnap);
}

export function bindShipEvents() {
  const el = document.getElementById('ship-panel');
  if (!el || el._shipBound) return;
  el._shipBound = true;

  el.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'ship-hp') {
      if (!state.session.isMaster) return;
      await state.ship.updateHp(parseInt(target.dataset.delta) || 0);
      return;
    }
    if (action === 'toggle-crew') {
      const cId = target.dataset.combatant;
      const c   = state.snapshot?.combatants?.[cId];
      if (!c) return;
      if (!state.session.isMaster && c.ownerUid !== state.myUid) return;
      await state.ship.toggleCrewMember(target.dataset.weapon, cId);
      renderShipPanel();
      return;
    }
    if (action === 'select-token') {
      const cId = target.closest('[data-combatant]')?.dataset.combatant;
      if (!cId) return;
      const c = state.snapshot?.combatants?.[cId];
      if (!c) return;
      if (!state.session.isMaster && c.ownerUid !== state.myUid) return;
      state._selectedShipToken = state._selectedShipToken === cId ? null : cId;
      renderShipPanel();
      return;
    }
    if (action === 'place-token') {
      if (!state._selectedShipToken || !target.dataset.deck) return;
      await state.ship.setTokenPosition(
        state._selectedShipToken,
        target.dataset.deck,
        parseInt(target.dataset.col),
        parseInt(target.dataset.row)
      );
      state._selectedShipToken = null;
      renderShipPanel();
      return;
    }
  });

  el.addEventListener('change', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target || target.dataset.action !== 'weapon-state') return;
    await state.ship.setWeaponState(target.dataset.weapon, target.value);
  });
}
