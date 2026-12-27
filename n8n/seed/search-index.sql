-- Suchindex für Plugins (Plugin-Vertrag 9, Kern-Workflow Search Index). Mehrfach ausführbar.
-- Plugins greifen nie direkt zu: Der Kern-Workflow ermittelt das Plugin und ruft nur die Funktionen unten auf.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.ai_xforce_index_documents (
  id bigserial PRIMARY KEY,
  plugin_id text NOT NULL,
  doc_id text NOT NULL,
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0),
  group_id text NOT NULL,
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  doc_date timestamptz NOT NULL,
  labels text[] NOT NULL DEFAULT '{}',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plugin_id, doc_id)
);
CREATE INDEX IF NOT EXISTS ai_xforce_index_documents_date_idx ON public.ai_xforce_index_documents (plugin_id, doc_date DESC);
CREATE INDEX IF NOT EXISTS ai_xforce_index_documents_group_idx ON public.ai_xforce_index_documents (plugin_id, group_id);

-- Titel und Labels stehen je Abschnitt mit im Volltext, damit auch Namen und Betreff gefunden werden.
-- Bewusst kein HNSW/IVFFlat: exakte Vektorsuche, bis eine Messung etwas anderes verlangt.
CREATE TABLE IF NOT EXISTS public.ai_xforce_index_chunks (
  id bigserial PRIMARY KEY,
  document_id bigint NOT NULL REFERENCES public.ai_xforce_index_documents(id) ON DELETE CASCADE,
  chunk_no int NOT NULL,
  head text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  fts_de tsvector GENERATED ALWAYS AS (setweight(to_tsvector('german'::regconfig, head), 'A') || setweight(to_tsvector('german'::regconfig, body), 'B')) STORED,
  fts_en tsvector GENERATED ALWAYS AS (setweight(to_tsvector('english'::regconfig, head), 'A') || setweight(to_tsvector('english'::regconfig, body), 'B')) STORED,
  embedding vector(1536) NOT NULL,
  UNIQUE (document_id, chunk_no)
);

-- Prüfsumme über alles, was in die Embeddings eingeht. Ein anderes Modell ergibt eine andere Prüfsumme.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_hash(p_model text, p_doc jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT md5(jsonb_build_array(p_model, p_doc->>'title', p_doc->'labels', p_doc->>'text')::text);
$fn$;

-- Erlaubte Bereiche eines Lese- oder Suchauftrags; ohne Bereich ist es ein Fehler, nie „alles“.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_scopes(p jsonb) RETURNS text[] LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE v text[];
BEGIN
  IF jsonb_typeof(p->'scopes') = 'array' THEN
    SELECT array_agg(DISTINCT x) INTO v FROM jsonb_array_elements_text(p->'scopes') x WHERE btrim(coalesce(x, '')) <> '';
  END IF;
  IF coalesce(cardinality(v), 0) = 0 THEN RAISE EXCEPTION 'Search Index: scopes fehlt.'; END IF;
  RETURN v;
END; $fn$;

-- Filterwert „schlüssel:teil“ passt auf ein Label mit diesem Schlüssel, das den Teil enthält; ohne Doppelpunkt genügt der Teil.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_label(p_labels text[], p_filter text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $fn$
  SELECT EXISTS (SELECT 1 FROM unnest(p_labels) l WHERE CASE WHEN position(':' in p_filter) > 0
    THEN lower(split_part(l, ':', 1)) = lower(split_part(p_filter, ':', 1))
      AND position(lower(btrim(substr(p_filter, position(':' in p_filter) + 1))) in lower(substr(l, position(':' in l) + 1))) > 0
    ELSE position(lower(p_filter) in lower(l)) > 0 END);
$fn$;

-- Welche Dokumente brauchen keine neuen Embeddings?
CREATE OR REPLACE FUNCTION public.ai_xforce_index_known(p_plugin text, p_model text, p_docs jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT coalesce(jsonb_agg(d.doc_id), '[]'::jsonb) FROM jsonb_array_elements(p_docs) x
  JOIN public.ai_xforce_index_documents d ON d.plugin_id = p_plugin AND d.doc_id = x->>'id' AND d.content_hash = public.ai_xforce_index_hash(p_model, x);
$fn$;

-- Speichern, alles oder nichts. Mit chunks wird der Inhalt ersetzt, ohne chunks muss er unverändert sein. Bereiche kommen immer hinzu.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_put(p_plugin text, p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE x jsonb; v_id bigint; v_hash text; v_old text; n_new int := 0; n_changed int := 0; n_same int := 0; n_total bigint;
BEGIN
  -- Ein Schreibvorgang je Plugin zugleich, sonst könnten sich parallele Importe überholen.
  PERFORM pg_advisory_xact_lock(hashtext('ai_xforce_index'), hashtext(p_plugin));
  FOR x IN SELECT value FROM jsonb_array_elements(p->'documents') LOOP
    v_hash := public.ai_xforce_index_hash(p->>'model', x);
    SELECT id, content_hash INTO v_id, v_old FROM public.ai_xforce_index_documents WHERE plugin_id = p_plugin AND doc_id = x->>'id';
    IF v_old IS DISTINCT FROM v_hash AND jsonb_typeof(x->'chunks') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Search Index: Dokument wurde gleichzeitig geändert, bitte erneut speichern.'; END IF;
    INSERT INTO public.ai_xforce_index_documents AS d (plugin_id, doc_id, scopes, group_id, title, body, doc_date, labels, meta, content_hash)
    VALUES (p_plugin, x->>'id', public.ai_xforce_index_scopes(x), x->>'group', x->>'title', x->>'text', (x->>'date')::timestamptz,
      ARRAY(SELECT jsonb_array_elements_text(x->'labels')), x->'meta', v_hash)
    ON CONFLICT (plugin_id, doc_id) DO UPDATE SET scopes = ARRAY(SELECT DISTINCT s FROM unnest(d.scopes || excluded.scopes) s ORDER BY s), group_id = excluded.group_id,
      title = excluded.title, body = excluded.body, doc_date = excluded.doc_date, labels = excluded.labels, meta = excluded.meta, content_hash = excluded.content_hash, updated_at = now()
    RETURNING d.id INTO v_id;
    IF v_old IS NOT DISTINCT FROM v_hash THEN n_same := n_same + 1; CONTINUE; END IF;
    IF v_old IS NULL THEN n_new := n_new + 1; ELSE n_changed := n_changed + 1; END IF;
    DELETE FROM public.ai_xforce_index_chunks WHERE document_id = v_id;
    INSERT INTO public.ai_xforce_index_chunks (document_id, chunk_no, head, body, embedding)
    SELECT v_id, c.ord::int, c.value->>'head', c.value->>'body', (c.value->'embedding')::text::vector FROM jsonb_array_elements(x->'chunks') WITH ORDINALITY c(value, ord);
  END LOOP;
  SELECT count(*) INTO n_total FROM public.ai_xforce_index_documents WHERE plugin_id = p_plugin;
  IF n_new > 0 AND n_total > (p->>'maxDocuments')::bigint THEN RAISE EXCEPTION 'Search Index: Obergrenze von % Dokumenten erreicht.', p->>'maxDocuments'; END IF;
  RETURN jsonb_build_object('created', n_new, 'updated', n_changed, 'unchanged', n_same, 'documents', n_total);
END; $fn$;

-- Suchen (Bedeutung + Wortlaut, je Gruppe der beste Treffer) oder ohne Suchfrage auflisten (neueste zuerst). total zählt alle Dokumente im Filter.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_search(p_plugin text, p jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $fn$
DECLARE v_scopes text[] := public.ai_xforce_index_scopes(p); v_limit int := (p->>'limit')::int; v_boost float8 := coalesce((p->>'recency')::float8, 0);
  v_from timestamptz := (p->>'from')::timestamptz; v_to timestamptz := (p->>'to')::timestamptz; v_ids bigint[]; v_total int; v_hits jsonb; q_de tsquery; q_en tsquery;
BEGIN
  SELECT coalesce(array_agg(d.id), '{}'), count(*) INTO v_ids, v_total FROM public.ai_xforce_index_documents d
  WHERE d.plugin_id = p_plugin AND d.scopes && v_scopes AND (v_from IS NULL OR d.doc_date >= v_from) AND (v_to IS NULL OR d.doc_date < v_to)
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(p->'labels') f WHERE NOT public.ai_xforce_index_label(d.labels, f));
  IF v_limit = 0 OR v_total = 0 THEN RETURN jsonb_build_object('total', v_total, 'hits', '[]'::jsonb); END IF;

  IF jsonb_array_length(p->'queries') = 0 THEN
    SELECT jsonb_agg(jsonb_build_object('id', h.doc_id, 'group', h.group_id, 'title', h.title, 'excerpt', left(h.body, 600), 'date', h.doc_date, 'labels', h.labels, 'meta', h.meta) ORDER BY h.doc_date DESC, h.id DESC) INTO v_hits
    FROM (SELECT * FROM public.ai_xforce_index_documents WHERE id = ANY(v_ids) ORDER BY doc_date DESC, id DESC LIMIT v_limit) h;
    RETURN jsonb_build_object('total', v_total, 'hits', v_hits);
  END IF;

  -- Wörter der Fragen ohne Füllwörter, mit ODER verknüpft: Eine Frage muss nicht wörtlich im Text stehen.
  SELECT to_tsquery('german', string_agg(quote_literal(t), ' | ')), to_tsquery('english', string_agg(quote_literal(t), ' | ')) INTO q_de, q_en
  FROM (SELECT DISTINCT t FROM jsonb_array_elements_text(p->'queries') q, unnest(tsvector_to_array(to_tsvector('simple', q))) t
    WHERE length(to_tsvector('german', t)) > 0 AND length(to_tsvector('english', t)) > 0) w;

  -- MATERIALIZED: Die Fragevektoren nur einmal umwandeln, nicht je Abschnitt.
  WITH question AS MATERIALIZED (
    SELECT ord AS q_no, value::text::vector AS embedding FROM jsonb_array_elements(p->'vectors') WITH ORDINALITY v(value, ord)
  ), vec_score AS MATERIALIZED (
    SELECT q.q_no, c.document_id, c.id AS chunk_id, c.embedding <=> q.embedding AS dist
    FROM unnest(v_ids) f(id) JOIN public.ai_xforce_index_chunks c ON c.document_id = f.id CROSS JOIN question q
  ), vec_doc AS (
    SELECT DISTINCT ON (q_no, document_id) * FROM vec_score ORDER BY q_no, document_id, dist, chunk_id
  ), vec_rank AS (
    SELECT *, row_number() OVER (PARTITION BY q_no ORDER BY dist, document_id) AS rnk FROM vec_doc
  ), vec AS (
    SELECT document_id, (array_agg(chunk_id ORDER BY dist, chunk_id))[1] AS chunk_id, min(dist) AS dist, row_number() OVER (ORDER BY sum(1.0 / (60 + rnk)) DESC, document_id) AS rnk
    FROM vec_rank WHERE rnk <= 100 GROUP BY document_id
  ), lex_doc AS (
    SELECT DISTINCT ON (c.document_id) c.document_id, c.id AS chunk_id, greatest(ts_rank_cd(c.fts_de, q_de, 1), ts_rank_cd(c.fts_en, q_en, 1)) AS score
    FROM unnest(v_ids) f(id) JOIN public.ai_xforce_index_chunks c ON c.document_id = f.id WHERE c.fts_de @@ q_de OR c.fts_en @@ q_en
    ORDER BY c.document_id, score DESC, c.id
  ), lex AS (
    SELECT document_id, chunk_id, row_number() OVER (ORDER BY score DESC, document_id) AS rnk FROM lex_doc ORDER BY score DESC, document_id LIMIT 100
  ), fused AS (
    SELECT d.id, d.group_id, lex.chunk_id AS lex_chunk, vec.chunk_id AS vec_chunk, 1 - vec.dist AS similarity,
      (coalesce(1.0 / (60 + vec.rnk), 0) + coalesce(1.0 / (60 + lex.rnk), 0)) * (1 + v_boost * exp(-ln(2.0) * greatest(extract(epoch FROM now() - d.doc_date) / 86400, 0) / 365)) AS score
    FROM vec FULL JOIN lex USING (document_id) JOIN public.ai_xforce_index_documents d ON d.id = document_id
  ), best AS (
    SELECT DISTINCT ON (group_id) * FROM fused ORDER BY group_id, score DESC, id
  ), top AS (
    SELECT * FROM best ORDER BY score DESC, id LIMIT v_limit
  )
  SELECT jsonb_agg(jsonb_build_object('id', d.doc_id, 'group', d.group_id, 'title', d.title, 'date', d.doc_date, 'labels', d.labels, 'meta', d.meta,
    'score', round(t.score::numeric, 6), 'similarity', round(t.similarity::numeric, 4),
    'excerpt', left(CASE WHEN lc.body <> '' THEN ts_headline('german', lc.body, q_de, 'StartSel="",StopSel="",MaxFragments=2,MinWords=10,MaxWords=45,FragmentDelimiter=" … "') ELSE coalesce(nullif(vc.body, ''), d.title) END, 600)) ORDER BY t.score DESC, t.id) INTO v_hits
  FROM top t JOIN public.ai_xforce_index_documents d ON d.id = t.id
  LEFT JOIN public.ai_xforce_index_chunks lc ON lc.id = t.lex_chunk LEFT JOIN public.ai_xforce_index_chunks vc ON vc.id = t.vec_chunk;
  RETURN jsonb_build_object('total', v_total, 'hits', coalesce(v_hits, '[]'::jsonb));
END; $fn$;

-- Volltexte lesen: einzelne Dokumente oder eine Gruppe (die neuesten), älteste zuerst. Fremde Bereiche fehlen einfach.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_read(p_plugin text, p jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $fn$
DECLARE v_scopes text[] := public.ai_xforce_index_scopes(p); v jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', h.doc_id, 'group', h.group_id, 'title', h.title, 'text', left(h.body, (p->>'maxChars')::int), 'truncated', length(h.body) > (p->>'maxChars')::int,
    'date', h.doc_date, 'labels', h.labels, 'meta', h.meta) ORDER BY h.doc_date, h.id), '[]'::jsonb) INTO v
  FROM (SELECT * FROM public.ai_xforce_index_documents d WHERE d.plugin_id = p_plugin AND d.scopes && v_scopes
    AND (d.group_id = p->>'group' OR d.doc_id IN (SELECT jsonb_array_elements_text(p->'ids'))) ORDER BY d.doc_date DESC, d.id DESC LIMIT (p->>'limit')::int) h;
  RETURN jsonb_build_object('documents', v);
END; $fn$;

-- Löschen nach IDs und/oder Datum. Mit scopes verlieren die Dokumente nur diese Bereiche und verschwinden erst mit dem letzten.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_delete(p_plugin text, p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE v_scopes text[]; v_ids text[]; v_before timestamptz := (p->>'before')::timestamptz; n_released int := 0; n_deleted int;
BEGIN
  IF p->'scopes' IS NOT NULL THEN v_scopes := public.ai_xforce_index_scopes(p); END IF;
  IF p->'ids' IS NOT NULL THEN v_ids := ARRAY(SELECT jsonb_array_elements_text(p->'ids')); END IF;
  IF v_scopes IS NULL AND v_ids IS NULL AND v_before IS NULL THEN RAISE EXCEPTION 'Search Index: delete braucht ids, scopes oder before.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ai_xforce_index'), hashtext(p_plugin));
  DELETE FROM public.ai_xforce_index_documents d WHERE d.plugin_id = p_plugin AND (v_ids IS NULL OR d.doc_id = ANY(v_ids)) AND (v_before IS NULL OR d.doc_date < v_before)
    AND (v_scopes IS NULL OR d.scopes <@ v_scopes);
  GET DIAGNOSTICS n_deleted = ROW_COUNT;
  IF v_scopes IS NOT NULL THEN
    UPDATE public.ai_xforce_index_documents d SET scopes = ARRAY(SELECT s FROM unnest(d.scopes) s WHERE s <> ALL(v_scopes)), updated_at = now()
    WHERE d.plugin_id = p_plugin AND (v_ids IS NULL OR d.doc_id = ANY(v_ids)) AND (v_before IS NULL OR d.doc_date < v_before) AND d.scopes && v_scopes;
    GET DIAGNOSTICS n_released = ROW_COUNT;
  END IF;
  RETURN jsonb_build_object('deleted', n_deleted, 'released', n_released);
END; $fn$;

-- Einziger Einstieg des Kern-Workflows.
CREATE OR REPLACE FUNCTION public.ai_xforce_index_run(p_plugin text, p_operation text, p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
BEGIN
  IF coalesce(p_plugin, '') = '' THEN RAISE EXCEPTION 'Search Index: Plugin fehlt.'; END IF;
  RETURN CASE p_operation WHEN 'put' THEN public.ai_xforce_index_put(p_plugin, p) WHEN 'search' THEN public.ai_xforce_index_search(p_plugin, p)
    WHEN 'read' THEN public.ai_xforce_index_read(p_plugin, p) WHEN 'delete' THEN public.ai_xforce_index_delete(p_plugin, p) END;
END; $fn$;

-- Entfernen eines Plugins mit Daten (Plugins API).
CREATE OR REPLACE FUNCTION public.ai_xforce_index_clear(p_plugin text) RETURNS integer LANGUAGE sql AS $fn$
  WITH d AS (DELETE FROM public.ai_xforce_index_documents WHERE plugin_id = p_plugin RETURNING 1) SELECT count(*)::int FROM d;
$fn$;
