-- Selbstverbesserung (Agent - Coach, Usage - Collect, Improvement API). Führend in n8n; das Portal zeigt nur an (Standalone-Prinzip). Nicht zerstörend, wiederholbar.
-- Nach der Installation ausgeschaltet: Dann wird nichts gemessen, kein Modell aufgerufen und nichts gemeldet.
CREATE TABLE IF NOT EXISTS public.ai_xforce_improve_settings (id int PRIMARY KEY CHECK (id = 1), enabled boolean NOT NULL DEFAULT false, interval_key text NOT NULL DEFAULT 'weekly' CHECK (interval_key IN ('daily','several','weekly','biweekly','monthly')), monthly_cap_usd numeric(8,2) NOT NULL DEFAULT 0.50 CHECK (monthly_cap_usd >= 0 AND monthly_cap_usd <= 1000), enabled_at timestamptz, digest_at timestamptz, digest_count int NOT NULL DEFAULT 0, digest_seen_at timestamptz, revision int NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(), updated_by jsonb);
INSERT INTO public.ai_xforce_improve_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
-- Kennzahlen je Lauf, ohne Inhalte: keine Texte, keine Werkzeugeingaben, keine Fehlermeldungen.
CREATE TABLE IF NOT EXISTS public.ai_xforce_improve_metrics (execution_id text PRIMARY KEY, workflow_id text NOT NULL, agent_name text NOT NULL, channel text NOT NULL DEFAULT '', private boolean NOT NULL DEFAULT false, at timestamptz NOT NULL, model text, prompt_version text, runtime_version text, steps int NOT NULL DEFAULT 0, limit_reached boolean NOT NULL DEFAULT false, failed boolean NOT NULL DEFAULT false, first_input bigint, input_tokens bigint NOT NULL DEFAULT 0, cached_tokens bigint, output_tokens bigint NOT NULL DEFAULT 0, cost_usd numeric(12,6), output_chars int NOT NULL DEFAULT 0, claim boolean NOT NULL DEFAULT false, tools jsonb NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS idx_ai_xforce_improve_metrics_at ON public.ai_xforce_improve_metrics (at);
CREATE TABLE IF NOT EXISTS public.ai_xforce_improve_runs (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, trigger text NOT NULL CHECK (trigger IN ('schedule','manual')), status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed')), started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, checked jsonb NOT NULL DEFAULT '[]', findings int NOT NULL DEFAULT 0, calls int NOT NULL DEFAULT 0, cost_usd numeric(12,6) NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '');
CREATE UNIQUE INDEX IF NOT EXISTS ai_xforce_improve_runs_open_idx ON public.ai_xforce_improve_runs ((status)) WHERE status = 'running';
-- Eine Zeile je Hinweis. member_id NULL = betrifft das System. source 'measure' schließt sich selbst, sobald der Anlass wegfällt.
CREATE TABLE IF NOT EXISTS public.ai_xforce_improve_findings (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, key text NOT NULL UNIQUE CHECK (length(key) <= 200), lever text NOT NULL CHECK (lever IN ('check','unfinished','claimed','equipment','cost','rounds','tools','behavior')), source text NOT NULL CHECK (source IN ('measure','model')), member_id bigint, agent_name text, title text NOT NULL CHECK (length(title) <= 160), text text NOT NULL CHECK (length(text) <= 800), suggestion text NOT NULL DEFAULT '' CHECK (length(suggestion) <= 500), evidence text NOT NULL DEFAULT '' CHECK (length(evidence) <= 500), tool text, tool_group text, signal_keys text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','rejected','resolved')), opened_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz, closed_by text, run_id bigint);
CREATE INDEX IF NOT EXISTS idx_ai_xforce_improve_findings_member ON public.ai_xforce_improve_findings (member_id, status);
-- Hebel „behavior“ (Arbeitsweise) nachrüsten, ohne Hinweise anzufassen.
DO $do$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_xforce_improve_findings_lever_check' AND conrelid = 'public.ai_xforce_improve_findings'::regclass AND pg_get_constraintdef(oid) NOT LIKE '%behavior%') THEN
  ALTER TABLE public.ai_xforce_improve_findings DROP CONSTRAINT ai_xforce_improve_findings_lever_check, ADD CONSTRAINT ai_xforce_improve_findings_lever_check CHECK (lever IN ('check','unfinished','claimed','equipment','cost','rounds','tools','behavior'));
 END IF;
END $do$;
-- Beobachtungen von Menschen zu einem KI-Mitarbeiter. read_at leer = wartet auf die nächste Prüfung.
CREATE TABLE IF NOT EXISTS public.ai_xforce_improve_notes (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, member_id bigint NOT NULL CHECK (member_id > 0), text text NOT NULL CHECK (length(text) BETWEEN 1 AND 300), created_at timestamptz NOT NULL DEFAULT now(), created_by text NOT NULL, read_at timestamptz);
CREATE INDEX IF NOT EXISTS idx_ai_xforce_improve_notes_member ON public.ai_xforce_improve_notes (member_id, created_at);
-- Schreibt Kennzahlen nur bei eingeschalteter Selbstverbesserung und nur für Läufe ab dem Einschalten.
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_record(p jsonb) RETURNS int LANGUAGE plpgsql AS $fn$
DECLARE s record; n int := 0;
BEGIN
 SELECT enabled, enabled_at INTO s FROM public.ai_xforce_improve_settings WHERE id = 1;
 IF NOT COALESCE(s.enabled, false) THEN RETURN 0; END IF;
 INSERT INTO public.ai_xforce_improve_metrics(execution_id,workflow_id,agent_name,channel,private,at,model,prompt_version,runtime_version,steps,limit_reached,failed,first_input,input_tokens,cached_tokens,output_tokens,cost_usd,output_chars,claim,tools)
 SELECT x.execution_id,x.workflow_id,x.agent_name,COALESCE(x.channel,''),COALESCE(x.private,false),x.at,x.model,x.prompt_version,x.runtime_version,COALESCE(x.steps,0),COALESCE(x.limit_reached,false),COALESCE(x.failed,false),x.first_input,COALESCE(x.input_tokens,0),x.cached_tokens,COALESCE(x.output_tokens,0),x.cost_usd,COALESCE(x.output_chars,0),COALESCE(x.claim,false),COALESCE(x.tools,'[]')
 FROM jsonb_to_recordset(p) AS x(execution_id text,workflow_id text,agent_name text,channel text,private boolean,at timestamptz,model text,prompt_version text,runtime_version text,steps int,limit_reached boolean,failed boolean,first_input bigint,input_tokens bigint,cached_tokens bigint,output_tokens bigint,cost_usd numeric,output_chars int,claim boolean,tools jsonb)
 WHERE x.workflow_id IS NOT NULL AND x.at >= s.enabled_at ON CONFLICT (execution_id) DO NOTHING;
 GET DIAGNOSTICS n = ROW_COUNT;
 RETURN n;
END $fn$;
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_days(p_key text) RETURNS int LANGUAGE sql IMMUTABLE AS $fn$ SELECT CASE p_key WHEN 'daily' THEN 1 WHEN 'several' THEN 3 WHEN 'weekly' THEN 7 WHEN 'biweekly' THEN 14 ELSE 30 END $fn$;
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_spent() RETURNS numeric LANGUAGE sql STABLE AS $fn$ SELECT COALESCE(sum(cost_usd),0) FROM public.ai_xforce_improve_runs WHERE started_at >= date_trunc('month', now()) $fn$;
-- Beginnt höchstens einen Lauf zugleich. NULL = ausgeschaltet, noch nicht fällig oder es läuft schon einer.
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_claim(p_trigger text) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE s record; rid bigint; last timestamptz;
BEGIN
 SELECT * INTO s FROM public.ai_xforce_improve_settings WHERE id = 1 FOR UPDATE;
 IF NOT COALESCE(s.enabled, false) THEN RETURN NULL; END IF;
 UPDATE public.ai_xforce_improve_runs SET status='failed',finished_at=now(),note='Lauf abgebrochen.' WHERE status='running' AND started_at < now() - interval '15 minutes';
 IF EXISTS (SELECT 1 FROM public.ai_xforce_improve_runs WHERE status='running') THEN RETURN NULL; END IF;
 -- Ein Fehlschlag zählt nicht als Prüfung, sonst fiele ein ganzer Takt aus.
 SELECT max(started_at) INTO last FROM public.ai_xforce_improve_runs WHERE status='done';
 IF p_trigger = 'schedule' AND now() < GREATEST(last, s.enabled_at) + make_interval(days => public.ai_xforce_improve_days(s.interval_key)) - interval '12 hours' THEN RETURN NULL; END IF;
 DELETE FROM public.ai_xforce_improve_metrics WHERE at < now() - interval '90 days';
 INSERT INTO public.ai_xforce_improve_runs(trigger) VALUES (p_trigger) RETURNING id INTO rid;
 RETURN jsonb_build_object('runId',rid,'capUsd',s.monthly_cap_usd,'spentUsd',public.ai_xforce_improve_spent(),'enabledAt',s.enabled_at,
  'checked',(SELECT COALESCE(jsonb_object_agg(q.wf,q.at),'{}'::jsonb) FROM (SELECT c->>'workflowId' AS wf,max(r.started_at) AS at FROM public.ai_xforce_improve_runs r CROSS JOIN LATERAL jsonb_array_elements(r.checked) c WHERE r.status='done' AND c->>'workflowId' IS NOT NULL GROUP BY 1) q));
END $fn$;
-- Speichert Hinweise. p_keep: diesmal nicht prüfbare Schlüssel, die offen bleiben. Abgelehnte bleiben abgelehnt; erledigte öffnen sich wieder, wenn derselbe Anlass danach erneut auftritt (das prüft der Coach vorher).
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_save(p_run bigint, p jsonb, p_measure boolean, p_keep jsonb DEFAULT '[]') RETURNS int LANGUAGE plpgsql AS $fn$
DECLARE n int := 0;
BEGIN
 WITH x AS (SELECT * FROM jsonb_to_recordset(p) AS x(key text,lever text,member_id bigint,agent_name text,title text,text text,suggestion text,evidence text,tool text,tool_group text,signal_keys jsonb)),
 up AS (INSERT INTO public.ai_xforce_improve_findings AS f(key,lever,source,member_id,agent_name,title,text,suggestion,evidence,tool,tool_group,signal_keys,run_id)
  SELECT x.key,x.lever,CASE WHEN p_measure THEN 'measure' ELSE 'model' END,x.member_id,x.agent_name,x.title,x.text,COALESCE(x.suggestion,''),COALESCE(x.evidence,''),x.tool,x.tool_group,ARRAY(SELECT jsonb_array_elements_text(COALESCE(x.signal_keys,'[]'))),p_run FROM x
  ON CONFLICT (key) DO UPDATE SET title=EXCLUDED.title,text=EXCLUDED.text,suggestion=EXCLUDED.suggestion,evidence=EXCLUDED.evidence,signal_keys=EXCLUDED.signal_keys,last_seen_at=now(),run_id=EXCLUDED.run_id,opened_at=CASE WHEN f.status='open' THEN f.opened_at ELSE now() END,status='open',closed_at=NULL,closed_by=NULL WHERE f.status<>'rejected' RETURNING f.opened_at)
 SELECT count(*) INTO n FROM up WHERE opened_at >= now();
 IF p_measure THEN UPDATE public.ai_xforce_improve_findings SET status='resolved',closed_at=now(),closed_by='System' WHERE source='measure' AND status='open' AND key NOT IN (SELECT e->>'key' FROM jsonb_array_elements(p) e UNION ALL SELECT jsonb_array_elements_text(p_keep)); END IF;
 UPDATE public.ai_xforce_improve_runs SET findings=findings+n WHERE id=p_run;
 RETURN n;
END $fn$;
-- Schließt den Lauf ab. Höchstens eine gesammelte Nachricht in sieben Tagen und nur, wenn seit der letzten etwas Neues offen ist.
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_finish(p_run bigint, p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE s record; n int;
BEGIN
 UPDATE public.ai_xforce_improve_runs SET status='done',finished_at=now(),checked=COALESCE(p->'checked','[]'),calls=COALESCE((p->>'calls')::int,0),cost_usd=COALESCE((p->>'costUsd')::numeric,0),note=left(COALESCE(p->>'note',''),500) WHERE id=p_run AND status='running';
 IF NOT FOUND THEN RETURN jsonb_build_object('finished',false); END IF;
 UPDATE public.ai_xforce_improve_notes SET read_at=now() WHERE read_at IS NULL AND id IN (SELECT jsonb_array_elements_text(COALESCE(p->'notes','[]'))::bigint);
 SELECT * INTO s FROM public.ai_xforce_improve_settings WHERE id=1 FOR UPDATE;
 SELECT count(*) INTO n FROM public.ai_xforce_improve_findings WHERE status='open';
 IF s.enabled AND EXISTS (SELECT 1 FROM public.ai_xforce_improve_findings WHERE status='open' AND opened_at > COALESCE(s.digest_at,'epoch')) AND (s.digest_at IS NULL OR s.digest_at <= now() - interval '156 hours') THEN
  UPDATE public.ai_xforce_improve_settings SET digest_at=now(),digest_count=n,digest_seen_at=NULL WHERE id=1;
 END IF;
 RETURN (SELECT jsonb_build_object('finished',true,'findings',findings,'costUsd',cost_usd) FROM public.ai_xforce_improve_runs WHERE id=p_run);
END $fn$;
-- Änderungen aus Portal oder n8n: save (Schalter, Takt, Obergrenze), decide (erledigt/abgelehnt), seen (Nachricht gelesen), note/removeNote (Beobachtung eintragen, nur eingeschaltet, oder löschen).
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_change(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE n int;
BEGIN
 IF p->>'action' = 'save' THEN
  UPDATE public.ai_xforce_improve_settings SET enabled_at=CASE WHEN (p->>'enabled')::boolean AND NOT enabled THEN now() ELSE enabled_at END,enabled=(p->>'enabled')::boolean,interval_key=p->>'interval',monthly_cap_usd=(p->>'monthlyCapUsd')::numeric,revision=revision+1,updated_at=now(),updated_by=p->'actor' WHERE id=1 AND revision=(p->>'expectedRevision')::int;
 ELSIF p->>'action' = 'decide' THEN
  UPDATE public.ai_xforce_improve_findings SET status=p->>'decision',closed_at=now(),closed_by=left(p->'actor'->>'name',120) WHERE id=(p->>'id')::bigint AND status='open' AND p->>'decision' IN ('done','rejected');
 ELSIF p->>'action' = 'note' THEN
  INSERT INTO public.ai_xforce_improve_notes(member_id,text,created_by) SELECT (p->>'memberId')::bigint,p->>'text',left(p->'actor'->>'name',120) FROM public.ai_xforce_improve_settings WHERE id=1 AND enabled;
 ELSIF p->>'action' = 'removeNote' THEN
  DELETE FROM public.ai_xforce_improve_notes WHERE id=(p->>'id')::bigint AND member_id=(p->>'memberId')::bigint;
 ELSE
  UPDATE public.ai_xforce_improve_settings SET digest_seen_at=now() WHERE id=1;
 END IF;
 GET DIAGNOSTICS n = ROW_COUNT;
 RETURN jsonb_build_object('status',CASE WHEN n=1 THEN 200 ELSE 409 END);
END $fn$;
CREATE OR REPLACE FUNCTION public.ai_xforce_improve_state(p_member bigint) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
 SELECT jsonb_build_object('enabled',s.enabled,'interval',s.interval_key,'monthlyCapUsd',s.monthly_cap_usd,'revision',s.revision,'enabledAt',s.enabled_at,
  'findings',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',f.id,'lever',f.lever,'memberId',f.member_id,'agentName',f.agent_name,'title',f.title,'text',f.text,'suggestion',f.suggestion,'evidence',f.evidence,'tool',f.tool,'toolGroup',f.tool_group,'status',f.status,'openedAt',f.opened_at,'closedAt',f.closed_at,'closedBy',f.closed_by) ORDER BY (f.status='open') DESC,COALESCE(f.closed_at,f.opened_at) DESC,f.id DESC),'[]'::jsonb) FROM (SELECT * FROM public.ai_xforce_improve_findings WHERE p_member IS NULL OR member_id=p_member ORDER BY (status='open') DESC,COALESCE(closed_at,opened_at) DESC LIMIT 100) f),
  'nextAt',CASE WHEN s.enabled THEN GREATEST((SELECT max(started_at) FROM public.ai_xforce_improve_runs WHERE status='done'),s.enabled_at) + make_interval(days => public.ai_xforce_improve_days(s.interval_key)) END,
  'lastChecked',CASE WHEN p_member IS NULL THEN (SELECT max(started_at) FROM public.ai_xforce_improve_runs WHERE status='done') ELSE (SELECT max(r.started_at) FROM public.ai_xforce_improve_runs r WHERE r.status='done' AND r.checked @> jsonb_build_array(jsonb_build_object('memberId',p_member))) END)
 || CASE WHEN p_member IS NOT NULL THEN jsonb_build_object('notes',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',n.id,'text',n.text,'createdAt',n.created_at,'createdBy',n.created_by,'readAt',n.read_at,'finding',EXISTS (SELECT 1 FROM public.ai_xforce_improve_findings f WHERE f.member_id=n.member_id AND f.signal_keys @> ARRAY['note:'||n.id])) ORDER BY n.created_at DESC,n.id DESC),'[]'::jsonb) FROM (SELECT * FROM public.ai_xforce_improve_notes WHERE member_id=p_member ORDER BY (read_at IS NULL) DESC,created_at DESC LIMIT 50) n)) ELSE jsonb_build_object('spentUsd',public.ai_xforce_improve_spent(),'running',EXISTS (SELECT 1 FROM public.ai_xforce_improve_runs WHERE status='running' AND started_at >= now() - interval '15 minutes'),
  'measuredRuns',(SELECT count(*) FROM public.ai_xforce_improve_metrics WHERE at >= now() - interval '7 days'),
  'digest',CASE WHEN s.enabled AND s.digest_at IS NOT NULL AND s.digest_seen_at IS NULL AND EXISTS (SELECT 1 FROM public.ai_xforce_improve_findings WHERE status='open') THEN jsonb_build_object('at',s.digest_at,'count',(SELECT count(*) FROM public.ai_xforce_improve_findings WHERE status='open')) END,
  'runs',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',r.id,'trigger',r.trigger,'status',r.status,'startedAt',r.started_at,'checked',(SELECT COALESCE(jsonb_agg(c->>'name'),'[]'::jsonb) FROM jsonb_array_elements(r.checked) c),'findings',r.findings,'calls',r.calls,'costUsd',r.cost_usd,'note',r.note) ORDER BY r.id DESC),'[]'::jsonb) FROM (SELECT * FROM public.ai_xforce_improve_runs ORDER BY id DESC LIMIT 20) r)) END
 FROM public.ai_xforce_improve_settings s WHERE s.id=1
$fn$;
