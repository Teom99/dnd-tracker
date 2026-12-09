# Reazioni nella barra azioni e nella scheda — design (approvato 2026-12-09)

**Perché:** le reazioni (Sentinella, Scudo…) oggi sono mescolate alle altre voci e si dimenticano.

**Approcci:** (A, scelto) ricavarle dal costo `reaction` già esistente; (B) un nodo `reactions` nella scheda: scartato, duplica le capacità e tocca import/export.

- **Barra del giocatore:** gruppo `reactions` ("Reazioni") dopo Capacità: ogni voce con `cost: 'reaction'` (capacità, incantesimi, oggetti), tolta dal suo gruppo. "Attacco di opportunità" sempre presente: apre Attacca e spende la reazione, non un attacco. Linguetta propria su telefono. Vale per chi vede la barra; dock classico e barra del master invariati.
- **Scheda, linguetta Capacità:** sezione "Reazioni" sopra "Capacità di classe", con le capacità che costano una reazione (catalogo o `bar`), e modulo "+ Aggiungi" che crea la capacità con `bar: {cost: 'reaction', icon: 'generic-feature'}` (senza `bar` se è già nel catalogo).
- **Catalogo:** Sentinella e altre reazioni comuni.
- **Non si fa:** modifiche al modello dati, a import/export, al recupero degli usi.
