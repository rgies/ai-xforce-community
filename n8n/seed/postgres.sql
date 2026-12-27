-- AI-XForce core schema for the n8n PostgreSQL database. Safe to run repeatedly.
-- Requires the pgvector extension (image pgvector/pgvector).
CREATE EXTENSION IF NOT EXISTS vector;

-- Company Brain (shared knowledge) and agent memory; used by the n8n PGVector nodes.
CREATE TABLE IF NOT EXISTS public.wiki_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  text text, metadata jsonb, embedding vector(1536));
CREATE TABLE IF NOT EXISTS public.agent_memory_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  text text, metadata jsonb, embedding vector(1536));
CREATE TABLE IF NOT EXISTS public.agent_memory_processed_logs (
  log_id bigint PRIMARY KEY, processed_at timestamptz NOT NULL DEFAULT now());

-- Short-lived context tokens that bind MCP tool calls to the verified user and agent.
CREATE TABLE IF NOT EXISTS public.ai_xforce_mcp_context (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  context jsonb NOT NULL CHECK (jsonb_typeof(context)='object'),
  expires_at timestamptz NOT NULL);

-- Approvals created by the Autonomy Gate: one row per tool call that waits for a human decision.
CREATE TABLE IF NOT EXISTS public.ai_xforce_approvals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','executing','executed','failed','rejected','changes_requested')),
  tool text NOT NULL, target text NOT NULL, effect text NOT NULL CHECK (effect IN ('internal','external')),
  args jsonb NOT NULL CHECK (jsonb_typeof(args)='object'), args_hash text NOT NULL CHECK (args_hash ~ '^[0-9a-f]{64}$'),
  agent_name text NOT NULL, agent_workflow_id text NOT NULL, level smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  task_id bigint, initiator jsonb, approver_person_id text,
  context jsonb NOT NULL CHECK (jsonb_typeof(context)='object'),
  decided_by jsonb, decision_note text, result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz, executed_at timestamptz, expires_at timestamptz NOT NULL,
  display jsonb);
-- Verständliche Beschreibung des Werkzeugs für die Freigabeseite (nachträglich ergänzt).
ALTER TABLE public.ai_xforce_approvals ADD COLUMN IF NOT EXISTS display jsonb;
-- Weiterarbeiten nach der Entscheidung (Autonomy Continue): höchstens ein Folgelauf je Freigabe, Status und Antwort des Agenten.
ALTER TABLE public.ai_xforce_approvals ADD COLUMN IF NOT EXISTS followup jsonb;
-- Plugins API: höchstens ein verändernder Plugin-Auftrag zugleich (Install, Update, Reparatur, Entfernen schreiben Agent Tools).
-- Die Plugins API legt die Tabelle bei Bedarf auch selbst an (Installationen ohne Installer).
CREATE TABLE IF NOT EXISTS public.ai_xforce_plugin_jobs (id int PRIMARY KEY CHECK (id = 1), holder text NOT NULL DEFAULT '', until timestamptz NOT NULL DEFAULT 'epoch');
INSERT INTO public.ai_xforce_plugin_jobs (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS ai_xforce_approvals_open_idx ON public.ai_xforce_approvals (status, expires_at);

-- Auslöser: ein Eingangsbeleg je Ereignis und Auslöser (Duplikatschutz, Protokoll, Mengenbremse, einmalige Übergabe an die Runtime).
CREATE TABLE IF NOT EXISTS public.ai_xforce_ingress (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trigger_id integer NOT NULL, member_id integer NOT NULL,
  channel text NOT NULL CHECK (channel ~ '^[A-Za-z]{2,30}$'),
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 998),
  sender text NOT NULL DEFAULT '' CHECK (length(sender) <= 254),
  sender_class text NOT NULL CHECK (sender_class ~ '^[a-z_]{1,30}$'),
  auth text NOT NULL CHECK (auth ~ '^[a-z_]{1,30}$'),
  subject text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('accepted','ignored','processing','done','failed')),
  reason text NOT NULL DEFAULT '',
  execution_id text,
  received_at timestamptz NOT NULL DEFAULT now(), claimed_at timestamptz, done_at timestamptz,
  UNIQUE (trigger_id, external_id));
CREATE INDEX IF NOT EXISTS ai_xforce_ingress_rate_idx ON public.ai_xforce_ingress (trigger_id, received_at) WHERE status<>'ignored';
CREATE INDEX IF NOT EXISTS ai_xforce_ingress_execution_idx ON public.ai_xforce_ingress (execution_id) WHERE execution_id IS NOT NULL;
-- Vorgänger vom 2026-12-13, nie genutzt: nur leer entfernen.
-- Dynamisch (EXECUTE), weil PL/pgSQL statische Abfragen auf eine fehlende Tabelle schon beim Planen ablehnt.
DO $$DECLARE n bigint; BEGIN IF to_regclass('public.ai_xforce_email_ingress') IS NOT NULL THEN EXECUTE 'SELECT count(*) FROM public.ai_xforce_email_ingress' INTO n; IF n = 0 THEN EXECUTE 'DROP TABLE public.ai_xforce_email_ingress'; END IF; END IF; END$$;

-- Team plans and runs (portal team chat).
CREATE TABLE IF NOT EXISTS public.ai_xforce_team_runs (
  plan_id text PRIMARY KEY, owner text NOT NULL, conversation text NOT NULL,
  revision integer NOT NULL CHECK (revision>0), request_id text NOT NULL,
  goal text NOT NULL, plan jsonb,
  status text NOT NULL CHECK (status IN ('planning','draft','approved','running','completed','failed','blocked','uncertain')),
  worker_id text, current_step integer NOT NULL DEFAULT 0, results jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner, conversation));
ALTER TABLE public.ai_xforce_team_runs ADD COLUMN IF NOT EXISTS team_id text NOT NULL DEFAULT 'global';
ALTER TABLE public.ai_xforce_team_runs ADD COLUMN IF NOT EXISTS chat_attachments jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Agent conversation log (also migrated by "Agent Log - Write"); read before the first write.
-- ============================================================
-- AGENT LOG TABLE - NON-DESTRUCTIVE SETUP / MIGRATION
-- ============================================================
-- Safe to run repeatedly. Existing agent_logs data is preserved.
-- ============================================================

CREATE TABLE IF NOT EXISTS agent_logs (
    id SERIAL PRIMARY KEY,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    agent_name VARCHAR(100) NOT NULL,
    prompt_version TEXT NOT NULL,
    source_channel VARCHAR(50) NOT NULL,
    session_id VARCHAR(100) NOT NULL,
    workflow_execution_id VARCHAR(100),
    workflow_id VARCHAR(100),
    user_input TEXT,
    agent_output TEXT,
    processed_for_wiki BOOLEAN DEFAULT FALSE,
    processed_for_reflection BOOLEAN DEFAULT FALSE
);

ALTER TABLE agent_logs
    ALTER COLUMN prompt_version TYPE TEXT;

-- Unterstützt Personalakten-Namen bis 100 Zeichen in der gemeinsamen Runtime.
ALTER TABLE agent_logs ALTER COLUMN agent_name TYPE VARCHAR(100);

ALTER TABLE agent_logs
    ADD COLUMN IF NOT EXISTS workflow_execution_id VARCHAR(100);

ALTER TABLE agent_logs
    ADD COLUMN IF NOT EXISTS workflow_id VARCHAR(100);

CREATE INDEX IF NOT EXISTS idx_agent_logs_workflow_execution_id
    ON agent_logs (workflow_execution_id);

CREATE INDEX IF NOT EXISTS idx_agent_logs_workflow_id_timestamp
    ON agent_logs (workflow_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_agent_logs_agent_timestamp
    ON agent_logs (agent_name, timestamp DESC);

ALTER TABLE agent_logs ADD COLUMN IF NOT EXISTS person_id VARCHAR(100);

ALTER TABLE agent_logs ADD COLUMN IF NOT EXISTS team_id TEXT NOT NULL DEFAULT 'global';
CREATE INDEX IF NOT EXISTS idx_agent_logs_team_agent_timestamp ON agent_logs (team_id, agent_name, timestamp DESC);

-- Herkunft: Mensch oder Automatik. Einzige Quelle der Ableitungsregel (identisch in agent-log-write).
-- Vertrag mit der Tasks API: Sitzung 00000000+Run-ID = Auftragslauf, 00000001+Run-ID = Ergebnispruefung (beide automation).
CREATE OR REPLACE FUNCTION agent_log_origin(p_channel text, p_session text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
 SELECT CASE
  WHEN p_channel = 'PortalChat' AND coalesce(p_session,'') ~ 'portal_chat_0{7}[01][a-f0-9]{32}$' THEN 'automation'
  WHEN p_channel IN ('PortalChat','PortalChatRestricted','PortalHumanChat','Email','InternalChat') THEN 'human'
  WHEN p_channel ~ '^[a-z][a-z0-9-]{1,30}$' AND coalesce(p_session,'') ~ ('_dialog_' || p_channel || '_') THEN 'human'
  ELSE 'automation' END
$fn$;

DO $m$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='agent_logs' AND column_name='origin') THEN
  ALTER TABLE agent_logs ADD COLUMN origin VARCHAR(20) NOT NULL DEFAULT 'automation' CHECK (origin IN ('human','automation'));
  UPDATE agent_logs SET origin = agent_log_origin(source_channel, session_id);
 END IF;
END $m$;
CREATE INDEX IF NOT EXISTS idx_agent_logs_origin_timestamp ON agent_logs (origin, timestamp);

-- Private Chats (Entscheidung 27.12.2026): Fließt Persönliches in eine Antwort ein, markiert das Autonomy Gate das Gespräch (ai_xforce_private_sessions).
-- Ab dann stehen Frage und Antwort nur noch in agent_logs_private; agent_logs behält die Zeile ohne Text. So ist jeder Leser von agent_logs
-- (Company Brain, Learning Brain, Gedächtnis, Historie, Auswertungen) von selbst außen vor. Nur Smart Chat Memory liest die Texte, für dasselbe Gespräch.
CREATE TABLE IF NOT EXISTS public.ai_xforce_private_sessions (
 session_hash text PRIMARY KEY CHECK (session_hash ~ '^[a-f0-9]{40}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.agent_logs_private (
 log_id integer PRIMARY KEY REFERENCES agent_logs(id) ON DELETE CASCADE,
 user_input text, agent_output text
);
-- Alle KI-Mitarbeiter eines Gesprächs und ihre Delegationen teilen dieselbe Kennung (40 Zeichen).
CREATE OR REPLACE FUNCTION public.ai_xforce_session_hash(p_session text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
 SELECT (regexp_match(coalesce(p_session,''),'(?:portal_chat_|portal_human_|team_delegate_)([a-f0-9]{40})'))[1]
$fn$;
CREATE OR REPLACE FUNCTION public.ai_xforce_session_private(p_session text) RETURNS boolean LANGUAGE sql STABLE AS $fn$
 SELECT EXISTS (SELECT 1 FROM public.ai_xforce_private_sessions s WHERE s.session_hash = public.ai_xforce_session_hash(p_session))
$fn$;
-- Rohspeicher des Laufs (agent_chat_memory, je Execution, von keinem anderen Lauf gelesen) nach einem privaten Lauf entfernen.
CREATE OR REPLACE FUNCTION public.ai_xforce_private_memory_drop(p_workflow text, p_execution text) RETURNS integer LANGUAGE plpgsql AS $fn$
DECLARE n integer := 0;
BEGIN
 IF coalesce(p_workflow,'') <> '' AND coalesce(p_execution,'') <> '' AND to_regclass('public.agent_chat_memory') IS NOT NULL THEN
  EXECUTE 'DELETE FROM public.agent_chat_memory WHERE session_id = $1' USING 'smart:v1:' || p_workflow || ':' || p_execution;
  GET DIAGNOSTICS n = ROW_COUNT;
 END IF;
 RETURN n;
END $fn$;

-- agent_chat_memory is created by the Postgres Chat Memory node.


-- Smart Files (also created by "Smart Files"); read by Internal Talk and Set Global Context.
CREATE TABLE IF NOT EXISTS public.ai_xforce_file_registry (
 asset_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id text NOT NULL, scope_id text NOT NULL, request_id uuid NOT NULL,
 file_name text NOT NULL, mime_type text NOT NULL,
 size_bytes bigint NOT NULL CHECK(size_bytes > 0),
 status text NOT NULL CHECK(status IN ('pending','ready','expired')),
 created_at timestamptz NOT NULL DEFAULT now(),
 last_access_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 external_ref jsonb,
 UNIQUE(owner_id,scope_id,request_id)
);
CREATE INDEX IF NOT EXISTS ai_xforce_files_scope_idx ON public.ai_xforce_file_registry(owner_id,scope_id,expires_at);
CREATE TABLE IF NOT EXISTS public.ai_xforce_file_quota_lock (id int PRIMARY KEY CHECK(id=1));
ALTER TABLE public.ai_xforce_file_registry ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE TABLE IF NOT EXISTS public.ai_xforce_file_leases (
 asset_id uuid NOT NULL REFERENCES public.ai_xforce_file_registry(asset_id) ON DELETE CASCADE,
 lease_id uuid NOT NULL, expires_at timestamptz NOT NULL,
 PRIMARY KEY(asset_id,lease_id)
);
CREATE INDEX IF NOT EXISTS ai_xforce_files_cleanup_idx ON public.ai_xforce_file_registry(expires_at) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS public.ai_xforce_file_cache (
 asset_id uuid PRIMARY KEY REFERENCES public.ai_xforce_file_registry(asset_id) ON DELETE CASCADE,
 data bytea NOT NULL CHECK(octet_length(data)>0)
);
CREATE TABLE IF NOT EXISTS public.ai_xforce_file_email_links (
 message_id text NOT NULL CHECK(length(message_id) BETWEEN 3 AND 998),
 agent_workflow_id text NOT NULL,
 recipient text NOT NULL,
 owner_id text NOT NULL,
 scope_id text NOT NULL,
 asset_ids uuid[] NOT NULL CHECK(cardinality(asset_ids) BETWEEN 1 AND 3),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(message_id,agent_workflow_id,recipient)
);
CREATE INDEX IF NOT EXISTS ai_xforce_file_email_links_expiry ON public.ai_xforce_file_email_links(expires_at);
-- Smart Files functions (same definitions as node "Create Registry" in "Smart Files"; without them storing, resolving and cleanup fail).
CREATE OR REPLACE FUNCTION public.ai_xforce_file_store(p jsonb, p_data text)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE r public.ai_xforce_file_registry%ROWTYPE; b bytea; used_bytes bigint;
BEGIN
 b:=decode(p_data,'base64');
 IF octet_length(b)<> (p->>'sizeBytes')::bigint OR octet_length(b) NOT BETWEEN 1 AND (p->>'maxFileBytes')::int THEN
 RAISE EXCEPTION 'Invalid file size'; END IF;
 PERFORM id FROM public.ai_xforce_file_quota_lock WHERE id=1 FOR UPDATE;
 SELECT * INTO r FROM public.ai_xforce_file_registry WHERE owner_id=p->>'ownerId' AND scope_id=p->>'scopeId' AND request_id=(p->>'requestId')::uuid;
 IF FOUND THEN
  IF r.status='ready' AND r.deleted_at IS NULL AND r.expires_at>now() AND r.file_name=p->>'fileName' AND r.mime_type=p->>'mimeType' AND EXISTS(SELECT 1 FROM public.ai_xforce_file_cache c WHERE c.asset_id=r.asset_id AND c.data=b) THEN
   RETURN to_jsonb(r);
  END IF;
  RAISE EXCEPTION 'Request ID already used';
 END IF;
 SELECT COALESCE(sum(size_bytes),0) INTO used_bytes FROM public.ai_xforce_file_registry WHERE deleted_at IS NULL;
 IF used_bytes+octet_length(b)>(p->>'maxCacheBytes')::bigint THEN RAISE EXCEPTION 'Smart Files cache quota exceeded'; END IF;
 INSERT INTO public.ai_xforce_file_registry(owner_id,scope_id,request_id,file_name,mime_type,size_bytes,status,expires_at)
 VALUES(p->>'ownerId',p->>'scopeId',(p->>'requestId')::uuid,p->>'fileName',p->>'mimeType',octet_length(b),'ready',now()+make_interval(days=>(p->>'ttlDays')::int)) RETURNING * INTO r;
 INSERT INTO public.ai_xforce_file_cache(asset_id,data) VALUES(r.asset_id,b);
 RETURN to_jsonb(r);
END; $fn$;
CREATE OR REPLACE FUNCTION public.ai_xforce_file_lease(p jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE r public.ai_xforce_file_registry%ROWTYPE; until_at timestamptz;
BEGIN
 PERFORM id FROM public.ai_xforce_file_quota_lock WHERE id=1 FOR UPDATE;
 SELECT * INTO r FROM public.ai_xforce_file_registry f
 WHERE f.asset_id=(p->>'assetId')::uuid AND f.owner_id=p->>'ownerId' AND f.scope_id=p->>'scopeId'
 AND f.status='ready' AND f.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'File unavailable'; END IF;
 IF p->>'operation'='release' THEN
  DELETE FROM public.ai_xforce_file_leases WHERE asset_id=r.asset_id AND lease_id=(p->>'leaseId')::uuid;
  RETURN jsonb_build_object('assetId',r.asset_id,'status','released');
 END IF;
 IF r.expires_at<=now() AND NOT EXISTS(SELECT 1 FROM public.ai_xforce_file_leases l WHERE l.asset_id=r.asset_id AND l.expires_at>now()) THEN
  RAISE EXCEPTION 'File expired';
 END IF;
 until_at:=now()+make_interval(hours=>(p->>'leaseHours')::int);
 INSERT INTO public.ai_xforce_file_leases(asset_id,lease_id,expires_at) VALUES(r.asset_id,(p->>'leaseId')::uuid,until_at)
 ON CONFLICT(asset_id,lease_id) DO UPDATE SET expires_at=EXCLUDED.expires_at;
 UPDATE public.ai_xforce_file_registry SET last_access_at=now(),expires_at=GREATEST(expires_at,now()+make_interval(days=>(p->>'ttlDays')::int)) WHERE asset_id=r.asset_id;
 RETURN jsonb_build_object('assetId',r.asset_id,'leaseId',p->>'leaseId','status','leased','leaseExpiresAt',until_at);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.ai_xforce_file_resolve(p jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE r public.ai_xforce_file_registry%ROWTYPE; b bytea;
BEGIN
 PERFORM id FROM public.ai_xforce_file_quota_lock WHERE id=1 FOR UPDATE;
 SELECT * INTO r FROM public.ai_xforce_file_registry f
 WHERE f.asset_id=(p->>'assetId')::uuid AND f.owner_id=p->>'ownerId' AND f.scope_id=p->>'scopeId'
 AND f.status='ready' AND f.deleted_at IS NULL AND (f.expires_at>now() OR EXISTS(SELECT 1 FROM public.ai_xforce_file_leases l WHERE l.asset_id=f.asset_id AND l.expires_at>now())) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'File unavailable'; END IF;
 SELECT data INTO b FROM public.ai_xforce_file_cache WHERE asset_id=r.asset_id;
 IF NOT FOUND OR octet_length(b)<>r.size_bytes THEN RAISE EXCEPTION 'File cache inconsistent'; END IF;
 UPDATE public.ai_xforce_file_registry SET last_access_at=now(),expires_at=GREATEST(expires_at,now()+make_interval(days=>(p->>'ttlDays')::int)) WHERE asset_id=r.asset_id RETURNING * INTO r;
 RETURN jsonb_build_object('asset',to_jsonb(r),'contentBase64',encode(b,'base64'));
END; $fn$;
CREATE OR REPLACE FUNCTION public.ai_xforce_file_email_link(p jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE ids uuid[]; n int; expiry timestamptz; existing public.ai_xforce_file_email_links%ROWTYPE;
BEGIN
 IF coalesce(p->>'messageId','') !~ '^<[^<>[:space:]]+@[^<>[:space:]]+>$'
 OR length(p->>'messageId')>998 OR coalesce(p->>'agentWorkflowId','') !~ '^[A-Za-z0-9_-]{3,80}$'
 OR coalesce(p->>'recipient','') !~ '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
 OR NOT (
 (coalesce(p->>'ownerId','') ~ '^portal:[a-f0-9]{40}$' AND coalesce(p->>'scopeId','') ~ '^portal:(global|default|[a-f0-9-]{36}):[A-Za-z0-9_-]{3,80}:[a-f0-9]{40}$')
 OR (coalesce(p->>'ownerId','') = 'email:'||encode(sha256(convert_to(lower(p->>'recipient'),'UTF8')),'hex') AND coalesce(p->>'scopeId','') ~ '^email:global:[A-Za-z0-9_-]{3,80}:[a-f0-9]{64}$')
 OR (coalesce(p->>'ownerId','') ~ '^portal:[a-f0-9]{40}$' AND coalesce(p->>'scopeId','') ~ '^teamrun:(global|default|[a-f0-9-]{36}):[a-f0-9-]{36}:[1-9][0-9]{0,9}:[0-9]{1,20}$'
 AND EXISTS(SELECT 1 FROM public.ai_xforce_team_runs t WHERE t.owner=p->>'ownerId' AND t.status='running' AND (p->>'scopeId')='teamrun:'||t.team_id||':'||t.plan_id||':'||t.revision||':'||t.worker_id AND t.plan->'steps'->(t.current_step-1)->>'agentId'=p->>'agentWorkflowId'))
 )
 OR (split_part(coalesce(p->>'scopeId',''),':',1)<>'teamrun' AND split_part(coalesce(p->>'scopeId',''),':',3)<>(p->>'agentWorkflowId'))
 OR jsonb_typeof(p->'assetIds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid mail link'; END IF;
 SELECT array_agg(DISTINCT value::uuid ORDER BY value::uuid) INTO ids FROM jsonb_array_elements_text(p->'assetIds');
 IF coalesce(cardinality(ids),0) NOT BETWEEN 1 AND 3 OR cardinality(ids)<>jsonb_array_length(p->'assetIds') THEN RAISE EXCEPTION 'Invalid mail asset selection'; END IF;
 SELECT count(*),min(f.expires_at) INTO n,expiry FROM public.ai_xforce_file_registry f JOIN public.ai_xforce_file_cache c USING(asset_id)
 WHERE f.asset_id=ANY(ids) AND f.owner_id=p->>'ownerId' AND f.scope_id=p->>'scopeId' AND f.status='ready' AND f.deleted_at IS NULL AND f.expires_at>now();
 IF n<>cardinality(ids) THEN RAISE EXCEPTION 'Mail assets unavailable'; END IF;
 expiry:=LEAST(expiry,now()+interval '7 days');
 INSERT INTO public.ai_xforce_file_email_links(message_id,agent_workflow_id,recipient,owner_id,scope_id,asset_ids,expires_at)
 VALUES(p->>'messageId',p->>'agentWorkflowId',lower(p->>'recipient'),p->>'ownerId',p->>'scopeId',ids,expiry)
 ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT existing FROM public.ai_xforce_file_email_links WHERE message_id=p->>'messageId' AND agent_workflow_id=p->>'agentWorkflowId' AND recipient=lower(p->>'recipient');
 IF existing.owner_id<>p->>'ownerId' OR existing.scope_id<>p->>'scopeId' OR existing.asset_ids<>ids THEN RAISE EXCEPTION 'Mail link conflict'; END IF;
 RETURN jsonb_build_object('linked',true,'assetCount',cardinality(ids),'expiresAt',existing.expires_at);
END; $fn$;
CREATE OR REPLACE FUNCTION public.ai_xforce_file_email_reply(p jsonb)
RETURNS jsonb LANGUAGE sql STABLE AS $fn$
 SELECT CASE WHEN count(f.asset_id)=cardinality(l.asset_ids) THEN jsonb_build_object('ownerId',l.owner_id,'scopeId',l.scope_id,'available',true,'assets',jsonb_agg(jsonb_build_object('assetId',f.asset_id,'fileName',f.file_name,'mimeType',f.mime_type,'status','ready','expiresAt',f.expires_at,'archived',f.external_ref IS NOT NULL) ORDER BY f.asset_id)) ELSE NULL END
 FROM public.ai_xforce_file_email_links l
 LEFT JOIN public.ai_xforce_file_registry f ON f.asset_id=ANY(l.asset_ids) AND f.owner_id=l.owner_id AND f.scope_id=l.scope_id AND f.status='ready' AND f.deleted_at IS NULL AND f.expires_at>now() AND EXISTS(SELECT 1 FROM public.ai_xforce_file_cache c WHERE c.asset_id=f.asset_id)
 WHERE l.message_id=p->>'messageId' AND l.agent_workflow_id=p->>'agentWorkflowId' AND l.recipient=lower(p->>'recipient') AND l.expires_at>now()
 GROUP BY l.message_id,l.agent_workflow_id,l.recipient,l.owner_id,l.scope_id,l.asset_ids;
$fn$;

CREATE OR REPLACE FUNCTION public.ai_xforce_files_cleanup(p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE ids uuid[]; n int; bytes bigint;
BEGIN
 PERFORM id FROM public.ai_xforce_file_quota_lock WHERE id=1 FOR UPDATE;
 DELETE FROM public.ai_xforce_file_email_links WHERE expires_at<=now();
 DELETE FROM public.ai_xforce_file_leases WHERE expires_at<=now();
 SELECT array_agg(x.asset_id) INTO ids FROM (
 SELECT f.asset_id FROM public.ai_xforce_file_registry f WHERE f.deleted_at IS NULL AND f.expires_at<=now()
 AND NOT EXISTS(SELECT 1 FROM public.ai_xforce_file_leases l WHERE l.asset_id=f.asset_id AND l.expires_at>now())
 ORDER BY f.expires_at LIMIT LEAST(GREATEST(p_limit,1),500) FOR UPDATE SKIP LOCKED) x;
 IF ids IS NULL THEN RETURN jsonb_build_object('deletedFiles',0,'releasedBytes',0); END IF;
 DELETE FROM public.ai_xforce_file_cache WHERE asset_id=ANY(ids);
 WITH u AS(UPDATE public.ai_xforce_file_registry SET status='expired',deleted_at=now() WHERE asset_id=ANY(ids) RETURNING size_bytes)
 SELECT count(*)::int,COALESCE(sum(size_bytes),0) INTO n,bytes FROM u;
 RETURN jsonb_build_object('deletedFiles',n,'releasedBytes',bytes);
END; $fn$;

-- Notaus (System Halt API): eine Zeile; Autonomy Gate, Master Runtime und Email - Send prüfen „halted“ bei jedem Aufruf.
-- Die System Halt API legt die Tabelle bei Bedarf auch selbst an (Installationen ohne Installer).
CREATE TABLE IF NOT EXISTS public.ai_xforce_system_halt (id int PRIMARY KEY CHECK (id = 1), halted boolean NOT NULL DEFAULT false, changed_at timestamptz, changed_by jsonb, reason text NOT NULL DEFAULT '', snapshot jsonb NOT NULL DEFAULT '[]', result jsonb NOT NULL DEFAULT '{}');
INSERT INTO public.ai_xforce_system_halt (id) VALUES (1) ON CONFLICT DO NOTHING;
