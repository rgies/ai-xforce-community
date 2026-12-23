-- Verbrauch je Benutzer (Usage - Collect, Usage API). Führend in n8n; das Portal zeigt nur an (Standalone-Prinzip).
CREATE TABLE IF NOT EXISTS public.ai_xforce_usage_settings (id int PRIMARY KEY CHECK (id = 1), mode text NOT NULL DEFAULT 'measure' CHECK (mode IN ('measure','enforce')), default_preset text NOT NULL DEFAULT 'normal', presets jsonb NOT NULL DEFAULT '{"limited":{"h4":100,"d7":400},"normal":{"h4":400,"d7":2000},"pro":{"h4":2000,"d7":10000},"max":{"h4":8000,"d7":40000}}', model_tiers jsonb NOT NULL DEFAULT '{"gpt-6-luna":"small","gpt-6.1-terra":"medium","claude-sonnet-5-5":"medium","gpt-6.2-sol":"large"}', tier_weights jsonb NOT NULL DEFAULT '{"small":1,"medium":5,"large":20}', install_limit int, revision int NOT NULL DEFAULT 1, measuring_since timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), updated_by jsonb);
INSERT INTO public.ai_xforce_usage_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
-- Stand vor der Sperre (nur 'measure' erlaubt) einmalig erweitern; die Betriebsart bleibt dabei unverändert.
DO $do$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ai_xforce_usage_settings'::regclass AND conname = 'ai_xforce_usage_settings_mode_check' AND pg_get_constraintdef(oid) NOT LIKE '%enforce%') THEN
  ALTER TABLE public.ai_xforce_usage_settings DROP CONSTRAINT ai_xforce_usage_settings_mode_check;
  ALTER TABLE public.ai_xforce_usage_settings ADD CONSTRAINT ai_xforce_usage_settings_mode_check CHECK (mode IN ('measure','enforce'));
 END IF;
END $do$;
CREATE TABLE IF NOT EXISTS public.ai_xforce_usage_assignments (person_id text PRIMARY KEY, preset text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), updated_by jsonb);
CREATE TABLE IF NOT EXISTS public.ai_xforce_usage_runs (execution_id text PRIMARY KEY, root_execution_id text NOT NULL, person_id text, agent_name text, channel text, at timestamptz NOT NULL, tokens bigint NOT NULL DEFAULT 0, credits numeric(14,4) NOT NULL DEFAULT 0, models jsonb NOT NULL DEFAULT '{}', status text NOT NULL, booked_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_ai_xforce_usage_runs_person_at ON public.ai_xforce_usage_runs (person_id, at);
CREATE INDEX IF NOT EXISTS idx_ai_xforce_usage_runs_at ON public.ai_xforce_usage_runs (at);
CREATE TABLE IF NOT EXISTS public.ai_xforce_usage_windows (subject text NOT NULL, kind text NOT NULL CHECK (kind IN ('h4','d7')), started_at timestamptz NOT NULL, PRIMARY KEY (subject, kind));
CREATE OR REPLACE FUNCTION public.ai_xforce_usage_len(p_kind text) RETURNS interval LANGUAGE sql IMMUTABLE AS $fn$ SELECT CASE p_kind WHEN 'h4' THEN interval '4 hours' WHEN 'd7' THEN interval '7 days' END $fn$;
-- Bucht Läufe genau einmal. Ein Fenster beginnt mit dem ersten Verbrauch und ist nach Ablauf wieder leer.
CREATE OR REPLACE FUNCTION public.ai_xforce_usage_book(p jsonb) RETURNS int LANGUAGE plpgsql AS $fn$
DECLARE r record; k text; s text; n int := 0;
BEGIN
 FOR r IN SELECT * FROM jsonb_to_recordset(p) AS x(execution_id text, root_execution_id text, person_id text, agent_name text, channel text, at timestamptz, tokens bigint, credits numeric, models jsonb, status text) ORDER BY x.at, x.execution_id LOOP
  INSERT INTO public.ai_xforce_usage_runs(execution_id,root_execution_id,person_id,agent_name,channel,at,tokens,credits,models,status)
  VALUES (r.execution_id,r.root_execution_id,r.person_id,r.agent_name,r.channel,r.at,r.tokens,r.credits,r.models,r.status) ON CONFLICT (execution_id) DO NOTHING;
  CONTINUE WHEN NOT FOUND;
  n := n + 1;
  CONTINUE WHEN r.credits <= 0;
  FOREACH s IN ARRAY ARRAY[r.person_id,'installation'] LOOP
   CONTINUE WHEN s IS NULL;
   FOREACH k IN ARRAY ARRAY['h4','d7'] LOOP
    INSERT INTO public.ai_xforce_usage_windows AS w(subject,kind,started_at) VALUES (s,k,r.at)
    ON CONFLICT (subject,kind) DO UPDATE SET started_at = EXCLUDED.started_at WHERE EXCLUDED.started_at >= w.started_at + public.ai_xforce_usage_len(k);
   END LOOP;
  END LOOP;
 END LOOP;
 RETURN n;
END $fn$;
-- Laufende Fenster eines Subjekts (Person oder 'installation') mit verbrauchten Credits.
CREATE OR REPLACE FUNCTION public.ai_xforce_usage_window(p_subject text) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
 SELECT COALESCE(jsonb_object_agg(w.kind, jsonb_build_object('startedAt', w.started_at, 'resetsAt', w.started_at + public.ai_xforce_usage_len(w.kind),
  'credits', (SELECT COALESCE(sum(r.credits),0) FROM public.ai_xforce_usage_runs r WHERE r.at >= w.started_at AND r.at < w.started_at + public.ai_xforce_usage_len(w.kind) AND (p_subject = 'installation' OR r.person_id = p_subject)),
  'withoutPerson', CASE WHEN p_subject = 'installation' THEN (SELECT COALESCE(sum(r.credits),0) FROM public.ai_xforce_usage_runs r WHERE r.at >= w.started_at AND r.at < w.started_at + public.ai_xforce_usage_len(w.kind) AND r.person_id IS NULL) END)), '{}'::jsonb)
 FROM public.ai_xforce_usage_windows w WHERE w.subject = p_subject AND now() < w.started_at + public.ai_xforce_usage_len(w.kind)
$fn$;
-- Sperre: NULL = frei, sonst {scope,kind,resetsAt} mit dem Zeitpunkt, ab dem wieder alles frei ist. Nur bei mode 'enforce'.
CREATE OR REPLACE FUNCTION public.ai_xforce_usage_block(p_person text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $fn$
DECLARE s record; w jsonb; k text; l numeric; b jsonb; pre text;
BEGIN
 SELECT * INTO s FROM public.ai_xforce_usage_settings WHERE id = 1;
 IF NOT FOUND OR s.mode <> 'enforce' THEN RETURN NULL; END IF;
 IF s.install_limit IS NOT NULL THEN
  w := public.ai_xforce_usage_window('installation')->'d7';
  IF (w->>'credits')::numeric >= s.install_limit THEN b := jsonb_build_object('scope','installation','kind','d7','resetsAt',w->'resetsAt'); END IF;
 END IF;
 IF p_person ~ '^portal:[0-9a-f]{40}$' THEN
  pre := COALESCE((SELECT a.preset FROM public.ai_xforce_usage_assignments a WHERE a.person_id = p_person), s.default_preset);
  IF pre <> 'none' THEN
   w := public.ai_xforce_usage_window(p_person);
   FOREACH k IN ARRAY ARRAY['h4','d7'] LOOP
    l := (s.presets->pre->>k)::numeric;
    IF (w->k->>'credits')::numeric >= l AND (b IS NULL OR (w->k->>'resetsAt')::timestamptz > (b->>'resetsAt')::timestamptz) THEN
     b := jsonb_build_object('scope','person','kind',k,'resetsAt',w->k->'resetsAt');
    END IF;
   END LOOP;
  END IF;
 END IF;
 RETURN b;
END $fn$;
-- Gesperrte Personen aus einer Liste als {personId: Sperre}.
CREATE OR REPLACE FUNCTION public.ai_xforce_usage_blocked(p_persons jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
 SELECT COALESCE(jsonb_object_agg(x.id, x.b),'{}'::jsonb) FROM (SELECT p.id, public.ai_xforce_usage_block(p.id) AS b FROM (SELECT DISTINCT jsonb_array_elements_text(p_persons) AS id) p) x WHERE x.b IS NOT NULL
$fn$;
-- Bucht einen einzelnen Modellaufruf ohne Agentenprotokoll (Planung und Prüfung im Team-Sprint). Ohne Stufe zählt das Modell als groß.
CREATE OR REPLACE FUNCTION public.ai_xforce_usage_book_call(p jsonb) RETURNS int LANGUAGE sql AS $fn$
 SELECT public.ai_xforce_usage_book(jsonb_build_array(jsonb_build_object('execution_id',p->>'id','root_execution_id',p->>'id','person_id',CASE WHEN p->>'personId' ~ '^portal:[0-9a-f]{40}$' THEN p->>'personId' END,
  'agent_name',p->>'agentName','channel',p->>'channel','at',p->>'at','tokens',m.tokens,'credits',m.credits,'models',jsonb_build_object(m.model,jsonb_build_object('tokens',m.tokens,'credits',m.credits)),'status','measured')))
 FROM (SELECT x.model, x.tokens, round(x.tokens * COALESCE((s.tier_weights->>COALESCE(s.model_tiers->>x.model, s.model_tiers->>regexp_replace(x.model,'-\d{4}-\d{2}-\d{2}$',''),'large'))::numeric,20) / 50000, 4) AS credits
  FROM (SELECT left(regexp_replace(lower(COALESCE(NULLIF(p->>'model',''),'unbekannt')),'^models/',''),128) AS model, (p->>'tokens')::bigint AS tokens) x, public.ai_xforce_usage_settings s WHERE s.id = 1 AND x.tokens > 0) m
$fn$;
-- Änderungen aus Portal oder n8n; geprüft werden sie vorher in der Usage API. Revision schützt vor dem Überschreiben fremder Änderungen.
CREATE OR REPLACE FUNCTION public.ai_xforce_usage_change(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE cur text;
BEGIN
 IF p->>'action' = 'assign' THEN
  PERFORM pg_advisory_xact_lock(hashtext('ai_xforce_usage:' || (p->>'personId')));
  SELECT preset INTO cur FROM public.ai_xforce_usage_assignments WHERE person_id = p->>'personId';
  IF COALESCE(cur,'') <> COALESCE(p->>'expectedPreset','') THEN RETURN jsonb_build_object('status',409); END IF;
  INSERT INTO public.ai_xforce_usage_assignments(person_id,preset,updated_at,updated_by) VALUES (p->>'personId',p->>'preset',now(),p->'actor')
  ON CONFLICT (person_id) DO UPDATE SET preset = EXCLUDED.preset, updated_at = now(), updated_by = EXCLUDED.updated_by;
 ELSIF p->>'action' = 'saveSettings' THEN
  UPDATE public.ai_xforce_usage_settings SET presets = p->'presets', default_preset = p->>'defaultPreset', install_limit = (p->>'installLimit')::int, mode = COALESCE(p->>'mode', mode), revision = revision + 1, updated_at = now(), updated_by = p->'actor' WHERE id = 1 AND revision = (p->>'expectedRevision')::int;
  IF NOT FOUND THEN RETURN jsonb_build_object('status',409); END IF;
 ELSIF p->>'action' = 'saveTiers' THEN
  UPDATE public.ai_xforce_usage_settings SET model_tiers = p->'modelTiers', revision = revision + 1, updated_at = now(), updated_by = p->'actor' WHERE id = 1 AND revision = (p->>'expectedRevision')::int;
  IF NOT FOUND THEN RETURN jsonb_build_object('status',409); END IF;
 ELSE RETURN jsonb_build_object('status',400);
 END IF;
 RETURN jsonb_build_object('status',200);
END $fn$;
