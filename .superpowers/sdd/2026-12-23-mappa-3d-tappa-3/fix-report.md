# Correzioni della revisione finale (nebbia)

1. Accensione con creature sulla mappa: `turnFogOn` (src/views/fog.js) chiede; "Sì" scrive `fog/on` e `seen/*` in una update; annulla lascia spenta.
2. Attore nascosto (`isHidden`): niente "con <azione>" su danni/cure; "lancia un incantesimo" / "agisce" per lanci, usi, azioni base; anche la voce di "Annulla" non nomina l'azione.
3. Maiuscola: già presente in `Session.addLogEvent` (vale anche per addActionLog e per la notifica, che mostra `entry.message`). Nessuna modifica; non testata (serve Firebase).
4. Mossa rifiutata solo per ciò che il giocatore non vede: notifica "Qualcosa blocca il passaggio".
5. Nulla in vista: "Nebbia attiva: nessun personaggio in vista" nel suggerimento della mappa, visibile anche su telefono.

Test: test/run.sh tutte le pagine verdi (poi rilanciate quelle di mappa dopo l'ultima modifica CSS/classe); smoke.sh ok (12 scenari, 2 errori noti), eseguito prima dell'ultima modifica CSS/classe.
`test/fog.html` ora gira in tempo reale (col tempo virtuale non finiva).

Aperto: `effects/*/casterName` mostra il nome di una creatura nascosta ai giocatori (fuori dai cinque punti).
