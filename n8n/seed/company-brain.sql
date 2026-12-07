-- Company Brain management schema (from "Company Brain - Capture" / Initialize Company Brain Schema). Safe to run repeatedly.
BEGIN;
CREATE TABLE IF NOT EXISTS company_brain_managed (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 raw_text text NOT NULL,
 current_text text NOT NULL,
 source text NOT NULL DEFAULT 'ChatGPT Company Brain',
 client_key text UNIQUE,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
 current_version int NOT NULL DEFAULT 1 CHECK (current_version>=1),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE company_brain_managed ADD COLUMN IF NOT EXISTS legacy_wiki_id bigint UNIQUE;
CREATE UNIQUE INDEX IF NOT EXISTS cb_managed_legacy_id_idx ON company_brain_managed(legacy_wiki_id);
CREATE TABLE IF NOT EXISTS company_brain_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 record_id uuid NOT NULL REFERENCES company_brain_managed(id),
 version int NOT NULL,
 content text NOT NULL,
 change_type text NOT NULL,
 reason text NOT NULL DEFAULT '',
 changed_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(record_id,version)
);
CREATE INDEX IF NOT EXISTS cb_managed_status_idx ON company_brain_managed(status,updated_at DESC);
CREATE INDEX IF NOT EXISTS cb_versions_rec_idx ON company_brain_versions(record_id,version DESC);
CREATE OR REPLACE FUNCTION company_brain_capture(p_text text,p_source text,p_client_key text)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE r company_brain_managed%ROWTYPE; k text := nullif(btrim(coalesce(p_client_key,'')),''); t text:=coalesce(p_text,'');
BEGIN
 IF length(btrim(t))=0 OR length(t)>12000 THEN RAISE EXCEPTION 'Ungültiger Text'; END IF;
 IF length(coalesce(p_source,''))>160 OR length(coalesce(k,''))>200 THEN RAISE EXCEPTION 'Quellangabe zu lang'; END IF;
 INSERT INTO company_brain_managed(raw_text,current_text,source,client_key)
 VALUES(t,t,coalesce(nullif(btrim(p_source),''),'ChatGPT Company Brain'),k)
 ON CONFLICT(client_key) DO NOTHING RETURNING * INTO r;
 IF NOT FOUND THEN
  SELECT * INTO r FROM company_brain_managed WHERE client_key=k;
  IF NOT FOUND THEN RAISE EXCEPTION 'Idempotenter Eintrag nicht auffindbar'; END IF;
  RETURN jsonb_build_object('stored',true,'created',false,'record_id',r.id,'content',r.current_text,'status',r.status,'current_version',r.current_version,'source',r.source,'created_at',r.created_at);
 END IF;
 INSERT INTO company_brain_versions(record_id,version,content,change_type) VALUES(r.id,1,t,'capture');
 RETURN jsonb_build_object('stored',true,'created',true,'record_id',r.id,'content',t,'status','active','current_version',1,'source',r.source,'created_at',r.created_at);
END; $fn$;
CREATE OR REPLACE FUNCTION company_brain_curate(p_reference text,p_action text,p_text text,p_reason text,p_version integer)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE r company_brain_managed%ROWTYPE; oldrow record; internal_id uuid; v int; next_text text; newstatus text;
BEGIN
 IF p_action NOT IN ('revise','archive','restore') THEN RAISE EXCEPTION 'Unzulässige Aktion'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<5 THEN RAISE EXCEPTION 'reason erforderlich'; END IF;
 IF p_reference ~* '^[0-9a-f]{8}-[0-9a-f-]{27,}$' THEN
  internal_id:=p_reference::uuid;
 ELSIF p_reference ~ '^[0-9]+$' THEN
  SELECT id INTO internal_id FROM company_brain_managed WHERE legacy_wiki_id=p_reference::bigint;
  IF internal_id IS NULL THEN
   SELECT id,text,metadata INTO oldrow FROM wiki_entries WHERE id::text=p_reference FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Unbekannter Legacy-Wissenseintrag'; END IF;
   IF coalesce(oldrow.metadata->>'status','active')<>'active' THEN RAISE EXCEPTION 'Legacy-Wissen ist nicht aktiv'; END IF;
   IF p_version IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Legacy-Übernahme erfordert expected_version=1'; END IF;
   INSERT INTO company_brain_managed(legacy_wiki_id,raw_text,current_text,source)
   VALUES(p_reference::bigint,oldrow.text,oldrow.text,coalesce(nullif(oldrow.metadata->>'source',''),'Company Brain Legacy'))
   RETURNING id INTO internal_id;
   INSERT INTO company_brain_versions(record_id,version,content,change_type,reason)
   VALUES(internal_id,1,oldrow.text,'adopt','Legacy-Eintrag übernommen, Original bleibt erhalten');
  END IF;
 ELSE
  RAISE EXCEPTION 'record_id muss UUID oder numerische Legacy-ID sein';
 END IF;
 SELECT * INTO r FROM company_brain_managed WHERE id=internal_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unbekannte record_id'; END IF;
 IF p_version IS NULL OR p_version<>r.current_version THEN RAISE EXCEPTION 'Versionskonflikt: aktuell %, erwartet %',r.current_version,p_version; END IF;
 IF p_action='archive' AND r.status='archived' THEN RAISE EXCEPTION 'Bereits archiviert'; END IF;
 IF p_action='restore' AND r.status='active' THEN RAISE EXCEPTION 'Bereits aktiv'; END IF;
 IF p_action='revise' AND r.status='archived' THEN RAISE EXCEPTION 'Zuerst wiederherstellen'; END IF;
 next_text:=CASE WHEN p_action='revise' THEN btrim(coalesce(p_text,'')) ELSE r.current_text END;
 IF length(next_text)=0 OR length(next_text)>12000 THEN RAISE EXCEPTION 'Ungültige Textlänge'; END IF;
 newstatus:=CASE WHEN p_action='archive' THEN 'archived' ELSE 'active' END;
 v:=r.current_version+1;
 UPDATE company_brain_managed SET current_text=next_text,status=newstatus,current_version=v,updated_at=now() WHERE id=internal_id;
 INSERT INTO company_brain_versions(record_id,version,content,change_type,reason)
 VALUES(internal_id,v,next_text,p_action,left(p_reason,2000));
 UPDATE wiki_entries SET metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{status}','"archived"'::jsonb)
 WHERE (r.legacy_wiki_id IS NOT NULL AND id::text=r.legacy_wiki_id::text)
    OR metadata->>'managed_id'=internal_id::text;
 RETURN jsonb_build_object('stored',true,'record_id',internal_id,'legacy_wiki_id',r.legacy_wiki_id,'content',next_text,'current_version',v,'status',newstatus,'source',r.source,'created_at',r.created_at,'action',p_action,'reindex_required',newstatus='active');
END; $fn$;
COMMIT;
SELECT true AS initialized;
