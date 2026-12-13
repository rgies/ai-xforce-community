# Neutral n8n core

This directory is the permanent distribution boundary for the n8n portion of AI-XForce. The initial schema manifest contains only table and column names and types. It has no rows, instance identifiers, credentials or project references. It is not yet a complete installable bundle.

## Release scope

- Portal REST facade, personnel and teams, shared agent runtime and verified context, knowledge and memory, tasks, activity, smart files and required dependencies.
- Internal agent tool, skill, expert and stakeholder adapters may use internal MCP. The separate external GPT/Workforce MCP API is explicitly excluded; no such external endpoint is installed or exposed.
- Initial mail scope: SMTP only. IMAP and automatic credential provisioning are excluded.
- Customer-specific integrations, agents, prompts containing customer information, knowledge, logs, archive records and secrets are explicitly excluded.
- Empty tables are not sufficient: neutral bootstrap settings, prompt templates, database schema and dependency bindings must be reviewed and tested separately.

## Packaging gate

Export only an explicit allowlist of individually reviewed published workflow graphs. Never export an entire instance, credential store, execution history, pinned samples or table rows. Inspect every node parameter, code expression, URL, note, reference and credential binding for customer-specific material. Replace installation-specific workflow, table and credential identifiers with symbolic references resolved by the installer. Resolve internal endpoints to the target instance; do not expose internal MCP externally. Every workflow carries a one-sentence summary (max 200 characters) in its n8n workflow description, in addition to its documentation sticky note. Optional integrations must not be mandatory for startup. Import inactive, verify all bindings and required services before activation. Fail closed if a required dependency cannot be resolved. Test against a clean isolated instance before promoting an installation bundle. Never execute the customer installer against existing production data.

## Core workflow templates (generated)

`n8n/workflows/*.json` are generated exports of the published workflows tagged `xforce-core` in the reference installation. Do not edit them here; change the workflow in n8n, publish it and re-export. Installation-specific workflow, table and credential identifiers, URLs and configuration values are replaced by `{{TABLE:…}}`, `{{WORKFLOW:…}}`, `{{CREDENTIAL:…}}` and `{{CONFIG:…}}` placeholders, resolved by the installer for each installation. `core-manifest.json` lists the templates and every placeholder they use.

Each export passes a round-trip check (template plus the source installation's bindings reproduces the source workflow) and a private content check before it is proposed here.

Some templates are derived instead of exported: `agent-tools`, `agent-tools-context-access`, `agent-skills`, `agent-experts`, `company-brain-knowledge-push`, `webpage-read`, `innovation-brain-capture` and `innovation-brain-curate` are pruned or adjusted from reference workflows to their neutral core (same placeholders, same checks). `agent-tools-context-access` keeps only the tool `Office_File_Create`: it resolves the verified Smart Files context of the run and passes it to `office-file-create`, which builds DOCX/XLSX in one Code node and PDF (A4, standard fonts, WinAnsi) in a second one (no external service, no npm module) and stores the file through `smart-files`. `email-send` is written for the core package (one SMTP credential per installation, fixed approval recipient, no attachments), and `example-weather-report` shows how a task can run an n8n workflow (tag `XForce Task`).

## Template origin

Templates are exported from the reference installation and are not edited by hand here; changes to core workflows start in the reference installation. Exceptions written for the core: `email-send`, `example-weather-report`, `autonomy-gate`, `approvals-api`. A daily drift check in the reference installation reports differences. Templates carry no node ids: canvas groups (`nodeGroups`) list node names, which the installer maps to the generated ids. Calls to the n8n API use `{{CONFIG:n8n API Base URL}}` (internal address).

## Tools and the Autonomy Gate

Every tool node of the MCP server `agent-tools` calls `autonomy-gate` instead of the tool workflow and declares there: `tool` (MCP name), `target` (workflow id of the tool), `effect` (`read`, `internal`, `external`, or `{"field":"action","map":{"list":"read","publish":"external"},"default":"external"}` for an effect per parameter value) and `args` (one expression object with the `$fromAI(...)` parameters, so the agent still sees each parameter). The gate checks run context, the tool grant in the personnel file and the autonomy level, then runs the tool, blocks the call or creates an approval. Set the tool workflow's caller policy to the gate only, so no other workflow can bypass it. Unknown effects count as `external`. `capability-catalog-get` reads the active `agent-tools` once via the n8n API and derives the same effects per tool (`null` for tools without the gate, tools with an expression as effect are left out); `personnel-api` passes them as `effects` in the capabilities view, and the personnel file shows them with the status on the current level. If reading fails, only `effects` is missing. Contract: [docs/workforce-integration.md](../docs/workforce-integration.md). `Task_Create` uses this: a call whose `payload` is exactly `{"assignments":true}` only looks up the directory of agents and teams and counts as `read`; the node derives the field `mode` (`directory` or `write`) from the payload inside its `args` expression, everything else is `internal`. A tool with a read-only mode must declare it this way, otherwise agents below level 4 need an approval just to look something up. A tool node can also pass `display`, a static JSON description for the approval page: `{"version":1,"action":"eine Aufgabe anlegen","fields":[{"label":"Aufgabe","path":"payload.task.title"},…]}`. `action` completes the sentence „<Agent> möchte …“ and may depend on a parameter (`{"path","map","default"}`); each field names a German label and a dotted path into `args` (segments of letters, digits, `_` and `-`; parameters passed as JSON strings are unpacked), optionally `kind` (`member` resolves agent and team IDs to names, `date` formats a time) or `map` (value translations). The gate stores it with the approval (`ai_xforce_approvals.display`) and never executes it; it is not part of the checksum. Without `display` the portal shows the parameters generically. Never build `display` from `$fromAI`: the person approving must see what the tool declares, not what the model writes.

## Installation

`ops/n8n-install.mjs` installs or updates all templates in an n8n instance through the n8n public API (Node 18+, no dependencies). It is idempotent: identifiers and generated secrets are kept in a state file next to the instance file.

1. Creates the credentials (PostgreSQL, OpenAI, optional OpenAI Admin for billing costs, optional Google Gemini and Anthropic (Claude) with the placeholder key `not-configured` until a key is set in the portal (*n8n Setup → KI-Anbieter*) or in n8n, header tokens for portal, agent webhooks and MCP, n8n API). The OpenAI Admin credential is named „AI-XForce OpenAI Admin (Kosten, Read only)“; on update an existing one still named „AI-XForce OpenAI Admin“ is renamed (name only, the key stays). Placeholder and state key remain `OpenAI Admin`.
2. Creates the data tables from `seed/data-tables.json`, adds columns that are new in the seed to existing tables, migrates personnel profiles (`whatsapp` → `phone`, new `mission`), sets autonomy level 4 for agents that exist when the `autonomy` column is first added (new agents start at the gate default, 2) and fills empty tables with start rows (team, master prompt, model settings, e-mail settings). `Email Settings` (mode, sender, recipient; `smtpHost`/`smtpPort`/`smtpUser`/`smtpCheckedAt` as non-secret status written by `email-settings-api`) is seeded once from `emailSender` / `emailApprovalRecipient` in `instance.json` and never overwritten by an update.
3. Applies `seed/postgres.sql` (pgvector tables, MCP context, approvals, team runs, agent log, Smart Files), `seed/company-brain.sql` and `seed/brains.sql` (Innovation and Learning Brain) through a temporary webhook workflow that is deleted afterwards; the installer needs no direct database access.
4. Creates one workflow per template (with its description), renders all placeholders (for `keepTools` workflows — skills, experts, stakeholders — the tools maintained through the portal are kept on update) (`install/install.json` holds the neutral configuration), writes, tags and publishes them, tags every core workflow `xforce-core` in addition to the manifest tags (existing tags are kept; the system manual indexes this tag), and creates a starter agent with the tools in `starterAgentTools`.
5. Drops columns listed under `retiredColumns` in `seed/data-tables.json` (currently `Personnel.belbin`) from existing tables, only after all workflows are published so no old workflow runs against a missing column (`DELETE /data-tables/{id}/columns/{columnId}`; `--dry-run` lists them). Data in those columns is lost; back it up first if needed.

```bash
node ops/n8n-install.mjs instance.json   # see install/instance.example.json
```

`ops/workforce-instance.sh` builds a complete installation (PostgreSQL, n8n, portal) with `compose.workforce.yaml`, runs the installer and connects the portal; see [docs/workforce-installation.md](../docs/workforce-installation.md).

The MCP servers for tools, skills, experts and stakeholders require the header from the `MCP Server Auth` credential; their paths are random per installation.

