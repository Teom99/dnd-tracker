# Effetti attivi sui segnalini (barra azioni, tappa 2) — design

Segue `2026-12-07-barra-azioni-bg3-design.md` (tappa 1, già su `main`). Quel documento diceva "dati sul combattente bersaglio": questo lo sostituisce (vedi Approcci).

## Perché

Durante il combattimento nessuno si ricorda chi ha addosso Benedizione, se Scudo è ancora attivo o su cosa sta concentrandosi il chierico. Il giocatore ha chiesto "qualcosa di grafico sulla mappa" per gli incantesimi come Scudo, Passo velato, Benedizione: un promemoria visibile a tutti, che scade da solo quando può e si toglie a mano quando no.

## Obiettivi

- Ogni incantesimo o capacità con durata (tutto tranne "Istantanea") lanciato dalla barra crea un **effetto** visibile a tutti: icona sul bordo del segnalino dei bersagli e riga nella card.
- Scadenza automatica per le durate in round/minuti; quelle lunghe restano finché qualcuno non le toglie.
- Concentrazione: una nuova concentrazione dello stesso combattente toglie la precedente.
- Gli incantesimi senza danni (Benedizione, Scudo della fede…) chiedono i bersagli come Attacca.

## Non obiettivi / anti-obiettivi

- **Solo promemoria** (deciso dall'utente): nessun numero cambia da solo. Scudo non alza la CA del combattente; la riga mostra al massimo una nota ("+5 CA"). Un effetto che modifica numeri sbagliati è peggio di nessun effetto.
- Nessun tiro salvezza di concentrazione automatico quando si subiscono danni.
- Nessuna condizione automatica (Blocca persone non mette "Paralizzato").
- Niente effetti per la barra del master: è la tappa 3 (ma il modello dati vale anche per le creature: `casterId` può essere una creatura).

## Approcci considerati

1. **Elenco di effetti della sessione — scelto dall'utente.** `sessions/{code}/effects/{id}`: un lancio = una voce con l'elenco dei bersagli. Scadenza, sostituzione della concentrazione e rimozione di un lancio sono la cancellazione di una voce: non può restare a metà.
2. Effetti dentro ogni combattente (`combatants/{id}/effects`): una copia per bersaglio; concentrazione e scadenza devono trovare e cancellare N copie, con il rischio di icone orfane se una scrittura fallisce. Scartato.

## Dati

```
sessions/{code}/effects/{pushId}/
  name          nome mostrato ("Benedizione")
  icon          nome in action-icons.json (o sch-<scuola>)
  school        scuola (colore) o null per capacità/oggetti
  casterId      combattente che l'ha lanciato
  casterName    nome al momento del lancio (resta leggibile se il combattente sparisce)
  ownerUid      uid di chi l'ha creato
  targets/{combatantId}: true
  concentration bool
  turnsLeft     intero ≥ 1, o null = nessuna scadenza automatica
  durationText  testo della durata ("1 minuto", "8 ore", "Finché non viene dissolto")
  note          testo breve opzionale ("+5 CA")
  createdAt     serverTimestamp
```

Dato di gioco a bassa frequenza: sta sotto `sessions/` come `templates/`. Ogni lettura passa da una funzione pura `sanitizeEffect` (chiunque autenticato scrive sotto `sessions/{code}`): testi accorciati, icona controllata come in `validBar`, `targets` solo chiavi stringa con `true`, `turnsLeft` intero 1–1000 o null.

## Durata → `turnsLeft`

Funzione pura `effectDuration(durationText)` che legge il testo IT (con fallback EN) del JSON degli incantesimi e degli `customSpells`:

| Testo | turnsLeft |
|---|---|
| Istantanea / Instantaneous | nessun effetto |
| N round | N |
| N minuti / minuto | N × 10 |
| ore, giorni, "Finché non viene dissolto", "Speciale", testo non riconosciuto | null (solo rimozione manuale) |

"Concentrazione, fino a …" e "Fino a …" si leggono come la durata che segue. La concentrazione viene dal campo `concentration` dell'incantesimo.

**Conteggio**: `turnsLeft` scende di 1 **all'inizio di ogni turno di chi l'ha lanciato** (dopo il lancio); a 0 l'effetto si cancella. Così Scudo (1 round) sparisce all'inizio del turno successivo di chi l'ha lanciato, qualunque sia l'ordine di iniziativa, e 1 minuto = 10 turni del lanciatore.

## Comportamento

**Creazione.** Alla conferma (mai al clic sull'icona), insieme al consumo di slot/segnalini già esistente (`spendResources`):
- incantesimi a bersaglio e di cura con durata (es. Blocca persone, Parola guaritrice no perché istantanea): effetto sui bersagli spuntati;
- **incantesimi senza danni** (oggi `confirm`): si apre la finestra Attacca docked **senza campo danni**, con il bottone "Lancia"; i bersagli si spuntano dall'elenco o cliccando i segnalini, come per Attacca. Gli incantesimi con gittata "Personale"/"Sé" hanno già spuntato chi lancia;
- **incantesimi ad area** con durata (Raggio di luna, Guardiani spirituali): l'effetto va su chi lancia (promemoria di concentrazione); i colpiti ricevono solo il danno. L'area sulla mappa resta lo strumento Area attuale;
- **capacità** del catalogo con durata (es. Ira): sul combattente stesso. Il catalogo (`actionCatalog.js`) riceve un campo opzionale `duration` (testo, letto con `effectDuration`) solo per le capacità che durano;
- **oggetti**: nessun effetto in questa tappa.

**Concentrazione e rilancio** *(scelte di Claude dopo la revisione)*. La creazione è una `runTransaction` su `sessions/{code}/effects` (`applyLocally: false`) con un updater puro `addEffect(effects, id, effect)`, non una `update()` con id presi dallo snapshot locale (con due client sarebbe vecchio). L'updater:
- se il nuovo effetto è a concentrazione, cancella gli effetti a concentrazione con lo stesso `casterId`;
- se lo stesso `casterId` ha già un effetto con lo stesso `name`, lo sostituisce (Scudo rilanciato, Benedizione rilanciata);
- effetti con lo stesso nome di lanciatori diversi convivono (due Benedizioni di due chierici = due icone).

**Bersagli** *(scelte di Claude)*. "Lancia" senza bersagli spuntati mette l'effetto su chi lancia: `targets` non è mai vuoto, e una voce senza bersagli validi è da cancellare. Gli incantesimi con gittata "Personale"/"Sé" (Scudo, Passo velato, Individuazione del magico…) non aprono la finestra "Lancia": restano sul foglio di conferma attuale e l'effetto va su chi lancia.

**Solo dalla barra** *(scelta di Claude)*: gli effetti nascono solo dai lanci confermati dalla barra azioni. Dock, selettore dell'azione della card e master (fino alla tappa 3) non ne creano.

**Nota.** Una piccola tabella `EFFECT_NOTES` (chiave dell'incantesimo SRD → testo) per i ~15 effetti più comuni (Scudo +5 CA, Scudo della fede +2 CA, Benedizione +1d4 a TxC e TS, Armatura magica CA 13 + Des, Velocità, Guida, Resistenza…). Nessuna nota per gli altri.

**Annulla.** L'"Annulla" del lancio cancella anche l'effetto creato. Limite accettato: non restituisce la concentrazione (o l'effetto rilanciato) che quel lancio aveva tolto.

**Scadenza.** In `advanceTurn` e `takeMyTurn` (`core.js`), dopo il successo e nello stesso try/catch del reset di `turnUse`: una `runTransaction` su `sessions/{code}/effects` con un updater puro `tickEffects(effects, newTurnId)` che scala `turnsLeft` degli effetti con `casterId === newTurnId` e cancella quelli a 0. Mai nel listener. "Turno precedente" non restituisce nulla. `tickEffects` guarda solo `newTurnId`: chi non riceve turni (creatura KO saltata, famiglio senza turno) non fa scadere i propri effetti, che restano finché qualcuno non li toglie *(scelta di Claude: limite accettato, la X c'è sempre)*.

**Annulla** cancella l'effetto per id, con una transazione che non fa nulla se la voce non c'è più.

**Rimozione manuale.** X sulla riga della card: chi ha creato l'effetto (`ownerUid`) e il master. Su un effetto con più bersagli la X toglie solo quel bersaglio; l'ultimo bersaglio tolto cancella la voce. Dalla card del lanciatore, la riga "Concentrazione: Benedizione" ha una X che cancella l'intera voce.

**Pulizia.**
- `removeCombatant`: toglie il combattente dai `targets`; cancella gli effetti di cui era il lanciatore. In più, in lettura, i bersagli che non esistono più si ignorano.
- "Resetta incontro": cancella `effects/`.
- Riposo breve: cancella gli effetti con `turnsLeft` non null. Riposo lungo: cancella tutti gli effetti tranne quelli con durata in giorni o "Finché non viene dissolto".

## Interfaccia

- **Segnalino**: fino a 3 cerchietti con icona sul bordo (posizione fissa, in alto a destra del token), colore della scuola (capacità: `--c-gold`), poi un cerchietto "+N". Chi lancia una concentrazione ha in più l'icona `concentration`. Sui token piccoli i cerchietti restano leggibili quando si zooma; dimensione rispetto al token da decidere in costruzione.
- **Card / dettaglio**: sezione "Effetti" con una riga per effetto: icona, nome, nota, "da Lyra", quanto manca ("3 turni di Lyra", "8 ore", "finché non viene dissolto"), X se si può togliere. Sulla card del lanciatore, "Concentrazione: <nome>".
- **Barra azioni**: nessun cambiamento visivo oltre alla finestra "Lancia" senza danni.
- Visibilità: tutti vedono tutti gli effetti (anche sulle creature nemiche): sono informazioni dichiarate al tavolo.

## Vincoli di progetto

Nessuna scrittura nel listener; `runTransaction` con `applyLocally: false` dove si legge-e-scrive; testi sempre via escape/`textContent`; nessun colore letterale (i colori delle scuole sono dati: `SCHOOLS`); nessuna emoji; logica pura in `src/logic/effects.js` con test in `test/effects.html`; `CLAUDE.md` aggiornato (modello dati, file, invarianti).

## Lasciato a chi costruisce

Dimensioni e posizione esatta dei cerchietti sul segnalino; l'elenco preciso di `EFFECT_NOTES` e delle capacità con `duration`; come si presenta la finestra "Lancia" (purché riusi la finestra Attacca docked).
