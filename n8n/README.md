# Neutral n8n core

This directory is the permanent distribution boundary for the n8n portion of AI-XForce. The initial schema manifest contains only table and column names and types. It has no rows, instance identifiers, credentials or project references. It is not yet a complete installable bundle.

## Release scope

- Portal REST facade, personnel and teams, shared agent runtime and verified context, knowledge and memory, tasks, activity, smart files and required dependencies.
- Internal agent tool, skill, expert and stakeholder adapters may use internal MCP. The separate external GPT/Workforce MCP API is explicitly excluded; no such external endpoint is installed or exposed.
- Initial mail scope: SMTP only. IMAP and automatic credential provisioning are excluded.
- Customer-specific integrations, agents, prompts containing customer information, knowledge, logs, archive records and secrets are explicitly excluded.
- Empty tables are not sufficient: neutral bootstrap settings, prompt templates, database schema and dependency bindings must be reviewed and tested separately.

## Packaging gate

Export only an explicit allowlist of individually reviewed published workflow graphs. Never export an entire instance, credential store, execution history, pinned samples or table rows. Inspect every node parameter, code expression, URL, note, reference and credential binding for customer-specific material. Replace installation-specific workflow, table and credential identifiers with symbolic references resolved by the installer. Resolve internal endpoints to the target instance; do not expose internal MCP externally. Optional integrations must not be mandatory for startup. Import inactive, verify all bindings and required services before activation. Fail closed if a required dependency cannot be resolved. Test against a clean isolated instance before promoting an installation bundle. Never execute the customer installer against existing production data.

## Offline preflight

`node ops/render-n8n.mjs --dry-run bindings.json` validates target workflow IDs, table IDs, credential IDs/names and internal n8n URL without contacting a server. `--render bindings.json NEW_DIRECTORY` writes only inactive templates to a new protected directory. The bindings file stays local, never commit it. Optional task and webpage tools are removed until their dependencies have been packaged and tested. SMTP and Gemini are omitted unless locally configured. Seed prompts and model settings are in schema/bootstrap.json; personnel and knowledge remain empty. Provisioning of actual target IDs, database bootstrap, import and activation are separate steps and still require integration validation.

## Community task scheduling (development branch)

The existing portal facade now contains a single native minute trigger for due
individual Universal Agent tasks; no additional workflow or data table is
needed. It uses the existing protected task endpoint and an explicit stored
owner delegation, rechecks the current agent directory and claims the row by
revision before running. No provisioning API key is used by the scheduler.
Manual-repeat and recurring tasks reopen only after confirmed completion;
uncertain results are not retried. The next slot preserves local wall-clock
time and skips nonexistent dates/times. History is bounded to 20 receipts.

The limited-agent capability deliberately does **not** advertise workflow
assignment, team execution, independent AI review or permanent deletion.
These remain release blockers under the full task workspace acceptance
requirement. Unit tests are not evidence of successful native n8n execution.
Validate first on the isolated demo, including scheduled claim, revision
conflict, rejected assignment, review, completion and failed execution.
