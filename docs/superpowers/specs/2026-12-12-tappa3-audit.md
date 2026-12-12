# Tappa 3 — Controllo mirato con le guide (Modern Web Guidance 1.0.3, locali)

Read-only audit of /Users/monti/Desktop/dnd_website against the local guides. No project file was changed.
Excluded on purpose: items already fixed by the legacy scan (meta color-scheme/theme-color, isComposing, replaceChildren, toSorted/findLast) and the decision not to migrate the book/bestiary veils to `<dialog>`.

## Guides read (20)

Read in full or for the relevant sections:
- accessibility/accessibility.md
- accessibility/accessible-error-announcement.md
- accessibility/respect-os-text-scale.md (headings and rules)
- ui-components/dialog.md
- ui-components/persistent-toast-notifications.md
- ui-behaviors/motion.md
- ui-behaviors/prevent-page-scroll-under-modal-dialog.md (rules)
- user-experience/form-factor-adaptation.md (target sizes)
- user-experience/natural-interactions.md (keyboard reachability, hover reveal)
- forms/validate-input-after-interaction.md (headings)
- performance/break-up-long-tasks.md
- performance/interactions-in-complex-layouts.md
- performance/defer-rendering-heavy-content.md
- performance/identify-inp-causes.md (rules)
- performance/schedule-tasks-by-priority.md (headings)
- security/sanitize-untrusted-html.md
- security/trusted-types.md (headings)
- security/security.md (phases 1-3)
- security/secure-external-subresources.md (SRI rules)
- pwa/install-web-app.md, pwa/migrate-web-app-origin.md

Format: **guide id** · evidence (file:line) · change · effort (S/M/L) · user-visible impact.

---

## KEEP (recommended), most valuable first

### K1. The older veil modals take no focus, have no focus trap, no Esc and no focus return
- **Guide**: accessibility (§5 "Manage focus correctly", §12 "Custom overlays"), dialog.
- **Evidence**: `index.html:804` condition-modal, `:819` notes-archive, `:830` levelup, `:860` scene-upload, `:909` xp-award, `:925` add-pet, `:948` add-creature. They all say `role="dialog" aria-modal="true"`, but opening them only removes `hidden`: `app.js:362` (add-creature, focus by setTimeout but no trap), `app.js:1030` (xp-award, no focus at all), `src/ui/UI.js:1060` (conditions), `src/ui/LevelUpUI.js:221`. The only Esc handlers are for the scene and upload (`app.js:901-906`), the dock action (`UI.js:1326`) and CombatChrome popovers (`CombatChrome.js:171`). A keyboard user who opens "Condizioni" stays on the card button under the veil, Tab goes into the hidden page, and Esc does nothing.
- **Change**: `dialogs.js` already has the right logic (remember `previous`, focus in, Tab cycle, Esc, focus back: `dialogs.js:37,115-118,140-158`). Pull it out as one export, e.g. `holdFocus(frame, {onEscape})`, which returns `release()`, and call it at each open/close of these veils. While a veil is open, set `inert` on its body siblings as well (see K9). This fits CLAUDE.md (in-page sheets, no `<dialog>`), and the Esc guard `state.ui.plotOpen` stays where it is.
- **Effort**: M (one helper plus about 8 open/close sites) · **Impact**: medium (keyboard and screen reader users. Esc closing "Condizioni" also helps everyone).

### K2. Notifications, errors and the change of turn are never announced
- **Guide**: accessibility §8 (live regions, "centralize"), persistent-toast-notifications (region with a name, announce the toast), accessible-error-announcement.
- **Evidence**: the notification stack is created lazily with no role (`src/ui/UI.js:55-59`), so damage/heal received, "Annulla" and the broadcast summary are silent. `#error-message` (`index.html:115`) has no `role="alert"`, and `showError` toggles `hidden` (`UI.js:43-49`), which live regions do not announce reliably. The turn appears only as text inside a button that has its own `aria-label` (`index.html:313-317`, `UI.js:362`), so a screen reader never hears "Tocca a X".
- **Change**: (a) create the stack once at startup with `role="region" aria-label="Notifiche"`, plus one hidden `aria-live="polite"` announcer where `showNotification` writes the text (append "Azioni disponibili" when there is an Annulla). (b) Give `#error-message` `role="alert"` and keep it always rendered: empty it instead of hiding it. (c) When `currentTurnId` changes (not on the first snapshot, same `_lastTurnId` guard as in `app.js`), write "Tocca a X" or "È il tuo turno" into the polite announcer. This is local only, with no Firebase write, so it fits the "no writes in the listener" rule. A `.visually-hidden` utility has to be added in `base.css`, since none exists today.
- **Effort**: S · **Impact**: high for screen reader users, none for others.

### K3. Unlabeled icon-only buttons on the sheet and the drawing palette (breaks a CLAUDE.md rule)
- **Guide**: accessibility §2 (`aria-pressed` for toggle state), §3 (accessible names); CLAUDE.md "Ogni bottone solo-icona ha `aria-label` e `title`".
- **Evidence**: 18 skill pips `index.html:628-645` (`<button class="pip skill-prof" data-skill=…>` with no name). 6 death-save pips `index.html:671-672`. The save checks (`index.html:616-621`) have a name but no state. `SheetUI.js:185-215` only toggles classes. The 8 drawing swatches `index.html:411-418` have only `title`.
- **Change**: add a static `aria-label` + `title` ("Competenza Acrobazia", "Successo 1", "Rosso"). In `renderSkillProfs`/`renderSaveChecks`/death saves, set `aria-pressed` (for the 3-state skill, put the level in `aria-label`: "Acrobazia: expertise"). Set `aria-pressed` on the current swatch in the palette sync.
- **Effort**: S · **Impact**: medium (screen reader). No visual change.

### K4. Sheet and form fields whose visible label is not linked to the field
- **Guide**: accessibility §3/§7 ("Connect labels programmatically", "Don't use placeholder as label").
- **Evidence**: a static scan of `index.html` finds 56 controls with no linked label. Examples: abilities `index.html:604-609` (`<label>For</label><input …>` with no `for`/`id`), coins `:726-730`, identity `:773-786`, hit dice `:665-667`. Fields labeled by placeholder only: attack form `:680-691`, cantrip `:715`, item `:736-739`, add creature HP/Init/CA `:962-966`, XP `:915`, notes `:538`.
- **Change**: when a visible label exists, add `id` + `for` (clicking the label also focuses the field). When it does not, add `aria-label` with the placeholder's meaning. The `data-path` binding does not change. Do not rename existing ids (CLAUDE.md).
- **Effort**: S-M (markup only) · **Impact**: medium (screen reader, voice control). Clicking the label works for everyone.

### K5. Focus ring removed on the sheet's number fields
- **Guide**: accessibility §5 "Focus indicators" ("Mandatory - don't disable … without replacement", 3:1).
- **Evidence**: `styles/character.css:696` (`#view-character .ab input:focus { outline: none; color: var(--c-heading); }`), `:708` cstat, `:712` cstat-select, `:768` coins, `:832` `.v-in`, `:673` sheet name. These selectors are more specific than the global `:focus-visible` (`base.css:551`), so the only cue left is a text-color change.
- **Change**: keep the `outline: none` on the field and draw the ring on the box: `#view-character :is(.ab, .cstat, .cur):focus-within { outline: 2px solid var(--c-heading); outline-offset: 2px; }` (variables only, as CLAUDE.md requires). For `.v-in` and the name, the underline is already there; check that it reaches 3:1.
- **Effort**: S · **Impact**: medium (keyboard users of the sheet).

### K6. Small touch targets in combat (players are on phones)
- **Guide**: form-factor-adaptation "Size targets for the input method"; accessibility §5 "Target sizes".
- **Evidence**: no `@media (pointer: coarse)` anywhere in `styles/`. `.target-chip` is `padding: 2px 7px; font: 10px` (`combat.css:653`), about 18px tall, and it is used to pick targets. `.faction-btn` (`combat.css:749`), `.death-pip` 16×16 (`character.css:735`), `.init-whisper` padding 2px (`combat.css:1113`), `.wh-x` (`whispers.css:14`), `.hp-max-btn`/`.ac-edit-btn` padding 0 (`combat.css:645-646`).
- **Change**: inside `@media (pointer: coarse)`, give these classes `min-block-size`/`min-inline-size` of 44px, or an `::after { inset: -10px }` hit area where the look must stay compact. Also make sure everything is at least 24px with a mouse.
- **Effort**: S-M (CSS only, check the phone layout with `?bar=390` in `test/componenti.html`) · **Impact**: medium on phones.

### K7. Closing a popover with Esc drops focus to `<body>`
- **Guide**: accessibility §5 (focus return), natural-interactions ("close with Esc").
- **Evidence**: `CombatChrome.js:171-182` closes the menu, dice, spells, notes and "Altro" with Esc but never refocuses the trigger. There is no `.focus()` call in `CombatChrome.js`. The popover is hidden by CSS, and the focused element inside it goes with it.
- **Change**: in the Esc handler (and in `apply()` when a popover closes while `document.activeElement` is inside it), focus the trigger (`#btn-menu`, `#btn-dice`/`#btn-ab-dice`, …). Use `composedPath`, as CLAUDE.md requires for clicks outside.
- **Effort**: S · **Impact**: low-medium (keyboard).

### K8. `dialogs.js`: the page behind stays reachable, the text is not a description, disabled buttons sit in the trap
- **Guide**: accessibility §12 "Custom overlays" (`inert` outside), dialog (name/description); accessibility §3 descriptions.
- **Evidence**: `dialogs.js:41-60`. `aria-modal` is set, but nothing outside is made `inert`, so a screen reader's virtual cursor can leave the dialog. The `<p class="sheet-dialog-text">` is not linked by `aria-describedby`, so the question is not read when focus lands on "Annulla". The Tab list `dialogs.js:149` includes `:disabled` controls.
- **Change**: `frame.setAttribute('aria-describedby', uid+'-d')` on the text. On open, set `inert` on `document.body` children other than the veil (remember which ones were already inert, because the Plot editor sets its own `inert`) and restore them in `finish`. Change the Tab selector to `…:not(:disabled)`. This is the same helper as K1.
- **Effort**: S · **Impact**: low-medium (screen reader).

### K9. Avatar data URLs checked with `startsWith` only, one of them inserted without escaping
- **Guide**: security §1.2 (dangerous sinks), sanitize-untrusted-html (validate before the sink).
- **Evidence**: `src/ui/SheetUI.js:74-79` puts `<img src="${src}">` into `innerHTML` with only `startsWith('data:image/')` as a check. The project's own comment in `src/utils/sanitize.js:36-39` says this is not enough. The same weak check (escaped there, so not exploitable) is at `UI.js:1103`, `UI.js:1191` and `src/views/home.js:263`. The risk is limited: `characters/{uid}` is written only by its owner, so this is a self-XSS path. The data still comes from Firebase and the project's rule is "validate on read".
- **Change**: use `safeImageUrl(...)` from `sanitize.js` at all four places.
- **Effort**: S · **Impact**: none visible (hardening).

### K10. Gaps in `prefers-reduced-motion`
- **Guide**: motion ("opt in with no-preference", case by case).
- **Evidence**: the toasts slide in and out with no guard (`combat.css:248-256`, `:282`, and `UI.js:79` writes `slideOut` inline). Grid entry `slideInNew` (`grid.css:133`) has no guard either. Most of the rest is already guarded (`base.css:515`, `combat.css:613,1076,1108`, dice).
- **Change**: move these animations inside `@media (prefers-reduced-motion: no-preference)`. Dismissal already runs on `setTimeout`, not on `animationend`, so nothing gets stuck.
- **Effort**: S · **Impact**: low (users with reduced motion).

### K11. Manifest without a stable `id`
- **Guide**: pwa/install-web-app ("Give the manifest a stable `id`").
- **Evidence**: `manifest.webmanifest` has `start_url`/`scope` `./` and no `id`.
- **Change**: add `"id": "./"`. It resolves to the same URL as today's computed id (start_url), so existing installs keep their identity. Bump `CACHE` in `sw.js` only if the manifest is cached.
- **Effort**: S · **Impact**: none now. It prevents a "different app" install if `start_url` ever changes.

### K12. The "Annulla" toast closes after 8 s even while you are pointing at it
- **Guide**: persistent-toast-notifications ("pause dismissal while focus is in the toast").
- **Evidence**: `UI.js:94` (`setTimeout(dismiss, duration)`), `src/views/core.js:207` (8000 ms with the Annulla action). The menu item `#btn-undo-hp` already covers "the action is available elsewhere".
- **Change**: on `pointerenter`/`focusin`, stop the timer. On `pointerleave`/`focusout`, restart it for a short time. When the toast closes with focus inside it, move focus back (to the next toast or the previous element).
- **Effort**: S · **Impact**: low-medium (slow readers, keyboard).

---

## OPTIONAL (worth it only if time allows)

### O1. `content-visibility: auto` on the spell book and bestiary groups
- **Guide**: defer-rendering-heavy-content, interactions-in-complex-layouts.
- **Evidence**: `SpellBookUI.js:336-337` renders all 339 rows in `.sb-group` sections at every filter change. The bestiary renders 331 in the same way. Search is already debounced (`SpellBookUI.js:833`, `BestiaryUI.js:307`).
- **Change**: `.sb-group { content-visibility: auto; contain-intrinsic-size: auto none auto 400px; }` (not on the first group). Check keyboard order and `scrollIntoView` to the selected row (`SpellBookUI.js:549`).
- **Effort**: S · **Impact**: low (faster scrolling and filtering on slow phones).

### O2. Cursor overlay: read the layout once, move with `translate`
- **Guide**: identify-inp-causes (forced layout), motion (animate `transform`).
- **Evidence**: `GridUI.js:733-751`. It writes `layer.style.*`, then for every cursor calls `_gridToScreen` (`getScreenCTM` + `getBoundingClientRect`, `GridUI.js:590-596`) right after writing the previous cursor's `left`/`top`. That forces one layout per cursor, every 120 ms per player.
- **Change**: read CTM and rect once before the loop. Position with `translate`.
- **Effort**: S · **Impact**: low (less work with many mice moving).

### O3. A CSP `<meta>` as defence in depth
- **Guide**: security §1.2 / Phase 3 (CSP).
- **Evidence**: there is no CSP in `index.html`. Anyone logged in can write under `sessions/{code}`. The code escapes everything (`safeCombatant` `src/utils/sanitize.js:23`, `escapeHtml`), but one missed spot among 116 `innerHTML`/`insertAdjacentHTML` sinks would be enough for XSS.
- **Change**: a `<meta http-equiv="Content-Security-Policy">` with `script-src 'self' https://www.gstatic.com 'sha256-…'` (hashes of the 2 inline scripts in `<head>`), `object-src 'none'`, `base-uri 'self'`, and `connect-src`/`frame-src` for firebaseio (wss), googleapis and firebaseapp (Google login popup). `style-src` needs `'unsafe-inline'` (many `style=`). GitHub Pages does not allow headers, so `frame-ancestors` is not possible. Risks: it can break login or the SDK if a domain is missing, and the hashes must be updated whenever the inline scripts change. Test in report-only mode first (not possible with meta, so test locally).
- **Effort**: M · **Impact**: none visible. It closes the whole class of event-handler XSS.

### O4. Firebase SDK: integrity or a local copy
- **Guide**: secure-external-subresources.
- **Evidence**: `app.js:1-3`, `src/ui/NotesPop.js:5` and others import `https://www.gstatic.com/firebasejs/10.12.0/...` with no integrity (the URL is versioned, which is good).
- **Change**: copy the SDK into the repo (it also works offline without relying on the cache-first rule in `sw.js`), or add an import map with `integrity`. The SDK modules import each other, so hashing them one by one is fragile.
- **Effort**: M · **Impact**: none visible (supply chain).

### O5. Errors that vanish after 4 s; focus on the empty field
- **Guide**: accessible-error-announcement ("move focus to the first invalid field"); accessibility §7.
- **Evidence**: `UI.js:43-49` (4000 ms by default); `app.js:328-330` shows "Inserisci codice sessione e nome personaggio." without saying which field.
- **Change**: keep the error until the next input or a close button. Focus the first empty field and set `aria-invalid="true"` on it, then `false` on input.
- **Effort**: S · **Impact**: low.

### O6. Page title per view
- **Guide**: accessibility §4 "Update SPA titles".
- **Evidence**: `index.html:6` is always "D&D Combat Tracker".
- **Change**: "Sessione ABCD · Combat Tracker" in `_enterCombatView`, "Scheda · Nome" on the sheet, reset in `exitToHome`.
- **Effort**: S · **Impact**: low (tabs, screen readers, app switcher).

### O7. Quieter result counter
- **Guide**: accessibility §8 "Debounce frequently-changing regions".
- **Evidence**: `#sb-count`/`#bx-count` (`SpellBookUI.js:164`, `BestiaryUI.js:60`) are `role="status"` and update on every filter change (120 ms debounce).
- **Change**: write the text into the live region only after about 500 ms without typing (the visible counter still updates right away).
- **Effort**: S · **Impact**: low.

### O8. Scroll chaining under the veils on phones
- **Guide**: prevent-page-scroll-under-modal-dialog (`overscroll-behavior: contain`, adapted to the veils).
- **Evidence**: `.veil` (`base.css:479`) and the scrolling areas of the frames have no `overscroll-behavior` (only `actionbar.css:93`, `combat.css:992,1065`, `plotgraph.css:124` do).
- **Change**: add `overscroll-behavior: contain` to the scrolling containers inside the frames (book list and detail, condition list, modal body).
- **Effort**: S · **Impact**: low.

### O9. Measuring INP with attribution
- **Guide**: identify-inp-causes (LoAF, web-vitals attribution).
- **Evidence**: the expensive part is the full redraw in the session listener (Tappa 4).
- **Change**: in the Tappa 0 script (`docs/perf/`), record Long Animation Frames with `forcedStyleAndLayoutDuration` on the token-selection clicks and "Fine turno", so Tappa 4 can be measured.
- **Effort**: S · **Impact**: none directly.

---

## DROP (with reason)

| Guide | Candidate | Why dropped |
|---|---|---|
| dialog, accessibility §12 | Move the sheets, veils and menus to native `<dialog>`/`popover` | CLAUDE.md: in-page sheets in `dialogs.js`; decision already taken for the book and bestiary. K1/K8 get the same accessibility without changing the architecture (`state.ui` → `data-*`). |
| sanitize-untrusted-html | `setHTML()`/DOMPurify | The app never inserts HTML that comes from users. Everything goes through `escapeHtml`/`textContent`; combatants through `safeCombatant` (`sanitize.js:23-34`); logs and conditions only with known names (`UI.js:340-347`). |
| trusted-types | Enforce Trusted Types | 116 sinks, no framework: L effort for a small gain over O3. |
| break-up-long-tasks, schedule-tasks-by-priority | `scheduler.yield`/`postTask` | No long loops in the click/key handlers. The searches are already debounced. The real cost is the listener's redraw, which is Tappa 4's job (diff by subtree). |
| accessibility §5 (`touch-action`) | Remove `touch-action: none` from map and plot | `combat.css:573`, `plotgraph.css:40`: drawing surfaces with their own pinch and pan (`touchGestures.js`). This is exactly the exception the guide allows. |
| natural-interactions | Move tokens on the map by keyboard | L. Turn actions are reachable from the dock, the action bar and the initiative list. Outside the scope of this stage. |
| respect-os-text-scale | Convert px to rem and remove `html { font-size:16px }` (`base.css:93`) | About 280 px declarations, so L effort with a visual risk. Browser zoom works. Removing only the root rule does nothing while the rest stays in px. |
| install-web-app | `<install>` / `navigator.install()` button | Limited support; installing from the browser UI already works and is documented (PWA). |
| migrate-web-app-origin | Origin migration | No change of origin planned. |
| form-factor-adaptation (safe area) | `viewport-fit=cover` | It would need left/right insets everywhere. Today's letterbox is safe, and the bottom insets already fall back to 0. |
| validate-input-after-interaction | `:user-invalid` + `aria-invalid` bridge | Few small forms with `novalidate` and custom messages: O5 covers the useful part. |
| accessibility (tabs) | ARIA tabs pattern | Already correct: roving tabindex and arrow keys (`home.js:97-151`, `sheet.js:555-574`), `tabpanel` + `aria-labelledby` (`index.html:662-770`). |
| natural-interactions (hover reveal) | Plot node handle visible only on hover (`plotgraph.css:90`) | The keyboard alternative "Collega a…" already exists in the node panel. |
| persistent-toast-notifications | Toasts with `popover="manual"` | The flex stack works. The real gap is the announcement, covered by K2. |

---

## Summary

- 20 guides read (see the list at the top).
- KEEP 12 · OPTIONAL 9 · DROP 14.
- No conflict with CLAUDE.md left in the KEEP items: everything stays in the existing patterns (in-page sheets, `--c-*` variables, `icon()`, `composedPath`, no writes in the listener).
