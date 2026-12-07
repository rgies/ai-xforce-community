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

## Core workflow templates (generated)

`n8n/workflows/*.json` are generated exports of the published workflows tagged `xforce-core` in the reference installation. Do not edit them here; change the workflow in n8n, publish it and re-export. Installation-specific workflow, table and credential identifiers, URLs and configuration values are replaced by `{{TABLE:…}}`, `{{WORKFLOW:…}}`, `{{CREDENTIAL:…}}` and `{{CONFIG:…}}` placeholders, resolved by the installer for each installation. `core-manifest.json` lists the templates and every placeholder they use.

Each export passes a round-trip check (template plus the source installation's bindings reproduces the source workflow) and a private content check before it is proposed here.

Open dependencies: some core templates reference `Agent Skills`, `Agent Experts`, `Company Brain Knowledge Push` and `Email Send`. These capability workflows are not yet part of the generated core package.
