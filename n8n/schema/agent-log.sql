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
SELECT count(*)::int AS log_count, count(*) FILTER (WHERE team_id='global')::int AS global_logs FROM agent_logs;
