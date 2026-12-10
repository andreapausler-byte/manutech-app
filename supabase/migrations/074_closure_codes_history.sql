-- ════════════════════════════════════════════════════════════════════
-- 074 (dati, facoltativo) — Codici di chiusura per le chiusure vecchie
-- ════════════════════════════════════════════════════════════════════
--
-- DA ESEGUIRE DOPO 074_closure_codes.sql. Non è una migration di schema:
-- è un passaggio di dati che si può saltare, rifare o annullare.
--
-- Cosa fa: dà causa e azione «a pulsanti» alle 198 chiusure scritte a mano
-- prima della v5.49, così il pannello «Cause dei guasti» e l'avviso
-- «stesso guasto entro 30 giorni» partono con lo storico invece che da zero.
--
-- Come è stato fatto (10/12/2026): letti tutti i 207 testi di chiusura
-- (closure_root_cause, closure_action), classificati uno per uno a mano.
-- Regole:
--   · conta la parola del tecnico: se ha scritto «Usura», è usura;
--   · allentato, spostato, starato, impostazione sbagliata → regolazione;
--   · sporco, ghiaccio, corpi estranei, modifiche e migliorie, cause
--     sconosciute → altro (l'azione dice il resto);
--   · se una delle due manca nel testo resta NULL: non si inventa.
-- Esclusi 9 ticket (in fondo): «nd», rimandi ad altri ticket, una riaperta.
--
-- Cosa NON tocca:
--   · i testi: closure_root_cause e closure_action restano come sono;
--   · le chiusure che hanno già un codice (scelto in app dopo la 074);
--   · le segnalazioni non risolte o chiuse;
--   · updated_at: il trigger trg_reports_updated è spento SOLO dentro
--     questa transazione. Senza, 198 segnalazioni vecchie risulterebbero
--     «aggiornate oggi» (ordinamento delle liste, KPI, data di chiusura
--     di ripiego in lib/closure.js).
--
-- I codici escono con closure_codes_source = 'storico': in console, sulla
-- chiusura, compare «Dedotte dal testo — giuste?» con Sì / Correggi.
--
-- Totali: causa usura 90 · altro 33 · regolazione 30 · elettrico 25 ·
--         rottura 14 · errore_uso 5 · (nessuna) 1
--         azione sostituito 102 · regolato 28 · riparato 24 · altro 15 ·
--         pulito 14 · ripristinato 8 · (nessuna) 7
--
-- Annullare (solo questi, non quelli scelti in app):
--   BEGIN;
--   ALTER TABLE public.reports DISABLE TRIGGER trg_reports_updated;
--   UPDATE public.reports SET closure_cause_code = NULL,
--          closure_action_code = NULL, closure_codes_source = NULL
--    WHERE closure_codes_source = 'storico';
--   ALTER TABLE public.reports ENABLE TRIGGER trg_reports_updated;
--   COMMIT;
-- ════════════════════════════════════════════════════════════════════

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'reports'
       AND column_name = 'closure_codes_source'
  ) THEN
    RAISE EXCEPTION 'Esegui prima 074_closure_codes.sql';
  END IF;
END $$;

ALTER TABLE public.reports DISABLE TRIGGER trg_reports_updated;

UPDATE public.reports r
   SET closure_cause_code   = v.cause,
       closure_action_code  = v.action,
       closure_codes_source = 'storico'
  FROM (VALUES
  ('TK-26065-04', 'rottura'    , 'sostituito'  ),  -- Rottura / Sostituzione
  ('TK-26082-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / Sostituzione oring
  ('TK-26085-01', 'usura'      , 'sostituito'  ),  -- Usura / smontato encoder, sfilato albero con cuscinetti usurati
  ('TK-26085-02', 'altro'      , 'altro'       ),  -- Più controllo sulla portata / montato misuratore di portata
  ('TK-26091-03', 'usura'      , 'sostituito'  ),  -- Usura tenute valvola / sostituita la valvola
  ('TK-26092-01', 'usura'      , 'sostituito'  ),  -- Usura da lavori / sostituito con uno nuovo
  ('TK-26098-01', 'elettrico'  , NULL          ),  -- Modulo CP 343-1 e cavo ethernet / (azione non scritta)
  ('TK-26098-02', 'rottura'    , 'riparato'    ),  -- Dissaldato rullo da albero / riposizionato e saldato
  ('TK-26100-01', 'elettrico'  , 'ripristinato'),  -- MODBUS checkmat non avviato / riavvio a caldo controller
  ('TK-26100-02', 'altro'      , NULL          ),  -- Ipotesi: orientamento bottiglie dopo telecamera / (nessuna azione)
  ('TK-26103-01', 'elettrico'  , 'ripristinato'),  -- Encoder schiumino allarme 31 / spento 4 minuti e resettato
  ('TK-26103-02', 'rottura'    , 'sostituito'  ),  -- Guarnizione housing filtro vapore rotta / sostituita
  ('TK-26103-03', 'elettrico'  , 'ripristinato'),  -- Dopo il blackout / sonda scollegata e ricollegata
  ('TK-26105-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituite parti lesionate
  ('TK-26105-02', 'usura'      , 'pulito'      ),  -- usura / smontato e pulito
  ('TK-26105-03', 'altro'      , 'pulito'      ),  -- Sporco che si accumula / lavati nastri e guide
  ('TK-26106-01', 'altro'      , 'altro'       ),  -- Pannello non alimentato dal quadro / montato sezionatore
  ('TK-26107-01', NULL         , 'regolato'    ),  -- (causa: «O») / serraggio manicotti
  ('TK-26107-03', 'usura'      , 'regolato'    ),  -- Usura / registrazione tendi catena
  ('TK-26110-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26111-02', 'rottura'    , 'sostituito'  ),  -- Scoppio bottiglia / nuovo ricambio in plexiglas
  ('TK-26111-03', 'usura'      , 'sostituito'  ),  -- Usura, perdita aria / sostituito pressostato Festo
  ('TK-26112-01', 'altro'      , 'altro'       ),  -- Spostamento per tubazione glicole / spostamento
  ('TK-26112-04', 'usura'      , 'sostituito'  ),  -- Usura / Sostituito
  ('TK-26112-05', 'rottura'    , 'sostituito'  ),  -- Probabile botta nello schermo / sostituito
  ('TK-26114-01', 'usura'      , 'sostituito'  ),  -- Ossidazione per acqua / sostituiti e ingrassati
  ('TK-26117-01', 'elettrico'  , 'altro'       ),  -- Contatti non conformi / risolto dal tecnico PTS
  ('TK-26118-01', 'regolazione', 'regolato'    ),  -- Hertz non corretti / aggiustamento Hertz
  ('TK-26118-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituito cuscinetto del rullo
  ('TK-26118-03', 'elettrico'  , 'sostituito'  ),  -- Assorbimento anomalo motore / sostituito fusibile
  ('TK-26120-01', 'altro'      , 'pulito'      ),  -- Forse mancata pulizia linea / pulizia linea mosto
  ('TK-26120-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituito con uno nuovo
  ('TK-26124-01', 'usura'      , 'sostituito'  ),  -- Usura componenti elettrici / sostituiti componenti
  ('TK-26124-02', 'usura'      , 'sostituito'  ),  -- Usura / sostituito pannello e poi altro
  ('TK-26124-03', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26125-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituito cavo lesionato
  ('TK-26127-01', 'altro'      , 'ripristinato'),  -- Software di connessione / aprire Anydesk e OK
  ('TK-26127-03', 'altro'      , 'riparato'    ),  -- Connettori aria-acqua difettosi / manutenzione connettori
  ('TK-26128-01', 'altro'      , 'altro'       ),  -- Acqua legata alla Kosme / sdoppiata alimentazione
  ('TK-26131-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26131-03', 'usura'      , 'sostituito'  ),  -- Usura valvola / sostituita, vecchia in revisione
  ('TK-26132-01', 'usura'      , 'sostituito'  ),  -- Usura regolatore Festo / sostituito
  ('TK-26132-02', 'elettrico'  , 'sostituito'  ),  -- Neon fulminati / sostituito uno starter
  ('TK-26133-01', 'regolazione', 'regolato'    ),  -- Pesa cartoni non calibrata / calibrazione
  ('TK-26133-02', 'regolazione', 'regolato'    ),  -- Raccorderia lenta / ristretti raccordi
  ('TK-26133-03', 'elettrico'  , 'regolato'    ),  -- Errori di comunicazione / modificato trigger (Beertec)
  ('TK-26133-04', 'altro'      , 'pulito'      ),  -- Bullone incastrato nella guida / tolto, nastro ispezionato
  ('TK-26133-06', 'altro'      , 'sostituito'  ),  -- Ruota non adatta al lavoro / Sostituzione
  ('TK-26133-07', 'usura'      , 'sostituito'  ),  -- Innesti rapidi usurati / sostituiti con tappi
  ('TK-26134-06', 'elettrico'  , 'riparato'    ),  -- Filo staccato dalla morsettiera / ricollegato
  ('TK-26138-02', 'usura'      , NULL          ),  -- Usura pompe, minimo fiamma alto / (nessuna azione)
  ('TK-26138-03', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26139-01', 'altro'      , 'pulito'      ),  -- Ghiaccio / tolto il ghiaccio e rimontato
  ('TK-26139-02', 'regolazione', 'pulito'      ),  -- Forse troppo stretti / pulizia
  ('TK-26140-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituiti
  ('TK-26140-02', 'regolazione', 'regolato'    ),  -- Impostazione ricetta errata / cambiata lunghezza cartone
  ('TK-26140-03', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituite parti rotte
  ('TK-26141-01', 'rottura'    , 'sostituito'  ),  -- Rottura guarnizione / sostituita basetta e guarnizione
  ('TK-26142-01', 'usura'      , 'sostituito'  ),  -- Usura (correnti galvaniche) / sostituiti collettore e pressostati
  ('TK-26142-03', 'altro'      , 'pulito'      ),  -- Filtro sporco / pulito con aria compressa
  ('TK-26145-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26146-01', 'elettrico'  , 'riparato'    ),  -- Elettrovalvole Festo / comando spostato su porta libera
  ('TK-26146-02', 'usura'      , 'regolato'    ),  -- Usura polizene applicatore / angolo svitamento 170°→125°
  ('TK-26147-01', 'altro'      , 'ripristinato'),  -- Compressore fermo / riavviato
  ('TK-26147-02', 'regolazione', 'riparato'    ),  -- Bullone allentato / raddrizzate pinze, sostituito bullone
  ('TK-26148-01', 'elettrico'  , 'sostituito'  ),  -- Sbalzo di tensione / sostituita elettrovalvola
  ('TK-26149-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26149-03', 'regolazione', 'sostituito'  ),  -- Viti e bulloni allentati / sostituiti 4 bulloni M6
  ('TK-26149-04', 'usura'      , 'sostituito'  ),  -- Campanelle usurate / sostituita con quella di riserva
  ('TK-26155-01', 'errore_uso' , 'riparato'    ),  -- Errato montaggio / rimontato spessore mancante
  ('TK-26155-03', 'usura'      , 'riparato'    ),  -- usura / testa nastrante in revisione alla CIMA
  ('TK-26159-01', 'altro'      , NULL          ),  -- Alghe, acqua non trattata / (consiglio, nessuna azione)
  ('TK-26160-01', 'regolazione', 'regolato'    ),  -- Staffa sensore fuori registro / riposizionato sensore
  ('TK-26160-02', 'usura'      , 'sostituito'  ),  -- Usura da lavori / sostituita bacchetta valvola e bobine
  ('TK-26160-03', 'altro'      , 'pulito'      ),  -- Qualcosa impediva il lavoro / smontati e puliti
  ('TK-26160-04', 'regolazione', 'regolato'    ),  -- Lamierini spostati dalle vibrazioni / allontanati
  ('TK-26160-05', 'altro'      , 'pulito'      ),  -- Mancata pulizia vasche centrifuga / pulizia
  ('TK-26160-06', 'regolazione', 'regolato'    ),  -- Perno allentato dalle vibrazioni / avvitato
  ('TK-26161-01', 'elettrico'  , 'sostituito'  ),  -- Componente vecchio, falsi segnali / sostituito connettore
  ('TK-26161-04', 'altro'      , 'altro'       ),  -- Lampada non accessibile a Rentokil / spostata
  ('TK-26162-01', 'regolazione', 'riparato'    ),  -- Allentamento da vibrazioni / pezzi ritrovati e rimontati
  ('TK-26162-03', 'elettrico'  , 'sostituito'  ),  -- Sbalzi di tensione / sostituite schede
  ('TK-26162-04', 'regolazione', 'sostituito'  ),  -- Vite allentata, steli piegati / sostituito pistone
  ('TK-26162-05', 'regolazione', 'regolato'    ),  -- Stampante da ricalibrare / regolato il getto
  ('TK-26162-07', 'regolazione', 'regolato'    ),  -- Vibrazioni / riposizionato sensore 187B5
  ('TK-26162-09', 'regolazione', 'regolato'    ),  -- Portata pompa troppo alta / abbassata
  ('TK-26166-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26167-02', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26167-03', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituite guarnizioni cilindro
  ('TK-26168-02', 'usura'      , 'sostituito'  ),  -- Usura paraolio / sostituito
  ('TK-26168-03', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituite parti rotte
  ('TK-26169-01', 'usura'      , 'riparato'    ),  -- Usura / ricentrato albero e saldato
  ('TK-26170-01', 'usura'      , 'sostituito'  ),  -- Usura / sostituito con nuovo
  ('TK-26174-01', 'errore_uso' , 'altro'       ),  -- Forse cartuccia montata male / verifica, niente di anomalo
  ('TK-26174-03', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26175-01', 'usura'      , 'sostituito'  ),  -- usura / sostituzione
  ('TK-26175-03', 'usura'      , 'sostituito'  ),  -- Usura / Sostituito
  ('TK-26177-01', 'usura'      , 'sostituito'  ),  -- Usura / sostituiti sensori porta
  ('TK-26180-01', 'usura'      , 'sostituito'  ),  -- Usura / sostituzione particolari
  ('TK-26180-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / Sostituita
  ('TK-26183-01', 'regolazione', 'regolato'    ),  -- Vibrazioni del furgone / viti serrate con frenafiletti
  ('TK-26184-02', 'rottura'    , 'riparato'    ),  -- Vibrazioni / risaldato
  ('TK-26184-03', 'altro'      , 'pulito'      ),  -- Bottiglie rotte a monte / tolti i vetri sotto il nastro
  ('TK-26187-02', 'regolazione', 'regolato'    ),  -- Dado allentato dalle vibrazioni / riposizionato e serrato
  ('TK-26188-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26189-01', 'regolazione', 'sostituito'  ),  -- Allentamento nel trasporto / viti nuove e frenafiletti
  ('TK-26189-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituite pompe speck e tubi
  ('TK-26189-03', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26190-01', 'regolazione', 'regolato'    ),  -- Vite spostata / regolata con la bottiglia
  ('TK-26190-02', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26191-01', 'usura'      , 'sostituito'  ),  -- Acqua dal pressacavo rovinato / sostituiti servocomando e guarnizione
  ('TK-26191-02', 'elettrico'  , 'sostituito'  ),  -- Scaricata / sostituita con una nuova
  ('TK-26191-03', 'rottura'    , 'sostituito'  ),  -- Urto / sostituita la protezione
  ('TK-26197-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituiti i filtri
  ('TK-26198-01', 'altro'      , 'pulito'      ),  -- Sporcizia / pulito il sensore
  ('TK-26199-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituiti i tubi bucati
  ('TK-26201-01', 'elettrico'  , 'sostituito'  ),  -- Rottura elettronica / sostituito componente
  ('TK-26202-01', 'regolazione', 'regolato'    ),  -- Inverter pompe speck settato male / settate velocità
  ('TK-26203-01', 'altro'      , 'altro'       ),  -- Causa sconosciuta (blackout?) / risolto da solo
  ('TK-26203-02', 'elettrico'  , 'ripristinato'),  -- Black-out / riattivati gli ausiliari
  ('TK-26203-03', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26203-05', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / Sostituzione
  ('TK-26205-01', 'regolazione', 'regolato'    ),  -- Inverter pompe speck impostato male / abbassate velocità
  ('TK-26208-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26208-02', 'regolazione', 'riparato'    ),  -- Sensore di minimo al limite / cuscinetti e vite sistemati
  ('TK-26209-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26209-02', 'altro'      , 'altro'       ),  -- Sezionatore irraggiungibile / spostato
  ('TK-26210-01', 'usura'      , 'sostituito'  ),  -- Usura / sostituzione
  ('TK-26212-01', 'altro'      , 'sostituito'  ),  -- Guarnizioni non adatte al vapore / cambiato materiale
  ('TK-26215-01', 'rottura'    , 'sostituito'  ),  -- Catena rovinata dai tappi bloccati / catena nuova
  ('TK-26216-01', 'errore_uso' , 'sostituito'  ),  -- Viti spanate con attrezzi sbagliati / sostituite
  ('TK-26216-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituito con uno nuovo
  ('TK-26218-01', 'usura'      , 'sostituito'  ),  -- Usura / sostituzione
  ('TK-26219-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26229-01', 'rottura'    , 'sostituito'  ),  -- Rottura motovariatore / motore sotto inverter al suo posto
  ('TK-26230-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituita
  ('TK-26230-02', 'regolazione', 'regolato'    ),  -- Tank urtato e fuori sede / pesa ricalibrata
  ('TK-26231-01', 'usura'      , 'regolato'    ),  -- Usura / spostato il fine corsa
  ('TK-26232-01', 'errore_uso' , 'altro'       ),  -- Barriera con tempo di esclusione / nessuna modifica, istruire operatori
  ('TK-26232-02', 'altro'      , 'riparato'    ),  -- Sconosciuta / manutenzione sistema Poondorf
  ('TK-26233-02', 'usura'      , 'sostituito'  ),  -- Erosione nel tempo / cambiata guarnizione
  ('TK-26233-03', 'elettrico'  , 'riparato'    ),  -- Filo staccato in morsettiera / serraggio
  ('TK-26236-01', 'regolazione', 'regolato'    ),  -- Finecorsa spostato / nuova regolazione
  ('TK-26237-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituita
  ('TK-26238-01', 'altro'      , 'pulito'      ),  -- Pulizia / puliti e lubrificati i bracci del robot
  ('TK-26239-01', 'rottura'    , NULL          ),  -- Saldatura rovinata / (nessuna azione)
  ('TK-26242-01', 'usura'      , NULL          ),  -- Tubo vecchio / (nessuna azione)
  ('TK-26243-01', 'altro'      , 'pulito'      ),  -- Sporco teneva il pedale / pedaliera pulita
  ('TK-26244-01', 'usura'      , 'riparato'    ),  -- Supporti di plastica seccati / messe due fascette
  ('TK-26245-01', 'usura'      , 'riparato'    ),  -- Corrosione dal lavaggio pavimenti / staffe in acciaio
  ('TK-26245-02', 'usura'      , 'sostituito'  ),  -- Gomma forata / sostituiti i pulsanti
  ('TK-26246-01', 'rottura'    , 'riparato'    ),  -- Si piega con scatole storte / raddrizzato
  ('TK-26250-01', 'rottura'    , 'riparato'    ),  -- Bancale spostato in traslazione / ripristinate barriera e canala
  ('TK-26250-02', 'errore_uso' , 'riparato'    ),  -- Errato attrezzaggio / raddrizzate parti, sostituito sensore
  ('TK-26251-02', 'usura'      , 'riparato'    ),  -- Usura saldatura / smontata e saldata
  ('TK-26253-01', 'altro'      , 'altro'       ),  -- Miglioria piastra / curva nuova in acciaio
  ('TK-26253-02', 'usura'      , 'sostituito'  ),  -- Usura / sostituite 2 ruote dentate
  ('TK-26254-01', 'altro'      , 'sostituito'  ),  -- Cartone si alzava e inceppava / sostituiti rullo e vite
  ('TK-26254-02', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26260-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituito
  ('TK-26264-01', 'regolazione', 'regolato'    ),  -- Min/max pressione errati / ricalibrate valvole Gemu
  ('TK-26264-02', 'usura'      , 'sostituito'  ),  -- Usura guarnizioni scarico trebbie / sostituite
  ('TK-26265-01', 'elettrico'  , 'pulito'      ),  -- Lubrificante sul connettore / asciugato e pulito
  ('TK-26265-02', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituito
  ('TK-26271-01', 'elettrico'  , 'sostituito'  ),  -- Accensioni ripetute / sostituito fusibile 1A
  ('TK-26272-02', 'rottura'    , 'riparato'    ),  -- Madrevite piegata da un pallet / pezzi da linea dismessa
  ('TK-26272-03', 'elettrico'  , 'riparato'    ),  -- Morsetti non stretti / fili ricollegati e serrati
  ('TK-26273-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26273-03', 'elettrico'  , 'riparato'    ),  -- Fili staccati dal collettore / serrati, pressacavo rimontato
  ('TK-26274-01', 'altro'      , 'altro'       ),  -- Calo pressione acqua a monte / non si è più presentato
  ('TK-26280-01', 'elettrico'  , 'altro'       ),  -- Perdita segnale per vibrazioni / tecnico non trova anomalie
  ('TK-26282-01', 'usura'      , NULL          ),  -- Usura / comprato uno nuovo come scorta
  ('TK-26285-01', 'usura'      , 'sostituito'  ),  -- Usura dei componenti / sostituzione
  ('TK-26285-03', 'elettrico'  , 'riparato'    ),  -- Filo staccato nel quadro / serraggio fili
  ('TK-26287-01', 'altro'      , 'altro'       ),  -- Problema non segnalato sulle bottiglie litro / ricontrollati sensori
  ('TK-26288-01', 'regolazione', 'regolato'    ),  -- Ghiera allentata dalle vibrazioni / serrata
  ('TK-26293-01', 'regolazione', 'regolato'    ),  -- Sensore calibrato male / sistemata posizione
  ('TK-26294-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituito il rullo
  ('TK-26299-01', 'usura'      , 'sostituito'  ),  -- Sensore consumato dal malto / sostituito
  ('TK-26299-02', 'regolazione', 'regolato'    ),  -- Calibrazione persa spostando il cavalletto / ricalibrata
  ('TK-26299-03', 'usura'      , 'sostituito'  ),  -- Guarnizione non chiudeva / pulito e sostituite
  ('TK-26303-01', 'regolazione', 'regolato'    ),  -- Allentamento da vibrazioni / rimontata e stretta
  ('TK-26305-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituita valvola
  ('TK-26308-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26310-01', 'altro'      , 'riparato'    ),  -- Modifiche nel tempo / cavità chiuse con piastre
  ('TK-26315-01', 'usura'      , 'sostituito'  ),  -- Usura / sostituito tubo caldaia-canna fumaria
  ('TK-26316-01', 'usura'      , 'sostituito'  ),  -- Usura da mosto e CIP / sostituite guarnizioni
  ('TK-26321-01', 'usura'      , 'sostituito'  ),  -- Usura / sostituzione motore
  ('TK-26322-01', 'altro'      , 'altro'       ),  -- Mancanza acqua nelle batterie / aggiunta acqua
  ('TK-26323-01', 'usura'      , 'sostituito'  ),  -- Usura / Sostituzione
  ('TK-26323-05', 'elettrico'  , 'sostituito'  ),  -- Fusibile bruciato / sostituiti fusibile e lampada
  ('TK-26328-01', 'usura'      , 'sostituito'  ),  -- Usura da lavoro / sostituito regolatore, pulite guide
  ('TK-26330-01', 'usura'      , 'sostituito'  ),  -- Usura (preventiva) / sostituite guarnizioni
  ('TK-26330-02', 'usura'      , 'sostituito'  ),  -- Usura nel tempo / sostituite guarnizioni
  ('TK-26334-02', 'usura'      , 'sostituito'  ),  -- Usura / sostituito con uno nuovo
  ('TK-26337-01', 'altro'      , 'ripristinato'),  -- Causa da chiedere a Proservice / riavvio forzato pompa 2
  ('TK-26337-02', 'elettrico'  , 'ripristinato'),  -- Comunicazione sensore-PLC / spento e riacceso
  ('TK-26338-01', 'regolazione', 'regolato'    )   -- Piastrino del sensore spostato / rimesso in posizione
  ) AS v(display_id, cause, action)
 WHERE r.display_id = v.display_id
   AND r.status IN ('risolta', 'chiuso')
   AND r.closure_cause_code IS NULL
   AND r.closure_action_code IS NULL
   AND r.closure_codes_source IS NULL;

ALTER TABLE public.reports ENABLE TRIGGER trg_reports_updated;

COMMIT;

-- Esclusi apposta (restano senza codice):
--   TK-26069-01  «nd», nessuna azione
--   TK-26105-04  «nd» / «nd»
--   TK-26127-02  «nd», nessuna azione
--   TK-26131-02  «nd» / «nd»
--   TK-26194-01  «nd», nessuna azione
--   TK-26204-01  rimanda a TK-26208-02
--   TK-26216-03  «nd» / «nd»
--   TK-26260-02  «nd», nessuna azione
--   TK-26266-01  riaperta (assegnata): si codifica quando la richiudono

-- Verifica: quante per causa, e quante chiusure restano senza codice.
SELECT coalesce(closure_cause_code, '(nessuna)') AS causa,
       count(*) AS chiusure,
       count(*) FILTER (WHERE closure_codes_source = 'storico') AS dal_testo
  FROM public.reports
 WHERE status IN ('risolta', 'chiuso')
 GROUP BY 1
 ORDER BY 2 DESC;
