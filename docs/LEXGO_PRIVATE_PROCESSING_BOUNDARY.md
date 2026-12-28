# Private-only processing boundary

Effective 2026-12-28: external AI inference is disabled at the server, regardless of prior environment secrets. Legal search and document citation verification operate only against the lexGO public-source index. The frontend blocks external connections, scripts, fonts and remote OCR code; static assets and the configured Supabase project remain allowed. Existing public catalog synchronization is a separate process and must never consume tenant material.

The database requires organization membership and existing case access for protected AI tables. Private storage remains non-public. Anonymous access to additional sensitive tables and routines has been removed. A transactional synthetic second-tenant test proved own-case access and blocked unauthorized document, page, draft reads and draft writes; all synthetic records were rolled back.

## Before live case analysis

- Provision an isolated, lexGO-controlled inference runtime (private compute, dedicated network, deny outbound traffic, no fallback to third-party model API or telemetry).
- Host pinned OCR worker, WASM and Polish/English language assets in lexGO infrastructure; test offline.
- Use separated tenant-scoped jobs and storage, scoped credentials, and encrypted traffic/storage. Prevent shared prompt caches, cross-tenant retrieval and content in logs. Control access to backups, retention, deletion and infrastructure-admin accounts.
- Import public legal corpus independently from private material. Never send case-derived search terms out of lexGO.
- Validate the managed platform contracts/regions, access, logging and backup arrangements. Browser CSP is an application control, not a server network firewall.
- Conduct authenticated end-to-end browser, storage/API and network-egress tests with synthetic cases before allowing real files. No third-party model call merely for testing.

Current Supabase and Vercel are managed providers, not physically owned infrastructure. No private model or server-layer network firewall has yet been provisioned; external inference remains disabled.
