# Tocco su un segnalino → Attacca/Cura — design (approvato 2026-12-09)

**Perché:** colpire o curare qualcuno che si vede sulla mappa deve costare un tocco, senza cercarlo tra i bersagli.

**Approcci:** (A, scelto) riusare la finestra Attacca/Cura docked, già sulla modalità giusta e con un interruttore; (B) mini-menu accanto al segnalino: scartato, un tocco in più ogni volta.

- Giocatore vivo, strumento Muovi: tocco su una creatura nemica viva → Attacca; su chiunque altro non suo → Cura; bersaglio già spuntato. Interruttore Attacca | Cura che conserva bersagli e testo.
- Il proprio segnalino e il proprio famiglio si selezionano e si muovono come prima, anche con un altro segnalino selezionato.
- A finestra aperta gli altri segnalini aggiungono/tolgono bersagli (già così). Anche fuori turno; non consuma segnalini.
- Invariati: master, personaggio a 0 PV, creature morte, altri strumenti, righe dell'iniziativa (da lì si vede il movimento altrui).
- **Non si fa:** modifiche al modello dati, consumo automatico dell'Azione.
