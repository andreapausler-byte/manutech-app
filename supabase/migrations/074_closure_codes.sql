-- Migration 074 — Chiusura a pulsanti: causa, azione, ore
--
-- Il tecnico chiude una segnalazione con tre tocchi: la causa (usura,
-- rottura, elettrico/sensore, regolazione, errore d'uso, altro), l'azione
-- (sostituito, riparato, regolato, pulito, ripristinato, altro) e le ore.
-- Il testo non è più obbligatorio. I pulsanti si salvano come codici, così
-- l'admin conta i guasti per causa e per macchina senza leggere testo
-- libero; la corrispondenza con la ISO 14224 resta lato admin
-- (src/lib/closureCodes.js).
--
-- 1. Tre colonne nuove su `reports`, tutte facoltative: le segnalazioni
--    esistenti restano come sono. `closure_root_cause` e `closure_action`
--    restano e l'app continua a riempirle (la nota del tecnico, o il nome
--    del pulsante): ricerca, "casi simili", assistente e biblioteca della
--    macchina le leggono come prima.
-- 2. KPI Ottimizzazione: l'MTTR diventa la media delle ore di lavoro
--    dichiarate in chiusura (`closure_hours`), cioè il tempo di
--    riparazione. Prima era la vita del ticket (`closed_at - created_at`),
--    attese comprese. Le cause più frequenti si contano sui codici.
--
-- Nessun dato toccato. La classificazione delle chiusure già fatte è un
-- passo a parte, facoltativo: 074_closure_codes_history.sql.
-- Rollback: 074_closure_codes_down.sql.


-- ─── 1. Codici di chiusura ─────────────────────────────────────────
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS closure_cause_code   TEXT,
  ADD COLUMN IF NOT EXISTS closure_action_code  TEXT,
  ADD COLUMN IF NOT EXISTS closure_codes_source TEXT;

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_closure_cause_code_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_closure_cause_code_check
  CHECK (closure_cause_code IS NULL OR closure_cause_code IN
    ('usura', 'rottura', 'elettrico', 'regolazione', 'errore_uso', 'altro'));

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_closure_action_code_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_closure_action_code_check
  CHECK (closure_action_code IS NULL OR closure_action_code IN
    ('sostituito', 'riparato', 'regolato', 'pulito', 'ripristinato', 'altro'));

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_closure_codes_source_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_closure_codes_source_check
  CHECK (closure_codes_source IS NULL OR closure_codes_source IN ('manuale', 'vocale', 'storico'));

COMMENT ON COLUMN public.reports.closure_cause_code IS
  'Causa del guasto scelta in chiusura (pulsante): usura, rottura, elettrico, regolazione, errore_uso, altro. Etichette e mappatura ISO 14224 in src/lib/closureCodes.js.';
COMMENT ON COLUMN public.reports.closure_action_code IS
  'Azione fatta, scelta in chiusura (pulsante): sostituito, riparato, regolato, pulito, ripristinato, altro.';
COMMENT ON COLUMN public.reports.closure_codes_source IS
  'Da dove vengono i codici: manuale (scelti a mano), vocale (proposti dalla chiusura vocale e confermati), storico (dedotti dopo dal testo di una chiusura vecchia, da rivedere).';

-- Guasti ripetuti: «stessa causa sulla stessa macchina negli ultimi 30
-- giorni» si chiede a ogni chiusura.
CREATE INDEX IF NOT EXISTS idx_reports_machine_cause_closed
  ON public.reports (machine_id, closure_cause_code, closed_at)
  WHERE closure_cause_code IS NOT NULL;


-- ─── 2. KPI Ottimizzazione (072): MTTR sulle ore di lavoro, cause sui codici ───
CREATE OR REPLACE FUNCTION public.get_optimization_dashboard()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id TEXT;
  v_role   TEXT;
  v_now    TIMESTAMPTZ := now();
  v_w_start TIMESTAMPTZ := now() - INTERVAL '90 days';
  v_w_prev  TIMESTAMPTZ := now() - INTERVAL '180 days';

  v_mttr_curr NUMERIC;
  v_mttr_prev NUMERIC;
  v_mtbf_days NUMERIC;
  v_mtbf_prev NUMERIC;

  v_prev_count_curr INT;
  v_corr_count_curr INT;
  v_prev_count_prev INT;
  v_corr_count_prev INT;
  v_prev_ratio_curr NUMERIC;
  v_prev_ratio_prev NUMERIC;

  v_open_critical INT;
  v_open_high INT;
  v_overdue_plans INT;

  v_top_machines JSONB;
  v_top_root_causes JSONB;
  v_trend_30 JSONB;
  v_total_machines INT;
  v_uncoded INT;
BEGIN
  v_org_id := public.get_my_org_id();
  v_role   := public.get_my_role();

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Org non disponibile';
  END IF;
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'Accesso riservato agli admin';
  END IF;

  -- ── MTTR (Mean Time To Repair) — ore medie di lavoro, ultimi 90gg (074) ──
  -- Il tempo di riparazione è quello dichiarato in chiusura, non la vita
  -- del ticket: un guasto risolto in mezz'ora e chiuso dopo tre giorni di
  -- attesa ricambi vale mezz'ora. Le chiusure senza ore non contano.
  SELECT AVG(closure_hours)
    INTO v_mttr_curr
    FROM public.reports
   WHERE org_id = v_org_id
     AND closed_at IS NOT NULL
     AND closed_at >= v_w_start
     AND closure_hours > 0;

  SELECT AVG(closure_hours)
    INTO v_mttr_prev
    FROM public.reports
   WHERE org_id = v_org_id
     AND closed_at IS NOT NULL
     AND closed_at >= v_w_prev
     AND closed_at < v_w_start
     AND closure_hours > 0;

  -- ── MTBF — giorni medi tra guasti consecutivi per macchina, finestra 90gg ──
  WITH gaps AS (
    SELECT
      machine_id,
      EXTRACT(EPOCH FROM (
        created_at - LAG(closed_at) OVER (PARTITION BY machine_id ORDER BY created_at)
      )) / 86400.0 AS gap_days
    FROM public.reports
    WHERE org_id = v_org_id
      AND machine_id IS NOT NULL
      AND type = 'correttiva'
      AND closed_at IS NOT NULL
      AND closed_at >= v_w_start
  )
  SELECT AVG(gap_days) INTO v_mtbf_days FROM gaps WHERE gap_days > 0;

  WITH gaps_prev AS (
    SELECT
      machine_id,
      EXTRACT(EPOCH FROM (
        created_at - LAG(closed_at) OVER (PARTITION BY machine_id ORDER BY created_at)
      )) / 86400.0 AS gap_days
    FROM public.reports
    WHERE org_id = v_org_id
      AND machine_id IS NOT NULL
      AND type = 'correttiva'
      AND closed_at IS NOT NULL
      AND closed_at >= v_w_prev
      AND closed_at < v_w_start
  )
  SELECT AVG(gap_days) INTO v_mtbf_prev FROM gaps_prev WHERE gap_days > 0;

  -- ── Ratio preventiva/reattiva ──
  -- Manutenzione preventiva = maintenance_logs (interventi programmati)
  -- Manutenzione reattiva   = reports type='correttiva'
  SELECT COUNT(*) INTO v_prev_count_curr
    FROM public.maintenance_logs
   WHERE org_id = v_org_id
     AND performed_at >= v_w_start;

  SELECT COUNT(*) INTO v_corr_count_curr
    FROM public.reports
   WHERE org_id = v_org_id
     AND type = 'correttiva'
     AND created_at >= v_w_start;

  SELECT COUNT(*) INTO v_prev_count_prev
    FROM public.maintenance_logs
   WHERE org_id = v_org_id
     AND performed_at >= v_w_prev
     AND performed_at < v_w_start;

  SELECT COUNT(*) INTO v_corr_count_prev
    FROM public.reports
   WHERE org_id = v_org_id
     AND type = 'correttiva'
     AND created_at >= v_w_prev
     AND created_at < v_w_start;

  v_prev_ratio_curr := CASE
    WHEN (v_prev_count_curr + v_corr_count_curr) > 0
    THEN (v_prev_count_curr::NUMERIC / (v_prev_count_curr + v_corr_count_curr)) * 100
    ELSE NULL
  END;
  v_prev_ratio_prev := CASE
    WHEN (v_prev_count_prev + v_corr_count_prev) > 0
    THEN (v_prev_count_prev::NUMERIC / (v_prev_count_prev + v_corr_count_prev)) * 100
    ELSE NULL
  END;

  -- ── Stato attuale: aperti per severità + piani in ritardo ──
  SELECT COUNT(*) INTO v_open_critical
    FROM public.reports
   WHERE org_id = v_org_id
     AND severity = 'critica'
     AND status NOT IN ('risolta', 'chiuso');

  SELECT COUNT(*) INTO v_open_high
    FROM public.reports
   WHERE org_id = v_org_id
     AND severity = 'alta'
     AND status NOT IN ('risolta', 'chiuso');

  -- Piani scaduti (o che scadono oggi) = scadenza in giorni di calendario <= oggi (072)
  WITH last_log AS (
    SELECT plan_id, MAX(performed_at) AS last_at
      FROM public.maintenance_logs
     WHERE org_id = v_org_id AND plan_id IS NOT NULL
     GROUP BY plan_id
  )
  SELECT COUNT(*) INTO v_overdue_plans
    FROM public.maintenance_plans p
    LEFT JOIN last_log l ON l.plan_id = p.id
   WHERE p.org_id = v_org_id
     AND public.plan_days_left(COALESCE(l.last_at, p.created_at), p.frequency_days) <= 0;

  -- ── Top 5 macchine problematiche per ore-fermo ──
  SELECT COALESCE(jsonb_agg(t ORDER BY (t->>'downtime_hours')::NUMERIC DESC), '[]'::jsonb)
    INTO v_top_machines
    FROM (
      SELECT jsonb_build_object(
        'machine_id', m.id,
        'machine_name', m.name,
        'incident_count', COUNT(r.id),
        'downtime_hours', ROUND(
          COALESCE(SUM(EXTRACT(EPOCH FROM (r.closed_at - r.created_at)) / 3600.0), 0)::NUMERIC,
          1
        ),
        'open_count', COUNT(*) FILTER (WHERE r.status NOT IN ('risolta', 'chiuso'))
      ) AS t
      FROM public.machines m
      JOIN public.reports r
        ON r.machine_id = m.id
       AND r.org_id = m.org_id
       AND r.created_at >= v_w_start
      WHERE m.org_id = v_org_id
      GROUP BY m.id, m.name
      ORDER BY SUM(EXTRACT(EPOCH FROM (COALESCE(r.closed_at, v_now) - r.created_at)) / 3600.0) DESC
      LIMIT 5
    ) sub;

  -- ── Cause dei guasti, sui codici di chiusura (074) ──
  -- Al massimo sei righe, una per pulsante. `cause` resta per le pagine
  -- di prima della v5.49, che mostrano quel campo così com'è.
  SELECT COALESCE(jsonb_agg(t ORDER BY (t->>'count')::INT DESC), '[]'::jsonb)
    INTO v_top_root_causes
    FROM (
      SELECT jsonb_build_object(
        'code', closure_cause_code,
        'cause', closure_cause_code,
        'count', COUNT(*),
        'hours', ROUND(COALESCE(SUM(closure_hours), 0)::NUMERIC, 1),
        'machines', COUNT(DISTINCT machine_id)
      ) AS t
      FROM public.reports
      WHERE org_id = v_org_id
        AND closure_cause_code IS NOT NULL
        AND closed_at >= v_w_start
      GROUP BY closure_cause_code
      ORDER BY COUNT(*) DESC
      LIMIT 6
    ) sub;

  -- Chiusure della finestra senza codice: finché sono tante, le cause
  -- qui sopra raccontano solo una parte.
  SELECT COUNT(*) INTO v_uncoded
    FROM public.reports
   WHERE org_id = v_org_id
     AND closed_at >= v_w_start
     AND closure_cause_code IS NULL;

  -- ── Trend ultimi 30gg vs precedenti 30gg ──
  SELECT jsonb_build_object(
    'corrective_now',  COUNT(*) FILTER (WHERE type = 'correttiva' AND created_at >= v_now - INTERVAL '30 days'),
    'corrective_prev', COUNT(*) FILTER (WHERE type = 'correttiva' AND created_at >= v_now - INTERVAL '60 days' AND created_at < v_now - INTERVAL '30 days')
  ) INTO v_trend_30
  FROM public.reports
  WHERE org_id = v_org_id;

  v_trend_30 := v_trend_30 || jsonb_build_object(
    'preventive_now',  (SELECT COUNT(*) FROM public.maintenance_logs WHERE org_id = v_org_id AND performed_at >= v_now - INTERVAL '30 days'),
    'preventive_prev', (SELECT COUNT(*) FROM public.maintenance_logs WHERE org_id = v_org_id AND performed_at >= v_now - INTERVAL '60 days' AND performed_at < v_now - INTERVAL '30 days')
  );

  SELECT COUNT(*) INTO v_total_machines FROM public.machines WHERE org_id = v_org_id;

  RETURN jsonb_build_object(
    'mttr_hours', ROUND(COALESCE(v_mttr_curr, 0)::NUMERIC, 1),
    'mttr_hours_prev', ROUND(COALESCE(v_mttr_prev, 0)::NUMERIC, 1),
    'mtbf_days', ROUND(COALESCE(v_mtbf_days, 0)::NUMERIC, 1),
    'mtbf_days_prev', ROUND(COALESCE(v_mtbf_prev, 0)::NUMERIC, 1),
    'preventive_ratio_pct', ROUND(COALESCE(v_prev_ratio_curr, 0)::NUMERIC, 1),
    'preventive_ratio_prev_pct', ROUND(COALESCE(v_prev_ratio_prev, 0)::NUMERIC, 1),
    'preventive_count', v_prev_count_curr,
    'corrective_count', v_corr_count_curr,
    'open_critical', v_open_critical,
    'open_high', v_open_high,
    'overdue_plans', v_overdue_plans,
    'total_machines', v_total_machines,
    'top_machines', v_top_machines,
    'top_root_causes', v_top_root_causes,
    'closures_without_code', v_uncoded,
    'mttr_basis', 'closure_hours',
    'trend_30d', v_trend_30,
    'window_days', 90,
    'generated_at', v_now
  );
END;
$$;

COMMENT ON FUNCTION public.get_optimization_dashboard() IS
  'KPI Ottimizzazione (admin). Dalla 074: MTTR = media di closure_hours (ore di lavoro dichiarate in chiusura); cause dei guasti sui codici closure_cause_code.';
