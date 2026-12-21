-- Innovation Brain und Learning Brain: Tabellen und Funktionen (idempotent).
-- Wird vom Installer über die PostgreSQL-Credential ausgeführt.

-- ===== Learning Brain: Erkenntnisse =====
BEGIN;
CREATE TABLE IF NOT EXISTS learning_brain_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_key text NOT NULL UNIQUE CHECK(length(client_key) BETWEEN 1 AND 200),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 observation text NOT NULL CHECK(length(btrim(observation)) BETWEEN 1 AND 12000),
 insight text NOT NULL CHECK(length(btrim(insight)) BETWEEN 1 AND 12000),
 recommendation text NOT NULL DEFAULT '' CHECK(length(recommendation)<=12000),
 source text NOT NULL CHECK(length(btrim(source)) BETWEEN 1 AND 1000),
 category text NOT NULL DEFAULT 'general' CHECK(length(category)<=100),
 evidence_status text NOT NULL DEFAULT 'observation' CHECK(evidence_status IN ('observation','hypothesis','validated','refuted')),
 validation_evidence text NOT NULL DEFAULT '' CHECK(length(validation_evidence)<=12000),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(evidence_status NOT IN ('validated','refuted') OR length(btrim(validation_evidence))>0)
);
CREATE INDEX IF NOT EXISTS learning_brain_records_fts_idx ON learning_brain_records USING gin(to_tsvector('german',title||' '||observation||' '||insight||' '||recommendation||' '||category));
CREATE INDEX IF NOT EXISTS learning_brain_records_created_idx ON learning_brain_records(created_at DESC,id);
CREATE OR REPLACE FUNCTION learning_brain_access(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE r learning_brain_records%ROWTYPE; k text; a text:=p->>'action'; q text:=btrim(coalesce(p->>'query','')); lim int:=least(50,greatest(1,coalesce((p->>'limit')::int,10))); off int:=greatest(0,coalesce((p->>'offset')::int,0)); cat text:=nullif(btrim(coalesce(p->>'category','')),''); st text:=nullif(btrim(coalesce(p->>'evidence_status','')),''); payload jsonb; inserted boolean;
BEGIN
 IF a='capture' THEN
  k:=btrim(coalesce(p->>'client_key',''));
  INSERT INTO learning_brain_records(client_key,title,observation,insight,recommendation,source,category,evidence_status,validation_evidence)
  VALUES(k,p->>'title',p->>'observation',p->>'insight',coalesce(p->>'recommendation',''),p->>'source',coalesce(cat,'general'),coalesce(st,'observation'),coalesce(p->>'validation_evidence',''))
  ON CONFLICT(client_key) DO NOTHING RETURNING * INTO r;
  inserted:=FOUND;
  IF NOT inserted THEN
   SELECT * INTO STRICT r FROM learning_brain_records WHERE client_key=k;
   IF (r.title,r.observation,r.insight,r.recommendation,r.source,r.category,r.evidence_status,r.validation_evidence) IS DISTINCT FROM
    (p->>'title',p->>'observation',p->>'insight',coalesce(p->>'recommendation',''),p->>'source',coalesce(cat,'general'),coalesce(st,'observation'),coalesce(p->>'validation_evidence','')) THEN
    RAISE EXCEPTION 'client_key bereits mit anderem Inhalt belegt';
   END IF;
  END IF;
  RETURN jsonb_build_object('stored',true,'created',inserted,'record',to_jsonb(r));
 ELSIF a='get' THEN
  SELECT * INTO r FROM learning_brain_records WHERE id=(p->>'record_id')::uuid;
  IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
  RETURN jsonb_build_object('found',true,'record',to_jsonb(r));
 ELSIF a='search' THEN
  IF length(q)>1000 OR off>100000 THEN RAISE EXCEPTION 'Ungültige Suchparameter'; END IF;
  IF st IS NOT NULL AND st NOT IN ('observation','hypothesis','validated','refuted') THEN RAISE EXCEPTION 'Ungültiger Evidenzstatus'; END IF;
  WITH matched AS (
   SELECT id,title,left(insight,500) AS insight_excerpt,source,category,evidence_status,created_at,
    CASE WHEN q='' THEN 0::real ELSE ts_rank_cd(to_tsvector('german',title||' '||observation||' '||insight||' '||recommendation||' '||category),websearch_to_tsquery('german',q)) END AS rank
   FROM learning_brain_records
   WHERE (cat IS NULL OR category=cat) AND (st IS NULL OR evidence_status=st)
   AND (q='' OR to_tsvector('german',title||' '||observation||' '||insight||' '||recommendation||' '||category) @@ websearch_to_tsquery('german',q)
   OR strpos(lower(title||' '||observation||' '||insight||' '||recommendation||' '||category),lower(q))>0)
  ), paged AS (SELECT * FROM matched ORDER BY rank DESC,created_at DESC,id LIMIT lim OFFSET off)
  SELECT jsonb_build_object('total_count',(SELECT count(*) FROM matched),'items',coalesce((SELECT jsonb_agg(to_jsonb(paged) ORDER BY rank DESC,created_at DESC,id) FROM paged),'[]'::jsonb),'limit',lim,'offset',off,'has_more',(SELECT count(*) FROM matched)>off+lim) INTO payload;
  RETURN payload;
 ELSE RAISE EXCEPTION 'Unbekannte Aktion';
 END IF;
END; $fn$;
COMMIT;
SELECT true AS initialized;

-- ===== Learning Brain: Prüfberichte =====
CREATE TABLE IF NOT EXISTS learning_brain_reviews (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
snapshot_key text NOT NULL UNIQUE,
prompt_version text NOT NULL,
source_ids jsonb NOT NULL CHECK(jsonb_typeof(source_ids)='array' AND jsonb_array_length(source_ids) BETWEEN 2 AND 50),
available_count integer NOT NULL CHECK(available_count>=jsonb_array_length(source_ids)),
lookback_days integer NOT NULL CHECK(lookback_days BETWEEN 1 AND 365),
findings jsonb NOT NULL CHECK(jsonb_typeof(findings)='array' AND jsonb_array_length(findings)<=8),
created_at timestamptz NOT NULL DEFAULT now()
);
SELECT to_regclass('learning_brain_reviews') IS NOT NULL AS ready;

-- ===== Learning Brain: Transfervorschläge =====
CREATE TABLE IF NOT EXISTS learning_brain_transfers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 review_id uuid NOT NULL UNIQUE REFERENCES learning_brain_reviews(id),
 prompt_version text NOT NULL CHECK(length(prompt_version) BETWEEN 1 AND 80),
 proposals jsonb NOT NULL CHECK(jsonb_typeof(proposals)='array' AND jsonb_array_length(proposals)<=5),
 created_at timestamptz NOT NULL DEFAULT now()
);
SELECT to_regclass('learning_brain_transfers') IS NOT NULL AS ready;

-- ===== Learning Brain: Lernexperimente =====
BEGIN;
CREATE TABLE IF NOT EXISTS learning_brain_experiments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 transfer_id uuid NOT NULL REFERENCES learning_brain_transfers(id),
 proposal_index integer NOT NULL CHECK(proposal_index BETWEEN 1 AND 5),
 plan jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 task_id bigint UNIQUE,
 evaluation jsonb,
 learning_id uuid UNIQUE REFERENCES learning_brain_records(id),
 evaluated_at timestamptz,
 UNIQUE(transfer_id,proposal_index),
 CHECK((task_id IS NULL AND evaluation IS NULL AND learning_id IS NULL AND evaluated_at IS NULL) OR (task_id IS NOT NULL AND evaluation IS NOT NULL AND learning_id IS NOT NULL AND evaluated_at IS NOT NULL))
);
CREATE OR REPLACE FUNCTION learning_brain_experiment_access(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE a text:=p->>'action'; x learning_brain_experiments%ROWTYPE; proposal jsonb; spec jsonb:=p->'plan'; e jsonb:=p->'evaluation'; t jsonb:=p->'task'; outcome text; delta numeric; l jsonb; marker text; metric text; evidence text;
BEGIN
 IF a='summary' THEN
  RETURN jsonb_build_object('planned',(SELECT count(*) FROM learning_brain_experiments),'evaluated',(SELECT count(*) FROM learning_brain_experiments WHERE evaluated_at IS NOT NULL),'target_met',(SELECT count(*) FROM learning_brain_experiments WHERE evaluation->>'outcome'='target_met'),'target_missed',(SELECT count(*) FROM learning_brain_experiments WHERE evaluation->>'outcome'='target_missed'),'guard_failed',(SELECT count(*) FROM learning_brain_experiments WHERE evaluation->>'outcome'='guard_failed'),'pending',(SELECT count(*) FROM learning_brain_experiments WHERE evaluated_at IS NULL));
 ELSIF a='get' THEN
  IF p ? 'experiment_id' THEN SELECT * INTO x FROM learning_brain_experiments WHERE id=(p->>'experiment_id')::uuid;
  ELSE SELECT * INTO x FROM learning_brain_experiments WHERE transfer_id=(p->>'transfer_id')::uuid AND proposal_index=(p->>'proposal_index')::int; END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
  SELECT proposals->(x.proposal_index-1) INTO proposal FROM learning_brain_transfers WHERE id=x.transfer_id;
  spec:=x.plan;
  marker:='[Learning Experiment: '||x.id::text||']';
  RETURN jsonb_build_object('found',true,'experiment',to_jsonb(x),'experiment_id',x.id,'task_created',false,'already_evaluated',x.evaluated_at IS NOT NULL,'task_draft',jsonb_build_object('title',left('Lernexperiment: '||(proposal->>'title'),150),'description',marker||E'\nPrüfe den Vorschlag ausschließlich in einem isolierten, reversiblen Versuch. Keine produktive Änderung ohne gesonderte Freigabe.\n'||coalesce(proposal->>'next_step',proposal->>'title','')||E'\nMessmethode: '||(spec->>'method')||E'\nBaseline: '||(spec->>'baseline')||' '||(spec->>'unit')||E'\nZiel: '||(spec->>'target')||' '||(spec->>'unit')||E'\nQualitätsgrenze: '||(spec->>'guard'),'expectedOutcome','Vergleichbare Messung mit Quellenbeleg, Qualitätsprüfung, Ergebnis und Rollback-Empfehlung.','triggerType','manual','completionMode','review'));
 ELSIF a='plan' THEN
  IF p->'approved' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(spec) IS DISTINCT FROM 'object' OR coalesce(spec->>'direction','') NOT IN ('lower','higher') OR jsonb_typeof(spec->'baseline') IS DISTINCT FROM 'number' OR jsonb_typeof(spec->'target') IS DISTINCT FROM 'number' OR coalesce(length(btrim(spec->>'metric')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(btrim(spec->>'unit')),0) NOT BETWEEN 1 AND 50 OR coalesce(length(btrim(spec->>'method')),0) NOT BETWEEN 1 AND 1500 OR coalesce(length(btrim(spec->>'guard')),0) NOT BETWEEN 1 AND 500 OR coalesce(length(btrim(spec->>'baseline_evidence')),0) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Freigegebener Messplan erforderlich'; END IF;
  IF (spec->>'direction'='lower' AND (spec->>'target')::numeric >= (spec->>'baseline')::numeric) OR (spec->>'direction'='higher' AND (spec->>'target')::numeric <= (spec->>'baseline')::numeric) THEN RAISE EXCEPTION 'Ziel muss eine Verbesserung gegenüber Baseline definieren'; END IF;
  SELECT proposals->((p->>'proposal_index')::int-1) INTO proposal FROM learning_brain_transfers WHERE id=(p->>'transfer_id')::uuid;
  IF coalesce(proposal->>'type','')<>'improvement' OR coalesce(proposal->>'status','')<>'draft' OR (p->>'proposal_index')::int NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Kein gültiger Verbesserungsvorschlag'; END IF;
  INSERT INTO learning_brain_experiments(transfer_id,proposal_index,plan) VALUES((p->>'transfer_id')::uuid,(p->>'proposal_index')::int,spec) ON CONFLICT(transfer_id,proposal_index) DO NOTHING;
  SELECT * INTO STRICT x FROM learning_brain_experiments WHERE transfer_id=(p->>'transfer_id')::uuid AND proposal_index=(p->>'proposal_index')::int;
  IF x.plan IS DISTINCT FROM spec THEN RAISE EXCEPTION 'Für diesen Vorschlag existiert bereits ein anderer Messplan'; END IF;
  marker:='[Learning Experiment: '||x.id::text||']';
  RETURN jsonb_build_object('found',true,'experiment',to_jsonb(x),'experiment_id',x.id,'task_created',false,'already_evaluated',x.evaluated_at IS NOT NULL,'task_draft',jsonb_build_object('title',left('Lernexperiment: '||(proposal->>'title'),150),'description',marker||E'\nPrüfe den Vorschlag ausschließlich in einem isolierten, reversiblen Versuch. Keine produktive Änderung ohne gesonderte Freigabe.\n'||coalesce(proposal->>'next_step',proposal->>'title','')||E'\nMessmethode: '||(spec->>'method')||E'\nBaseline: '||(spec->>'baseline')||' '||(spec->>'unit')||E'\nZiel: '||(spec->>'target')||' '||(spec->>'unit')||E'\nQualitätsgrenze: '||(spec->>'guard'),'expectedOutcome','Vergleichbare Messung mit Quellenbeleg, Qualitätsprüfung, Ergebnis und Rollback-Empfehlung.','triggerType','manual','completionMode','review'));
 ELSIF a='evaluate' THEN
  IF p->'approved' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(e->'actual') IS DISTINCT FROM 'number' OR jsonb_typeof(e->'guard_passed') IS DISTINCT FROM 'boolean' OR coalesce(length(btrim(e->>'evidence')),0) NOT BETWEEN 1 AND 1000 OR coalesce(length(btrim(e->>'assessment')),0) NOT BETWEEN 1 AND 1500 THEN RAISE EXCEPTION 'Freigegebene Messung mit Evidenz erforderlich'; END IF;
  SELECT * INTO STRICT x FROM learning_brain_experiments WHERE id=(p->>'experiment_id')::uuid FOR UPDATE;
  IF t->>'status' IS DISTINCT FROM 'done' OR t->>'completionMode' IS DISTINCT FROM 'review' OR t->>'triggerType' IS DISTINCT FROM 'manual' OR coalesce(t->>'runId','')='' OR t->>'marker' IS DISTINCT FROM ('[Learning Experiment: '||x.id::text||']') OR coalesce((t->>'createdAt')::timestamptz,'-infinity')<x.created_at OR coalesce((t->>'completedAt')::timestamptz,'-infinity')<x.created_at THEN RAISE EXCEPTION 'Kein abgeschlossener, manuell abgenommener verknüpfter Auftrag'; END IF;
  spec:=x.plan;
  delta:=CASE WHEN spec->>'direction'='lower' THEN (spec->>'baseline')::numeric-(e->>'actual')::numeric ELSE (e->>'actual')::numeric-(spec->>'baseline')::numeric END;
  outcome:=CASE WHEN e->'guard_passed'='false'::jsonb THEN 'guard_failed' WHEN (spec->>'direction'='lower' AND (e->>'actual')::numeric<=(spec->>'target')::numeric) OR (spec->>'direction'='higher' AND (e->>'actual')::numeric>=(spec->>'target')::numeric) THEN 'target_met' ELSE 'target_missed' END;
  e:=e||jsonb_build_object('outcome',outcome,'improvement_delta',delta,'task_revision',(t->>'revision')::int,'task_run_id',t->>'runId');
  IF x.evaluated_at IS NOT NULL THEN
   IF x.task_id=(t->>'id')::bigint AND x.evaluation=e THEN RETURN jsonb_build_object('stored',true,'created',false,'experiment_id',x.id,'learning_id',x.learning_id,'outcome',outcome); END IF;
   RAISE EXCEPTION 'Experiment bereits anders ausgewertet';
  END IF;
  metric:=spec->>'metric'; evidence:=e->>'evidence';
  l:=learning_brain_access(jsonb_build_object('action','capture','client_key','evaluation:'||x.id::text,'title',left('Lernexperiment: '||metric,200),'observation','Dokumentierter Vorher-Nachher-Vergleich: '||(spec->>'baseline')||' → '||(e->>'actual')||' '||(spec->>'unit')||'; Ziel: '||(spec->>'target')||'; Qualitätsgrenze eingehalten: '||(e->>'guard_passed')||'.','insight',e->>'assessment','recommendation',CASE WHEN outcome='target_met' THEN 'Übertragbarkeit vor einer breiteren Einführung prüfen.' ELSE 'Versuch prüfen; keine automatische Einführung.' END,'source','Learning Experiment '||x.id::text||'; Tasks.id '||(t->>'id')||'; Messbeleg: '||left(evidence,750),'category','experiment','evidence_status','observation'));
  UPDATE learning_brain_experiments SET task_id=(t->>'id')::bigint,evaluation=e,learning_id=(l#>>'{record,id}')::uuid,evaluated_at=now() WHERE id=x.id RETURNING * INTO x;
  RETURN jsonb_build_object('stored',true,'created',true,'experiment_id',x.id,'learning_id',x.learning_id,'outcome',outcome,'improvement_delta',delta);
 ELSE RAISE EXCEPTION 'Ungültige Experimentaktion'; END IF;
END; $fn$;
COMMIT;
SELECT true AS initialized;

-- ===== Innovation Brain =====
-- Innovation Brain MVP | PostgreSQL 17 / pgvector
-- Nur neue innovation_*-Objekte; bestehendes Company Brain bleibt unberührt.
-- Vor Produktivsetzung DB-Backup und Berechtigungen prüfen. Einmalig manuell ausführen.
BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS innovation_captures (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 raw_text text NOT NULL CHECK (length(btrim(raw_text)) > 0),
 source text NOT NULL DEFAULT 'chat',
 client_key text UNIQUE,
 captured_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS innovation_captures_time_idx ON innovation_captures(captured_at DESC);

CREATE TABLE IF NOT EXISTS innovation_ideas (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 origin_capture_id uuid NOT NULL REFERENCES innovation_captures(id),
 title text NOT NULL,
 current_text text NOT NULL,
 summary text NOT NULL DEFAULT '',
 topics text[] NOT NULL DEFAULT '{}',
 open_questions text[] NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
 implementation_status text NOT NULL DEFAULT 'open' CHECK (implementation_status IN ('open','in_progress','on_hold','partially_implemented','done','rejected')),
 current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
-- Bestehende Datensätze verlustfrei nachrüsten; Default gilt auch für frühere Ideen.
ALTER TABLE innovation_ideas ADD COLUMN IF NOT EXISTS implementation_status text NOT NULL DEFAULT 'open';
DO $migrate$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='innovation_ideas'::regclass AND conname='innovation_ideas_implementation_status_check' AND pg_get_constraintdef(oid) NOT LIKE '%rejected%') THEN
   ALTER TABLE innovation_ideas DROP CONSTRAINT innovation_ideas_implementation_status_check;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='innovation_ideas'::regclass AND conname='innovation_ideas_implementation_status_check') THEN
   ALTER TABLE innovation_ideas ADD CONSTRAINT innovation_ideas_implementation_status_check CHECK (implementation_status IN ('open','in_progress','on_hold','partially_implemented','done','rejected'));
 END IF;
END $migrate$;
CREATE INDEX IF NOT EXISTS innovation_ideas_implementation_status_idx ON innovation_ideas(implementation_status);
CREATE INDEX IF NOT EXISTS innovation_ideas_status_time_idx ON innovation_ideas(status,created_at DESC);
CREATE INDEX IF NOT EXISTS innovation_ideas_topics_idx ON innovation_ideas USING gin(topics);
CREATE INDEX IF NOT EXISTS innovation_ideas_fts_idx ON innovation_ideas USING gin(to_tsvector('german', coalesce(title,'') || ' ' || coalesce(current_text,'') || ' ' || coalesce(summary,'')));

CREATE TABLE IF NOT EXISTS innovation_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 idea_id uuid NOT NULL REFERENCES innovation_ideas(id),
 version integer NOT NULL CHECK (version >= 1),
 capture_id uuid REFERENCES innovation_captures(id),
 content text NOT NULL,
 change_type text NOT NULL CHECK (change_type IN ('capture','revise','archive','restore','implementation_status')),
 change_note text NOT NULL DEFAULT '',
 actor text NOT NULL DEFAULT 'system',
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(idea_id,version)
);
-- Historische Versionen bleiben bestehen. Der Typ für reine Statuswechsel kommt hinzu.
DO $migrate$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='innovation_versions'::regclass AND conname='innovation_versions_change_type_check' AND pg_get_constraintdef(oid) NOT LIKE '%implementation_status%') THEN
  ALTER TABLE innovation_versions DROP CONSTRAINT innovation_versions_change_type_check;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='innovation_versions'::regclass AND conname='innovation_versions_change_type_check') THEN
  ALTER TABLE innovation_versions ADD CONSTRAINT innovation_versions_change_type_check CHECK (change_type IN ('capture','revise','archive','restore','implementation_status'));
 END IF;
END $migrate$;
CREATE INDEX IF NOT EXISTS innovation_versions_idea_idx ON innovation_versions(idea_id,version DESC);

CREATE TABLE IF NOT EXISTS innovation_links (
 idea_id uuid NOT NULL REFERENCES innovation_ideas(id),
 related_idea_id uuid NOT NULL REFERENCES innovation_ideas(id),
 relation text NOT NULL CHECK (relation IN ('related','extends','contradicts','replaces','combines')),
 note text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (idea_id,related_idea_id,relation),
 CHECK (idea_id <> related_idea_id)
);

-- Eigenständiger Vektorspeicher. Das Modell text-embedding-3-small erzeugt 1536 Dimensionen.
-- Nur der jeweils aktuelle aktive Stand wird hier indiziert; die Historie liegt in den relationalen Tabellen.
CREATE TABLE IF NOT EXISTS innovation_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 text text NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 embedding vector(1536)
);
CREATE INDEX IF NOT EXISTS innovation_entries_status_idx ON innovation_entries((metadata->>'status'));
CREATE INDEX IF NOT EXISTS innovation_entries_idea_idx ON innovation_entries((metadata->>'idea_id'));
-- Für das kleine MVP noch kein HNSW-Index: vermeidet zusätzlichen Betriebsaufwand.

CREATE OR REPLACE FUNCTION innovation_brain_capture(p_text text,p_source text,p_client_key text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE cid uuid; iid uuid; txt text; src text; k text; t timestamptz;
BEGIN
 txt := coalesce(p_text,''); src := left(btrim(coalesce(nullif(p_source,''),'chat')),80);
 k := nullif(btrim(coalesce(p_client_key,'')),'');
 IF btrim(txt) = '' OR length(txt) > 12000 THEN RAISE EXCEPTION 'Text fehlt oder ist länger als 12000 Zeichen'; END IF;
 IF k IS NOT NULL AND length(k)>200 THEN RAISE EXCEPTION 'client_key zu lang'; END IF;
 INSERT INTO innovation_captures(raw_text,source,client_key)
 VALUES(txt,src,k) ON CONFLICT (client_key) DO NOTHING RETURNING id,captured_at INTO cid,t;
 IF cid IS NULL THEN
   SELECT c.id,c.captured_at,i.id INTO cid,t,iid
   FROM innovation_captures c JOIN innovation_ideas i ON i.origin_capture_id=c.id
   WHERE c.client_key=k ORDER BY i.created_at ASC LIMIT 1;
   IF iid IS NULL THEN RAISE EXCEPTION 'Idempotenter Capture noch nicht abgeschlossen; erneut versuchen'; END IF;
   RETURN jsonb_build_object('stored',true,'created',false,'capture_id',cid,'idea_id',iid,'captured_at',t);
 END IF;
 INSERT INTO innovation_ideas(origin_capture_id,title,current_text)
 VALUES(cid,left(regexp_replace(split_part(txt,E'\n',1),'[[:space:]]+',' ','g'),110),txt)
 RETURNING id INTO iid;
 INSERT INTO innovation_versions(idea_id,version,capture_id,content,change_type)
 VALUES(iid,1,cid,txt,'capture');
 RETURN jsonb_build_object('stored',true,'created',true,'capture_id',cid,'idea_id',iid,'captured_at',t,'current_version',1);
END; $$;

CREATE OR REPLACE FUNCTION innovation_brain_enrich(p_idea_id uuid,p_title text,p_summary text,p_topics jsonb,p_questions jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE outrow innovation_ideas%ROWTYPE;
BEGIN
 UPDATE innovation_ideas SET
   title=left(coalesce(nullif(btrim(p_title),''),title),160),
   summary=left(coalesce(p_summary,''),2500),
   topics=coalesce((SELECT array_agg(left(value,60)) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_topics)='array' THEN p_topics ELSE '[]'::jsonb END) AS value),'{}'::text[]),
   open_questions=coalesce((SELECT array_agg(left(value,250)) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_questions)='array' THEN p_questions ELSE '[]'::jsonb END) AS value),'{}'::text[]),
   updated_at=now()
 WHERE id=p_idea_id AND current_version=1 AND status='active'
 RETURNING * INTO outrow;
 IF NOT FOUND THEN
    SELECT * INTO outrow FROM innovation_ideas WHERE id=p_idea_id;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unbekannte idea_id'; END IF;
 RETURN jsonb_build_object('idea_id',outrow.id,'title',outrow.title,'summary',outrow.summary,'topics',outrow.topics,'open_questions',outrow.open_questions,'content',outrow.current_text,'status',outrow.status,'implementation_status',outrow.implementation_status,'current_version',outrow.current_version,'created_at',outrow.created_at);
END; $$;

CREATE OR REPLACE FUNCTION innovation_brain_curate(p_idea_id uuid,p_action text,p_new_text text,p_reason text,p_expected_version integer)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE rec innovation_ideas%ROWTYPE; v integer; newtext text; newstatus text; newimplementation text; lognote text;
BEGIN
 SELECT * INTO rec FROM innovation_ideas WHERE id=p_idea_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unbekannte idea_id'; END IF;
 IF p_expected_version IS NULL OR rec.current_version<>p_expected_version THEN
  RAISE EXCEPTION 'Versionskonflikt: aktuell %, erwartet %',rec.current_version,p_expected_version;
 END IF;
 IF p_action NOT IN ('revise','archive','restore','set_implementation_status') THEN RAISE EXCEPTION 'Unzulässige Aktion'; END IF;
 IF p_action='archive' AND rec.status='archived' THEN RAISE EXCEPTION 'Bereits archiviert'; END IF;
 IF p_action='restore' AND rec.status='active' THEN RAISE EXCEPTION 'Bereits aktiv'; END IF;
 IF p_action='revise' AND rec.status='archived' THEN RAISE EXCEPTION 'Archivierte Idee erst wiederherstellen'; END IF;
 newtext := CASE WHEN p_action='revise' THEN btrim(coalesce(p_new_text,'')) ELSE rec.current_text END;
 IF length(newtext)=0 OR length(newtext)>12000 THEN RAISE EXCEPTION 'Ungültige Textlänge'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<5 THEN RAISE EXCEPTION 'Begründung mit mindestens 5 Zeichen erforderlich'; END IF;
 newimplementation := CASE WHEN p_action='set_implementation_status' THEN btrim(coalesce(p_new_text,'')) ELSE rec.implementation_status END;
 IF newimplementation NOT IN ('open','in_progress','on_hold','partially_implemented','done','rejected') THEN RAISE EXCEPTION 'Ungültiger implementation_status'; END IF;
 IF p_action='set_implementation_status' AND newimplementation=rec.implementation_status THEN
  RAISE EXCEPTION 'implementation_status ist bereits %',newimplementation;
 END IF;
 newstatus := CASE WHEN p_action='archive' THEN 'archived' WHEN p_action='restore' THEN 'active' ELSE rec.status END;
 v:=rec.current_version+1;
 UPDATE innovation_ideas SET current_text=newtext,status=newstatus,implementation_status=newimplementation,current_version=v,updated_at=now(),
  title=CASE WHEN p_action='revise' THEN left(regexp_replace(split_part(newtext,E'\n',1),'[[:space:]]+',' ','g'),110) ELSE title END,
  summary=CASE WHEN p_action='revise' THEN '' ELSE summary END,
  topics=CASE WHEN p_action='revise' THEN '{}'::text[] ELSE topics END,
  open_questions=CASE WHEN p_action='revise' THEN '{}'::text[] ELSE open_questions END
 WHERE id=p_idea_id;
 lognote:=CASE WHEN p_action='set_implementation_status' THEN
  'implementation_status: '||rec.implementation_status||' -> '||newimplementation||'; '||p_reason ELSE p_reason END;
 INSERT INTO innovation_versions(idea_id,version,content,change_type,change_note)
 VALUES(p_idea_id,v,newtext,CASE WHEN p_action='set_implementation_status' THEN 'implementation_status' ELSE p_action END,left(lognote,2000));
 -- Nur den alten Vektorindex invalidieren, niemals Capture oder Historie löschen.
 DELETE FROM innovation_entries WHERE metadata->>'idea_id'=p_idea_id::text;
 RETURN jsonb_build_object('idea_id',p_idea_id,'current_version',v,'status',newstatus,
  'implementation_status',newimplementation,'content',newtext,
  'title',(SELECT title FROM innovation_ideas WHERE id=p_idea_id),
  'created_at',rec.created_at,'action',p_action,'reindex_required',newstatus='active');
END; $$;
COMMIT;
-- Learning Brain Scout: Lesestand und Übernahme menschlicher Beobachtungen (learning-brain-scout).
BEGIN;
CREATE TABLE IF NOT EXISTS learning_brain_scout_state (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 start_at timestamptz NOT NULL
);
INSERT INTO learning_brain_scout_state(singleton,start_at) VALUES(true,now()-interval '48 hours') ON CONFLICT(singleton) DO NOTHING;
CREATE TABLE IF NOT EXISTS learning_brain_scout_processed (
 log_id bigint PRIMARY KEY,
 processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION learning_brain_scout_commit(p_ids jsonb,p_entries jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE n integer; cnt integer; e jsonb; c jsonb; new_count integer:=0; ids bigint[];
BEGIN
 IF jsonb_typeof(p_ids) IS DISTINCT FROM 'array' OR jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Ungültiger Batch'; END IF;
 SELECT array_agg(DISTINCT value::bigint) INTO ids FROM jsonb_array_elements_text(p_ids);
 n:=coalesce(cardinality(ids),0);
 IF n<1 OR n>24 OR n<>jsonb_array_length(p_ids) OR jsonb_array_length(p_entries)>5 THEN RAISE EXCEPTION 'Ungültige Batchgröße'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('learning_brain_scout_commit'));
 IF EXISTS(SELECT 1 FROM learning_brain_scout_processed WHERE log_id=ANY(ids)) THEN
  RETURN jsonb_build_object('status','overlap_retry','processed',0,'created',0);
 END IF;
 SELECT count(*) INTO cnt FROM agent_logs a WHERE a.id=ANY(ids) AND a.origin='human' AND a.source_channel<>'PortalChatRestricted' AND a.timestamp >= (SELECT start_at FROM learning_brain_scout_state WHERE singleton);
 IF cnt<>n THEN RAISE EXCEPTION 'Ungültiger oder nicht mehr verfügbarer Quellenkontext'; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
  IF e->>'evidence_status' IS NULL OR e->>'evidence_status' NOT IN ('observation','hypothesis') OR jsonb_typeof(e->'source_ids') IS DISTINCT FROM 'array' OR jsonb_array_length(e->'source_ids')<1 THEN RAISE EXCEPTION 'Ungültiger Lernkandidat'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(e->'source_ids') s(value) WHERE NOT (value::bigint=ANY(ids))) THEN RAISE EXCEPTION 'Unbekannte Quellen-ID'; END IF;
  SELECT jsonb_build_object('action','capture','client_key','scout:'||md5(string_agg(DISTINCT value,',' ORDER BY value)),'source','agent_logs.id: '||string_agg(DISTINCT value,',' ORDER BY value),'title',e->>'title','observation',e->>'observation','insight',e->>'insight','recommendation',coalesce(e->>'recommendation',''),'category',e->>'category','evidence_status',e->>'evidence_status') INTO c FROM jsonb_array_elements_text(e->'source_ids');
  c:=learning_brain_access(c);
  IF c->>'created'='true' THEN new_count:=new_count+1; END IF;
 END LOOP;
 INSERT INTO learning_brain_scout_processed(log_id) SELECT unnest(ids);
 RETURN jsonb_build_object('status','processed','processed',n,'created',new_count,'candidates',jsonb_array_length(p_entries));
END; $fn$;
COMMIT;
-- Liefert eine Ergebniszeile, damit n8n den anschließenden Prüfpfad weiter ausführt.
SELECT true AS initialization_complete;
