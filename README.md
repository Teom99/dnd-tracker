# ⚔ D&D Combat Tracker

Un tracker di combattimento interattivo per Dungeons & Dragons 5e, progettato per gestire sessioni multiplayer con supporto per master e giocatori.

## Caratteristiche

- **Autenticazione multi-utente**: Accedi con Google o continua come ospite; possibilità di upgrade da ospite a Google senza perdere dati
- **Sessioni multiplayer**: Il master crea la sessione, i giocatori si uniscono con un codice; rejoin automatico al reload
- **Gestione dei combattimenti**: Tracker dei turni, iniziativa, punti vitali, condizioni e azioni dichiarate
- **Griglia di battaglia**: Posiziona token sulla griglia quadrata (1 casella = 1 m), in 2D o in 3D; muri, aree, nebbia di guerra; distanze calcolate automaticamente; token morti in grigio con teschio
- **Schede personaggio**: Abilità, skill, tiri salvezza, slot magia, attacchi, incantesimi, inventario, death saves — sincronizzate in real-time con il combattente
- **Slot incantesimo**: Counter numerico +/− per gli slot usati, max editabile inline; modificatore extra per CD e bonus attacco magia
- **Libreria personaggi**: Salva e carica personaggi/creature per sessioni future
- **Gestione delle creature**: Il master può aggiungere creature dalla libreria e controllarle in combattimento
- **Sincronizzazione in tempo reale**: Tutti i partecipanti vedono gli aggiornamenti istantaneamente grazie a Firebase
- **Scritture concorrenti sicure**: `runTransaction` su HP, slot incantesimo e cambio turno per evitare race condition in multi-client
- **Notifiche eventi**: Popup per danni/cure subiti dal proprio personaggio
- **Log eventi**: Cronologia in tempo reale di danni, cure, KO, revive, cambi turno, condizioni, entrata/uscita combattenti

## Struttura del Progetto

```
├── index.html            # Struttura delle viste
├── app.js                # Entry point: event listeners top-level, orchestrazione viste
├── boot.js               # Prima di tutto: tema, avviso se l'app non parte, service worker
├── sw.js                 # App installabile: copia dei file per quando la rete manca
├── config.js             # Configurazione Firebase (pubblica: mai segreti qui)
├── database.rules.json   # Regole del database
├── styles/               # Fogli di stile (temi chiaro e notte)
├── src/
│   ├── logic/            # Regole di gioco e calcoli, senza DOM (provati in test/)
│   ├── data/             # Lettura e scrittura su Firebase
│   ├── ui/               # Pezzi dell'interfaccia
│   ├── views/            # Schermate e finestre
│   └── utils/            # Stato, tema, icone, caricamento
├── data/                 # Incantesimi, bestiario, icone delle azioni
├── vendor/three/         # three.js per la mappa 3D
├── scripts/              # Prova a fumo, prestazioni, generazione dei dati
└── test/                 # Pagine di prova (sh test/run.sh)
```

## Come Iniziare

### Prerequisiti
- Un browser moderno con supporto JavaScript ES6+
- Accesso a Internet (per Firebase)
- Account Google (opzionale, per persistenza dati)

### Installazione

1. Clona o scarica il progetto
2. Configura le credenziali Firebase in `config.js`
3. Copia `database.rules.json` nelle regole del Realtime Database (Console Firebase)
4. Avvia un server statico, per esempio `python3 -m http.server 8000`, e apri `http://localhost:8000` — nessun build step (aprendo il file direttamente i moduli non partono)

### Prima Sessione

**Per il Master:**
1. Accedi con Google o come ospite
2. Crea una nuova sessione
3. Aggiungi creature dalla libreria o manualmente
4. Condividi il codice sessione con i giocatori

**Per i Giocatori:**
1. Accedi con Google o come ospite
2. Entra nella sessione con il codice del master
3. Seleziona o crea il tuo personaggio
4. Posiziona il tuo token sulla griglia

## Funzionalità Principali

### Combattimento
- Turni automatici ordinati per iniziativa
- HP con notifiche popup per danni/cure ricevuti
- Player KO restano nel turno per i death saves (regole 2024: 3 successi = stabile, 20 naturale = 1 PF)
- Creature KO saltate automaticamente nel turno
- Condizioni applicabili a ogni combattente (avvelenato, stordito, ecc.)
- Azioni dichiarate visibili a tutti in real-time

### Griglia di Battaglia
- Griglia quadrata interattiva (20×20 di partenza, 1 casella = 1 m), anche in 3D
- Token selector bar per posizionare/spostare i token
- Distanze calcolate automaticamente al click su un token
- Token morti visualizzati in grigio con teschio; token del proprio personaggio selezionato con bordo verde

### Scheda Personaggio
- Abilità, skill (3 livelli di competenza), tiri salvezza con toggle
- Slot incantesimo per livello con counter +/− e max editabile; modificatore extra per CD e bonus attacco
- Attacchi, incantesimi per livello (con prepared toggle), cantrip, inventario
- Death saves con tracking successi/fallimenti
- Sincronizzazione automatica CA e HP max al combattente in real-time

### Notifiche e Log
- Popup per danni/cure ricevuti dal proprio personaggio
- Log condiviso in real-time con tutti gli eventi di combattimento
- Cancellazione log disponibile per il master

## Tecnologie Utilizzate

- **Frontend**: HTML5, CSS3, JavaScript ES6+ (ES modules nativi, no bundler)
- **Database**: Firebase Realtime Database
- **Autenticazione**: Firebase Authentication (Google + anonima)
- **Font**: Google Fonts (Alegreya, Alegreya SC)
- **Deploy**: GitHub Pages

## Roadmap e Miglioramenti Futuri

Vedi [TODO.txt](TODO.txt) per le funzionalità pianificate e i bug noti.

## Crediti

Icone da [game-icons.net](https://game-icons.net), licenza [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Elenco e autori in [CREDITS.md](CREDITS.md).

## Licenza

Vedi il file [LICENSE](LICENSE) per i dettagli.
