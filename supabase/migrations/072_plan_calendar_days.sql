-- Migration 072 — Scadenze delle manutenzioni in giorni di calendario
--
-- Fino alla 071 i giorni mancanti si contavano a blocchi di 24 ore
-- dall'ora dell'ultimo intervento: un piano da 180 giorni fatto il
-- 10 giugno alle 15 "scadeva oggi" fino alle 15 dell'8 dicembre, anche
-- se in calendario era scaduto il 7. Da qui si contano i giorni di
-- calendario in ora italiana, come li conta chi guarda la bacheca:
--   scadenza = giorno dell'ultimo intervento (o della creazione) + N giorni
--   giorni mancanti = scadenza - oggi   (0 = scade oggi, < 0 = scaduta)
--
-- Lo stesso calcolo lo fanno l'app (src/lib/maintenanceStatus.js), il
-- server MCP e il riepilogo settimanale: qui lo usano le notifiche di
-- scadenza, il KPI dei piani scaduti e i contesti dell'assistente.
--
-- Le funzioni dalla 2 in giù sono copiate dalla loro ultima versione
-- (065, 037, 030, 045) con il solo calcolo della scadenza cambiato.
-- Nessun dato toccato. Rollback: 072_plan_calendar_days_down.sql.


-- ─── 1. Il calcolo, in un posto solo ───────────────────────────────
-- Giorno di scadenza: la data italiana dell'inizio ciclo + N giorni.
CREATE OR REPLACE FUNCTION public.plan_due_date(_cycle_start TIMESTAMPTZ, _frequency_days INTEGER)
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT (_cycle_start AT TIME ZONE 'Europe/Rome')::date + _frequency_days
$$;

-- Giorni che mancano, contati sul calendario italiano: 0 = scade oggi.
CREATE OR REPLACE FUNCTION public.plan_days_left(_cycle_start TIMESTAMPTZ, _frequency_days INTEGER)
RETURNS INTEGER
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT public.plan_due_date(_cycle_start, _frequency_days) - (now() AT TIME ZONE 'Europe/Rome')::date
$$;


-- ─── 2. Notifiche di scadenza (065): giorni di calendario ───────────
CREATE OR REPLACE FUNCTION public.check_maintenance_deadlines()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r          RECORD;
  v_cycle    TIMESTAMPTZ;
  v_days     INTEGER;
  v_alert    public.maintenance_alerts%ROWTYPE;
  v_sent     INTEGER := 0;
BEGIN
  FOR r IN
    SELECT p.id, p.name, p.frequency_days, p.assigned_to, p.org_id,
           p.created_at, p.current_status, m.name AS machine_name,
           (SELECT max(l.performed_at) FROM public.maintenance_logs l WHERE l.plan_id = p.id) AS last_done
      FROM public.maintenance_plans p
      JOIN public.machines m ON m.id = p.machine_id
     WHERE COALESCE(p.frequency_days, 0) > 0
  LOOP
    v_cycle := COALESCE(r.last_done, r.created_at);
    v_days  := public.plan_days_left(v_cycle, r.frequency_days);

    IF v_days > 0 AND v_days <= 5 THEN
      INSERT INTO public.maintenance_alerts (plan_id, kind, cycle_start, org_id)
      VALUES (r.id, 'reminder', v_cycle, r.org_id)
      ON CONFLICT DO NOTHING;
      IF FOUND THEN
        INSERT INTO public.notifications (type, title, body, report_id, from_user, target_user, org_id)
        VALUES ('maintenance_reminder',
                '🔔 Manutenzione in scadenza: ' || r.name,
                r.machine_name || ' — scade tra ' || v_days || ' giorn' || CASE WHEN v_days = 1 THEN 'o' ELSE 'i' END || '. Pianifica l''intervento.',
                NULL, NULL, r.assigned_to, r.org_id);
        v_sent := v_sent + 1;
      END IF;

    ELSIF v_days <= 0 THEN
      SELECT * INTO v_alert FROM public.maintenance_alerts
       WHERE plan_id = r.id AND kind = 'overdue' AND cycle_start = v_cycle;

      IF NOT FOUND THEN
        INSERT INTO public.maintenance_alerts (plan_id, kind, cycle_start, org_id)
        VALUES (r.id, 'overdue', v_cycle, r.org_id);
      ELSIF r.current_status IS DISTINCT FROM 'in_corso'
            -- un'ora di margine: il job gira ogni giorno alla stessa ora
            AND v_alert.last_sent_at <= now() - interval '3 days' + interval '1 hour' THEN
        UPDATE public.maintenance_alerts
           SET last_sent_at = now(), times_sent = times_sent + 1
         WHERE plan_id = r.id AND kind = 'overdue' AND cycle_start = v_cycle;
      ELSE
        CONTINUE;
      END IF;

      INSERT INTO public.notifications (type, title, body, report_id, from_user, target_user, org_id)
      VALUES ('maintenance_overdue',
              '⚠️ Manutenzione scaduta: ' || r.name,
              r.machine_name || ' — '
                || CASE WHEN v_days = 0 THEN 'scade oggi' ELSE 'scaduta da ' || abs(v_days) || ' giorn' || CASE WHEN abs(v_days) = 1 THEN 'o' ELSE 'i' END END
                || '. Registra l''intervento quando è fatto.',
              NULL, NULL, r.assigned_to, r.org_id);
      v_sent := v_sent + 1;
    END IF;
  END LOOP;

  RETURN v_sent;
END;
$$;


-- ─── 3. KPI «piani scaduti» (037): scaduti o in scadenza oggi, come il semaforo ───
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
BEGIN
  v_org_id := public.get_my_org_id();
  v_role   := public.get_my_role();

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Org non disponibile';
  END IF;
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'Accesso riservato agli admin';
  END IF;

  -- ── MTTR (Mean Time To Repair) — ore medie risoluzione, ultimi 90gg ──
  SELECT AVG(EXTRACT(EPOCH FROM (closed_at - created_at)) / 3600.0)
    INTO v_mttr_curr
    FROM public.reports
   WHERE org_id = v_org_id
     AND closed_at IS NOT NULL
     AND closed_at >= v_w_start;

  SELECT AVG(EXTRACT(EPOCH FROM (closed_at - created_at)) / 3600.0)
    INTO v_mttr_prev
    FROM public.reports
   WHERE org_id = v_org_id
     AND closed_at IS NOT NULL
     AND closed_at >= v_w_prev
     AND closed_at < v_w_start;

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

  -- ── Top 5 cause radice ──
  SELECT COALESCE(jsonb_agg(t ORDER BY (t->>'count')::INT DESC), '[]'::jsonb)
    INTO v_top_root_causes
    FROM (
      SELECT jsonb_build_object(
        'cause', closure_root_cause,
        'count', COUNT(*)
      ) AS t
      FROM public.reports
      WHERE org_id = v_org_id
        AND closure_root_cause IS NOT NULL
        AND TRIM(closure_root_cause) <> ''
        AND closed_at >= v_w_start
      GROUP BY closure_root_cause
      ORDER BY COUNT(*) DESC
      LIMIT 5
    ) sub;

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
    'trend_30d', v_trend_30,
    'window_days', 90,
    'generated_at', v_now
  );
END;
$$;


-- ─── 4. Assistente, storico macchina (030): prossime scadenze in giorni di calendario ───
CREATE OR REPLACE FUNCTION public.get_machine_history(
  p_machine_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id TEXT;
  v_machine RECORD;
  v_recurring JSONB;
  v_mttr_hours NUMERIC;
  v_total_reports INTEGER;
  v_recent_maintenance JSONB;
  v_upcoming_maintenance JSONB;
  v_top_parts JSONB;
BEGIN
  v_org_id := public.get_my_org_id();
  IF v_org_id IS NULL OR p_machine_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Anagrafica macchina
  SELECT
    m.name, m.serial_number, m.manufacturer, m.model, m.year,
    m.department, m.location, m.status, m.criticality
  INTO v_machine
  FROM public.machines m
  WHERE m.id = p_machine_id AND m.org_id = v_org_id;

  IF v_machine IS NULL OR v_machine.name IS NULL THEN
    RETURN NULL;
  END IF;

  -- Conteggio totale report sulla macchina
  SELECT COUNT(*) INTO v_total_reports
  FROM public.reports
  WHERE machine_id = p_machine_id AND org_id = v_org_id;

  -- Tipi guasto ricorrenti
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.count DESC), '[]'::jsonb)
  INTO v_recurring
  FROM (
    SELECT type, COUNT(*)::INTEGER AS count
    FROM public.reports
    WHERE machine_id = p_machine_id AND org_id = v_org_id AND type IS NOT NULL
    GROUP BY type
    ORDER BY count DESC
    LIMIT 5
  ) t;

  -- MTTR su report risolti
  SELECT ROUND(AVG(EXTRACT(EPOCH FROM (closed_at - created_at)) / 3600)::numeric, 1)
  INTO v_mttr_hours
  FROM public.reports
  WHERE machine_id = p_machine_id
    AND org_id = v_org_id
    AND status IN ('risolta', 'chiuso')
    AND closed_at IS NOT NULL
    AND created_at IS NOT NULL;

  -- Ultime 5 manutenzioni eseguite
  SELECT COALESCE(jsonb_agg(row_to_json(ml) ORDER BY ml.performed_at DESC), '[]'::jsonb)
  INTO v_recent_maintenance
  FROM (
    SELECT
      title,
      type,
      LEFT(COALESCE(description, ''), 200) AS description,
      LEFT(COALESCE(parts_replaced, ''), 200) AS parts_replaced,
      performed_by_name,
      to_char(performed_at, 'DD/MM/YYYY') AS performed_at_label,
      performed_at
    FROM public.maintenance_logs
    WHERE machine_id = p_machine_id AND org_id = v_org_id
    ORDER BY performed_at DESC
    LIMIT 5
  ) ml;

  -- Piani manutenzione in scadenza/scadute
  SELECT COALESCE(jsonb_agg(row_to_json(mp) ORDER BY mp.days_to_due ASC), '[]'::jsonb)
  INTO v_upcoming_maintenance
  FROM (
    SELECT
      mp.name,
      mp.frequency_days,
      mp.current_status,
      to_char(public.plan_due_date(mp.cycle_start, mp.frequency_days), 'DD/MM/YYYY') AS next_due_label,
      public.plan_days_left(mp.cycle_start, mp.frequency_days) AS days_to_due
    FROM (
      SELECT
        mp.id,
        mp.name,
        mp.frequency_days,
        mp.current_status,
        COALESCE(
          (SELECT MAX(performed_at) FROM public.maintenance_logs
            WHERE plan_id = mp.id),
          mp.created_at
        ) AS cycle_start
      FROM public.maintenance_plans mp
      WHERE mp.machine_id = p_machine_id AND mp.org_id = v_org_id
    ) mp
    WHERE public.plan_days_left(mp.cycle_start, mp.frequency_days) < 30
    ORDER BY public.plan_due_date(mp.cycle_start, mp.frequency_days) ASC
    LIMIT 5
  ) mp;

  -- Ricambi più citati nei closure_parts dei report risolti (raw text)
  SELECT COALESCE(jsonb_agg(row_to_json(p) ORDER BY p.usage_count DESC), '[]'::jsonb)
  INTO v_top_parts
  FROM (
    SELECT
      LEFT(closure_parts, 80) AS parts,
      COUNT(*)::INTEGER AS usage_count
    FROM public.reports
    WHERE machine_id = p_machine_id
      AND org_id = v_org_id
      AND closure_parts IS NOT NULL
      AND closure_parts <> ''
    GROUP BY closure_parts
    ORDER BY usage_count DESC
    LIMIT 5
  ) p;

  RETURN jsonb_build_object(
    'machine_name', v_machine.name,
    'serial_number', v_machine.serial_number,
    'manufacturer', v_machine.manufacturer,
    'model', v_machine.model,
    'year', v_machine.year,
    'department', v_machine.department,
    'location', v_machine.location,
    'status', v_machine.status,
    'criticality', v_machine.criticality,
    'total_reports', v_total_reports,
    'mttr_hours', v_mttr_hours,
    'recurring_types', v_recurring,
    'recent_maintenance', v_recent_maintenance,
    'upcoming_maintenance', v_upcoming_maintenance,
    'top_parts', v_top_parts
  );
END;
$$;


-- ─── 5. Assistente, panoramica piani (045): idem ────────────────────
CREATE OR REPLACE FUNCTION public.get_assistant_maintenance_plans_overview()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id TEXT;
  v_total INTEGER;
  v_machines_with_plans INTEGER;
  v_by_status JSONB;
  v_by_frequency JSONB;
  v_per_machine JSONB;
  v_plans JSONB;
BEGIN
  v_org_id := public.get_my_org_id();
  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object(
      'total', 0,
      'machines_with_plans', 0,
      'by_status', '[]'::jsonb,
      'by_frequency', '[]'::jsonb,
      'per_machine', '[]'::jsonb,
      'plans', '[]'::jsonb
    );
  END IF;

  -- Totale piani attivi nell'org
  SELECT COUNT(*) INTO v_total
  FROM public.maintenance_plans
  WHERE org_id = v_org_id;

  -- Macchine distinte coperte da almeno 1 piano
  SELECT COUNT(DISTINCT machine_id) INTO v_machines_with_plans
  FROM public.maintenance_plans
  WHERE org_id = v_org_id;

  -- Distribuzione per current_status (da_eseguire / in_corso / completata)
  SELECT COALESCE(jsonb_agg(row_to_json(s) ORDER BY s.count DESC), '[]'::jsonb)
  INTO v_by_status
  FROM (
    SELECT
      COALESCE(current_status, 'da_eseguire') AS status,
      COUNT(*)::INTEGER AS count
    FROM public.maintenance_plans
    WHERE org_id = v_org_id
    GROUP BY COALESCE(current_status, 'da_eseguire')
  ) s;

  -- Distribuzione per frequenza in giorni (utile per capire mix
  -- routine breve vs lunga)
  SELECT COALESCE(jsonb_agg(row_to_json(f) ORDER BY f.frequency_days ASC), '[]'::jsonb)
  INTO v_by_frequency
  FROM (
    SELECT
      frequency_days,
      COUNT(*)::INTEGER AS count
    FROM public.maintenance_plans
    WHERE org_id = v_org_id
    GROUP BY frequency_days
    ORDER BY frequency_days ASC
    LIMIT 20
  ) f;

  -- Piani aggregati per macchina (per rispondere a "quali macchine
  -- hanno piani?" e "quanti piani per macchina?")
  SELECT COALESCE(jsonb_agg(row_to_json(pm) ORDER BY pm.plans_count DESC, pm.machine_name ASC), '[]'::jsonb)
  INTO v_per_machine
  FROM (
    SELECT
      mch.id AS machine_id,
      COALESCE(mch.name, '—') AS machine_name,
      mch.serial_number,
      mch.department,
      COUNT(mp.id)::INTEGER AS plans_count
    FROM public.maintenance_plans mp
    LEFT JOIN public.machines mch ON mch.id = mp.machine_id AND mch.org_id = v_org_id
    WHERE mp.org_id = v_org_id
    GROUP BY mch.id, mch.name, mch.serial_number, mch.department
    LIMIT 60
  ) pm;

  -- Lista dettagliata dei piani con prossima scadenza calcolata
  -- dall'ultimo log + frequenza (stesso pattern di get_machine_history).
  -- Cap a 80 per non sovraccaricare il context dell'AI.
  -- Nome assegnatario via LEFT JOIN su users (no dipendenza da
  -- colonne denormalizzate eventualmente assenti in alcune org).
  SELECT COALESCE(jsonb_agg(row_to_json(p) ORDER BY p.days_to_due ASC NULLS LAST), '[]'::jsonb)
  INTO v_plans
  FROM (
    SELECT
      mp.name AS plan_name,
      mp.frequency_days,
      COALESCE(mp.current_status, 'da_eseguire') AS current_status,
      u.name AS assigned_to_name,
      COALESCE(mch.name, '—') AS machine_name,
      mch.serial_number,
      mch.department,
      to_char(public.plan_due_date(mp.cycle_start, mp.frequency_days), 'DD/MM/YYYY') AS next_due_label,
      public.plan_days_left(mp.cycle_start, mp.frequency_days) AS days_to_due,
      to_char(last_performed_at, 'DD/MM/YYYY') AS last_performed_at_label
    FROM (
      SELECT
        mp.id,
        mp.name,
        mp.frequency_days,
        mp.machine_id,
        mp.current_status,
        mp.assigned_to,
        (SELECT MAX(performed_at) FROM public.maintenance_logs
          WHERE plan_id = mp.id) AS last_performed_at,
        COALESCE(
          (SELECT MAX(performed_at) FROM public.maintenance_logs
            WHERE plan_id = mp.id),
          mp.created_at
        ) AS cycle_start
      FROM public.maintenance_plans mp
      WHERE mp.org_id = v_org_id
    ) mp
    LEFT JOIN public.machines mch ON mch.id = mp.machine_id AND mch.org_id = v_org_id
    LEFT JOIN public.users u ON u.id = mp.assigned_to AND u.org_id = v_org_id
    LIMIT 80
  ) p;

  RETURN jsonb_build_object(
    'total', v_total,
    'machines_with_plans', v_machines_with_plans,
    'by_status', v_by_status,
    'by_frequency', v_by_frequency,
    'per_machine', v_per_machine,
    'plans', v_plans
  );
END;
$$;


-- ─── 6. Assistente, preventive scadute (030): idem ──────────────────
CREATE OR REPLACE FUNCTION public.get_assistant_strategic_insights()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id TEXT;
  v_machines_at_risk JSONB;
  v_overdue_preventive JSONB;
  v_recurring_failures JSONB;
  v_long_repairs JSONB;
BEGIN
  v_org_id := public.get_my_org_id();
  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object(
      'machines_at_risk', '[]'::jsonb,
      'overdue_preventive', '[]'::jsonb,
      'recurring_failures', '[]'::jsonb,
      'long_repairs', '[]'::jsonb
    );
  END IF;

  -- 1. Macchine a rischio: ranking basato su segnalazioni aperte,
  -- criticità aperte, MTTR. Incluse solo macchine con almeno 1 report.
  SELECT COALESCE(jsonb_agg(row_to_json(m) ORDER BY m.risk_score DESC), '[]'::jsonb)
  INTO v_machines_at_risk
  FROM (
    SELECT
      r.machine_id,
      COALESCE(mch.name, r.machine) AS machine_name,
      mch.serial_number,
      mch.criticality AS machine_criticality,
      COUNT(*)::INTEGER AS total_reports,
      COUNT(*) FILTER (WHERE r.status NOT IN ('risolta', 'chiuso'))::INTEGER AS open_reports,
      COUNT(*) FILTER (
        WHERE r.severity = 'critica' AND r.status NOT IN ('risolta', 'chiuso')
      )::INTEGER AS critical_open,
      COUNT(*) FILTER (WHERE r.created_at > NOW() - INTERVAL '90 days')::INTEGER AS reports_last_90d,
      ROUND(AVG(
        EXTRACT(EPOCH FROM (r.closed_at - r.created_at)) / 3600
      ) FILTER (
        WHERE r.status IN ('risolta', 'chiuso')
          AND r.closed_at IS NOT NULL
          AND r.created_at IS NOT NULL
      )::numeric, 1) AS mttr_hours,
      to_char(MAX(r.created_at) FILTER (WHERE r.severity = 'critica'), 'DD/MM/YYYY') AS last_critical_at,
      -- Risk score empirico
      (COUNT(*) FILTER (
          WHERE r.severity = 'critica' AND r.status NOT IN ('risolta', 'chiuso')
        ) * 3
        + COUNT(*) FILTER (WHERE r.status NOT IN ('risolta', 'chiuso')) * 1.5
        + COALESCE(ROUND(AVG(
            EXTRACT(EPOCH FROM (r.closed_at - r.created_at)) / 3600
          ) FILTER (
            WHERE r.status IN ('risolta', 'chiuso')
              AND r.closed_at IS NOT NULL
              AND r.created_at IS NOT NULL
          )::numeric, 1), 0) * 0.1
        + COUNT(*) FILTER (WHERE r.created_at > NOW() - INTERVAL '90 days') * 0.5
        + CASE mch.criticality WHEN 'alta' THEN 2 WHEN 'media' THEN 1 ELSE 0 END
      )::NUMERIC AS risk_score
    FROM public.reports r
    LEFT JOIN public.machines mch ON mch.id = r.machine_id AND mch.org_id = v_org_id
    WHERE r.org_id = v_org_id
      AND (r.machine_id IS NOT NULL OR (r.machine IS NOT NULL AND r.machine <> ''))
    GROUP BY r.machine_id, mch.name, r.machine, mch.serial_number, mch.criticality
    ORDER BY risk_score DESC
    LIMIT 10
  ) m;

  -- 2. Manutenzioni preventive scadute o prossime (entro 7 giorni).
  -- Proxy dei fermi imprevisti: se una preventiva è saltata,
  -- il rischio di fermo straordinario aumenta.
  SELECT COALESCE(jsonb_agg(row_to_json(p) ORDER BY p.days_overdue DESC), '[]'::jsonb)
  INTO v_overdue_preventive
  FROM (
    SELECT
      mp.name AS plan_name,
      mp.frequency_days,
      COALESCE(mch.name, '—') AS machine_name,
      mch.serial_number,
      to_char(public.plan_due_date(mp.cycle_start, mp.frequency_days), 'DD/MM/YYYY') AS next_due_label,
      GREATEST(0, -public.plan_days_left(mp.cycle_start, mp.frequency_days)) AS days_overdue,
      public.plan_days_left(mp.cycle_start, mp.frequency_days) AS days_to_due
    FROM (
      SELECT
        mp.id,
        mp.name,
        mp.frequency_days,
        mp.machine_id,
        COALESCE(
          (SELECT MAX(performed_at) FROM public.maintenance_logs
            WHERE plan_id = mp.id),
          mp.created_at
        ) AS cycle_start
      FROM public.maintenance_plans mp
      WHERE mp.org_id = v_org_id
    ) mp
    LEFT JOIN public.machines mch ON mch.id = mp.machine_id AND mch.org_id = v_org_id
    WHERE public.plan_days_left(mp.cycle_start, mp.frequency_days) < 7
    ORDER BY public.plan_due_date(mp.cycle_start, mp.frequency_days) ASC
    LIMIT 15
  ) p;

  -- 3. Pattern di guasto ricorrenti a livello organizzazione
  -- (ultimi 90 giorni). Aiuta a identificare problemi sistemici.
  SELECT COALESCE(jsonb_agg(row_to_json(f) ORDER BY f.count DESC), '[]'::jsonb)
  INTO v_recurring_failures
  FROM (
    SELECT
      COALESCE(r.type, '—') AS type,
      COUNT(*)::INTEGER AS count,
      COUNT(DISTINCT r.machine_id)::INTEGER AS distinct_machines,
      COUNT(*) FILTER (WHERE r.severity = 'critica')::INTEGER AS critical_count
    FROM public.reports r
    WHERE r.org_id = v_org_id
      AND r.created_at > NOW() - INTERVAL '90 days'
      AND r.type IS NOT NULL
    GROUP BY r.type
    ORDER BY count DESC
    LIMIT 8
  ) f;

  -- 4. Riparazioni lunghe: top closure_hours degli ultimi 90gg.
  -- Candidati per analisi approfondita e formazione tecnici.
  SELECT COALESCE(jsonb_agg(row_to_json(l) ORDER BY l.closure_hours DESC), '[]'::jsonb)
  INTO v_long_repairs
  FROM (
    SELECT
      r.title,
      COALESCE(mch.name, r.machine) AS machine_name,
      r.severity,
      r.type,
      r.closure_hours,
      LEFT(COALESCE(r.closure_root_cause, ''), 200) AS closure_root_cause,
      to_char(r.closed_at, 'DD/MM/YYYY') AS closed_at_label
    FROM public.reports r
    LEFT JOIN public.machines mch ON mch.id = r.machine_id AND mch.org_id = v_org_id
    WHERE r.org_id = v_org_id
      AND r.status IN ('risolta', 'chiuso')
      AND r.closure_hours IS NOT NULL
      AND r.closure_hours > 0
      AND r.closed_at > NOW() - INTERVAL '90 days'
    ORDER BY r.closure_hours DESC
    LIMIT 5
  ) l;

  RETURN jsonb_build_object(
    'machines_at_risk', v_machines_at_risk,
    'overdue_preventive', v_overdue_preventive,
    'recurring_failures', v_recurring_failures,
    'long_repairs', v_long_repairs
  );
END;
$$;
