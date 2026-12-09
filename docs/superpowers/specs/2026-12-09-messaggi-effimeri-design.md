# Messaggi effimeri — design

## Perché

Al tavolo servono messaggi segreti, in tutte e due le direzioni: il master che dice a un solo giocatore "senti una voce", un giocatore che dice al master "provo a rubare la borsa senza che gli altri lo sappiano", e anche due giocatori che si accordano tra loro. Oggi tutto ciò che sta in `sessions/{code}` è leggibile da chiunque abbia il codice: un messaggio "nascosto dall'interfaccia" lì dentro non sarebbe privato.

## Obiettivi

- Chiunque sia in sessione (master o giocatore) scrive a chiunque altro sia in sessione.
- Il messaggio compare al destinatario come **riquadro in sovrimpressione che resta** finché lui non lo chiude o non risponde (non svanisce da solo come le notifiche).
- **Rispondi** manda la risposta al mittente (stesso meccanismo, con la citazione del messaggio a cui risponde) e chiude il proprio riquadro.
- **Effimero**: chiuso il riquadro, il messaggio è cancellato dal database. Nessuno storico, nessuna voce nel diario.
- **Privato davvero**: solo il destinatario può leggerlo, anche leggendo il database. I messaggi tra due giocatori il master **non** li vede (decisione dell'utente).
- Un messaggio arrivato mentre il destinatario era offline compare quando rientra nella sessione.

## Non obiettivi / anti-obiettivi

- Niente chat con storico, niente conversazioni di gruppo, niente messaggi a più destinatari insieme, niente notifiche fuori dal sito.
- Non si protegge il resto della sessione (rimandato dall'utente).
- Anti-obiettivo: un messaggio salvato sotto `sessions/{code}` o in un posto leggibile da altri; un riquadro che sparisce da solo o che viene chiuso da un ridisegno.

## Approcci (scelto: 1)

1. **Casella per persona e per sessione fuori da `sessions/`** — `whispers/{code}/{uid}/{msgId}`, regola Firebase: legge e cancella solo il destinatario, aggiunge chiunque abbia fatto l'accesso ma firmando con il proprio uid. Scelto.
2. Messaggi in `sessions/{code}` nascosti dall'interfaccia: leggibili da chiunque abbia il codice. Scartato.
3. Messaggi cifrati dentro la sessione: privati, ma serve uno scambio di chiavi. Troppo lavoro per lo stesso risultato. Scartato.
4. Messaggi volatili solo per chi è collegato (come i cursori): chi è offline o ricarica li perde. Scartato.

## Dati

```
whispers/{code}/{uid destinatario}/{pushId}/
  fromUid, fromName, text (≤ 500), createdAt (serverTimestamp),
  replyTo?: { text (≤ 140, citazione accorciata) }
```

Regola da aggiungere a mano in Console (come `plotGraphs`):

```json
"whispers": {
  "$code": {
    "$uid": {
      ".read": "auth != null && auth.uid === $uid",
      "$msg": {
        ".write": "auth != null && ((auth.uid === $uid && !newData.exists()) || (!data.exists() && newData.child('fromUid').val() === auth.uid))",
        ".validate": "!newData.exists() || (newData.child('text').isString() && newData.child('text').val().length > 0 && newData.child('text').val().length <= 500)"
      }
    }
  }
}
```

- Solo il destinatario legge la propria casella e cancella i propri messaggi; chiunque abbia fatto l'accesso **aggiunge** un messaggio nuovo (non modifica né cancella quelli esistenti) e solo con `fromUid` uguale al proprio uid: la firma non si può falsificare.
- Limite accettato: chiunque abbia fatto l'accesso e conosca codice e uid di qualcuno può scrivergli (tra amici è trascurabile). `fromName` è dichiarato da chi scrive; il nome mostrato si prende dalla sessione quando il mittente c'è (vedi sotto).
- Lettura sempre da una funzione di sanificazione pura (testo accorciato, campi tipizzati, voci rotte ignorate); testo sempre via `textContent`/escape.
- Un listener `onValue` su `whispers/{code}/{myUid}` aperto entrando in sessione, conservato e staccato come gli altri (`state._sessionUnsubs` o equivalente), staccato in `exitToHome`. Nessuna scrittura nel listener.

## Interfaccia

- **Scrivere**:
  - nell'**elenco dell'iniziativa**, su ogni riga di un **giocatore** (`type === 'player'`) che non è il proprio, un bottone a icona "Manda messaggio" (`aria-label` + `title`), in entrambe le densità; stesso schema del bottone ispirazione (delega in `renderInitiativeList`, evento `dnd:…` verso `app.js`, il clic non seleziona la riga);
  - una voce **"Messaggio"** nel menu, per tutti: foglio con l'elenco dei destinatari (il master, indicato come "Master", e i giocatori in sessione con il nome del personaggio, escluso sé stessi; niente creature né famigli), poi il foglio di scrittura. È l'unico modo per un giocatore di scrivere al master (il master non ha una riga nell'iniziativa).
  - Foglio di scrittura: "A: <nome>", area di testo (500 caratteri, contatore), Invia / Annulla. Invio vuoto disattivato.
- **Ricevere — un riquadro per persona** (decisione dell'utente): i messaggi ricevuti si raggruppano per mittente (`fromUid`). Ogni riquadro: testata "<nome del mittente>" + X, poi i testi di quel mittente in ordine di arrivo separati da un filetto sottile (ognuno con l'eventuale citazione "In risposta a: …"), in fondo **Rispondi**. I riquadri stanno in colonna in un angolo, **mai sovrapposti**, sopra la mappa e i pannelli, sotto i fogli modali; ordinati per il messaggio più vecchio di ciascun mittente.
  - **Al massimo 3 riquadri visibili su computer, 1 su telefono (≤760px)**; gli altri mittenti finiscono in una barra "+ altri N messaggi" che al clic apre l'elenco completo (scorrevole); richiusa torna alla barra.
  - Un messaggio nuovo da un mittente che ha già un riquadro aperto **entra in quel riquadro** (in fondo) e il riquadro fa un lampeggio breve (rispetta `prefers-reduced-motion`); un mittente nuovo crea un riquadro nuovo.
  - Restano finché l'utente non agisce; i ridisegni non li ricreano né li chiudono (il riquadro di un mittente resta lo stesso nodo, si aggiungono/tolgono solo i testi).
- **Colore del mittente** (richiesta dell'utente): se chi manda il messaggio ha scelto il colore dei propri dadi nella sessione (`sessions/{code}/diceColors/{uid}`, letto con `diceColorMap` come per i cursori), il riquadro porta quel colore (es. filetto o testata colorata, testo con l'inchiostro scelto da `inkFor` per il contrasto); se non l'ha scelto, il riquadro usa i colori del tema. Il colore si legge dalla sessione al momento della visualizzazione (non viaggia nel messaggio), quindi se il mittente cambia colore il riquadro si aggiorna.
- **Rispondi**: apre il foglio di scrittura verso il mittente con la citazione **dell'ultimo** messaggio del riquadro (solo quello, non la catena); dopo l'invio riuscito **tutti** i messaggi del riquadro si cancellano (riquadro chiuso). Se l'invio fallisce il riquadro resta.
- **Catena infinita** (decisione dell'utente): ogni risposta è un messaggio nuovo con il suo "Rispondi", quindi due persone possono continuare a rispondersi senza limite finché una non chiude. La citazione è sempre e solo il messaggio a cui si risponde.
- **Chiudi (X)**: cancella dal database tutti i messaggi di quel mittente mostrati nel riquadro; il riquadro sparisce subito.

## Scelte di Claude

- Nome del mittente: quello del suo personaggio nella sessione corrente se ha un combattente (`ownerUid`), "Master" se è il `masterUid`, altrimenti `fromName` del messaggio.
- I messaggi sono legati al codice della sessione: un messaggio della sessione A non compare nella sessione B. Restano nel database finché non vengono chiusi (anche dopo la fine della sessione); nessuna pulizia automatica.
- Testo massimo 500 caratteri; citazione massimo 140.
- Nessun suono; il riquadro appare con la stessa animazione discreta delle notifiche.
- Un giocatore con più personaggi in sessione compare una volta sola tra i destinatari (per uid, con il nome del primo personaggio).
- Ordine dei riquadri: `createdAt`; finché il server non l'ha risolto vale l'ora locale.
- Si può rispondere anche a chi nel frattempo è uscito dalla sessione: la casella è per uid, il messaggio arriva quando rientra.
- Regola mancante → messaggio chiaro ("Manca la regola di Firebase per i messaggi (vedi CLAUDE.md)"), mai un errore muto.

## Vincoli di progetto

Logica pura in `src/logic/` con test in pagina; dati in `src/data/`; UI in `src/ui/`; regole del progetto: solo variabili del tema, nessuna emoji, `icon()`, `aria-label`+`title` sui bottoni a icona, `askConfirm`/`openSheet` dei fogli (`dialogs.js`), `composedPath` per il clic fuori, ogni `onValue` conservato e staccato, `exitToHome` pulisce, nessuna scrittura nel listener; `CLAUDE.md` aggiornato (modello dati, regola, file).

## Lasciato a chi costruisce

Angolo e aspetto esatto dei riquadri, icona del bottone, ordine dei campi nel foglio, testo esatto delle etichette.
