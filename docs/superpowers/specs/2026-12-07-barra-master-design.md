# Barra azioni del master per le creature (barra azioni, tappa 3) — design

Segue `2026-12-07-barra-azioni-bg3-design.md` (tappa 1) e `2026-12-07-effetti-attivi-design.md` (tappa 2).

## Perché

Il master oggi gestisce le creature dal dock: per far attaccare un goblin deve aprire Attacca, scrivere l'arma, guardare il danno nella scheda mostro e scriverlo. La barra a icone dei giocatori rende il turno rapido; il master la vuole uguale per i mostri ("anche il master ce la deve avere per i mostri").

## Obiettivi

- Quando tocca a una creatura con `monsterKey` del bestiario, il master vede la barra azioni con le azioni di quella creatura, lette dal bestiario 2024 (`data/monsters-2024.json`, sempre via `sanitizeMonster`).
- Stessi clic della barra del giocatore: attacco → finestra Attacca docked con bersagli; soffio/area → strumento Area poi Attacca; il resto → conferma/dichiarazione.
- **Danno precompilato con il danno medio** (deciso dall'utente, opzione A): "Scimitarra" apre Attacca con 5 nel campo danni, correggibile.

## Non obiettivi

- Nessun tiro automatico dei dadi.
- Nessuna gestione degli incantesimi del mostro uno per uno: "Incantesimi"/"Spellcasting" è una sola voce che mostra il testo nel riquadro descrittivo.
- Nessun calcolo di vantaggio, tiri salvezza dei bersagli o danni dimezzati: il master corregge il numero.
- Le creature senza `monsterKey` (fatte a mano) e i PNG con scheda del master restano sul dock attuale.

## Approcci

Uno solo sensato: **riusare la barra della tappa 1** (`ActionBarUI.render` con gli stessi gruppi e lo stesso `activate`), aggiungendo una funzione pura che costruisce i gruppi da un mostro invece che da una scheda. Scartati: una barra separata per il master (doppio codice, due comportamenti da tenere allineati) e il potenziamento del dock attuale (è proprio quello che la barra sostituisce).

## Comportamento

**Quale creatura** *(scelte di Claude)*: la barra agisce per **la creatura selezionata dal master** (`state.selectedDockId`, come già il dock del master). Quando il turno passa a una creatura (`advanceTurn`/`takeMyTurn`/turno precedente, solo sul client del master, stato locale), la selezione salta su di lei: così "segue il turno", e nel turno di un giocatore il master può selezionare un mostro per reazioni e leggendarie. Se la creatura selezionata ha `monsterKey` ed è viva, **la barra sostituisce tutto il dock del master** come per i giocatori (servizio: Attacca, Cura, Condizioni, Scheda mostro al posto di Scheda, Dadi, Note, Fine turno); altrimenti resta il dock attuale. Solo il master vede questa barra. La preferenza "Barra azioni" del menu vale anche per il master.

**Chi agisce**: attaccante del log, `turnUse` e `currentAction` sono della creatura mostrata, non di `myCombatantId`. `activate` e `spendResources` ricevono l'id di chi agisce; per i mostri non c'è nulla da spendere oltre al segnalino (niente slot, oggetti, usi).

**Gruppi**: Azioni (le azioni base di BASE_ACTIONS, come per i giocatori), Attacchi (le `actions` con tiro per colpire o tiro salvezza), Altre azioni (Multiattacco, le restanti `actions`), Bonus (`bonusActions`), Reazioni (`reactions`), Leggendarie (`legendaryActions`). Sul telefono le linguette seguono gli stessi gruppi.

**Lettura dell'azione** (funzione pura `monsterAction(entry)`, testata sui 331 mostri):
- costo: azione / bonus / reazione dal gruppo; leggendarie senza costo di segnalino;
- `Melee/Ranged Attack Roll: +N` → tipo attacco (`target`), bonus mostrato nel riquadro;
- danno medio = somma delle parti `N (XdY + Z) Tipo damage` non condizionali ("plus 7 (2d6) Fire damage" si somma; "plus … if …"/"when …" no) *(scelta di Claude)*; il testo completo resta nel riquadro;
- `Saving Throw: DC N` con un'area (`N-foot Cone/Line/Emanation/Sphere/Cube`) → piazzamento area (come gli incantesimi ad area della tappa 1, piedi → metri al mezzo metro come nel resto del bestiario), poi Attacca con i colpiti spuntati e il danno medio. Un'**Emanation** parte dalla creatura stessa, senza clic di piazzamento *(scelta di Claude)*;
- `Saving Throw` senza area → Attacca con il danno medio;
- "Recharge 5–6", "(3/Day)" ecc. nel nome: mostrati nel riquadro; nessun conteggio automatico;
- tutto il resto → dichiarazione (scrive l'azione come `currentAction`, come le azioni base).

**Multiattacco**: è un riquadro di dichiarazione (scrive "Multiattacco" come azione) e il numero di attacchi ("makes two attacks", "three", …) dà gli attacchi per azione del segnalino Azione ("1 di 2"), come l'Attacco extra dei giocatori. Senza numero riconosciuto: 1 (atteso per i testi strani, il segnalino è solo un promemoria). Non filtra gli attacchi mostrati. Il costo delle leggendarie ("Costs 2 Actions") sta solo nel riquadro.

**Icone** *(scelta di Claude)*: per nome dell'attacco: armi note → `weaponIcon` del catalogo (Scimitarra, Arco corto…); Bite/Morso → zanne; Claw/Artiglio → artigli; Tail, Slam/Fist, Tentacle, Sting, Gore/Horn, Breath, Spellcasting, Wing → un'icona ciascuno; altrimenti un'icona generica per mischia/distanza/tiro salvezza/altro. Le nuove icone (circa 12) entrano in `scripts/action-icons-src.json` e si rigenera `data/action-icons.json`. Galleria in `test/actionIcons.html` da far vedere all'utente.

**Segnalini del turno**: le creature hanno Azione/Bonus/Reazione come i giocatori (stesso `turnUse`, stesso reset in `advanceTurn`/`takeMyTurn`). Nessun contatore delle azioni leggendarie in questa tappa.

**Effetti (tappa 2)** *(scelta di Claude)*: la tappa 3 non crea effetti, perché le azioni dei mostri non hanno una durata strutturata. Limite accettato, da rivedere giocando.

**Ritratto/vita**: la barra del master mostra nome, ritratto e vita della creatura (il master vede sempre gli HP delle creature).

## Vincoli

Gli stessi della tappa 1: logica pura in `src/logic/monsterBar.js` con test in `test/monsterBar.html` (anche un giro su tutti i 331 mostri: nessuna eccezione, ogni azione ha un tipo), testi sempre via escape/`textContent`, nessun colore letterale né emoji, nessuna scrittura nel listener, `CLAUDE.md` aggiornato.

## Lasciato a chi costruisce

Le icone precise (con galleria per l'utente), le espressioni regolari della lettura, l'ordine dei riquadri dentro ogni gruppo.
