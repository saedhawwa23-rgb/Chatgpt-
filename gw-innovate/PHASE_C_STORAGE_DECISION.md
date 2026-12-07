# Phase C storage and malware-scanning decision

Date: 2026-12-08. Scope: student idea intake attachments and release controls.

## Decision

Continue to use the existing authenticated backend attachment pipeline and its current PostgreSQL-backed persistence only; do not add object storage, a second bucket, a scanner vendor, scanner worker, or additional delivery service in Phase C. This maintains the existing Supabase PostgreSQL/backend architecture and avoids duplicating services. Existing upload validation (allowlisted type, filename/content checks and 10 MiB limit), authenticated resource authorization and audit behavior remain the supported controls for attachments currently enabled elsewhere.

**Malware scanning before release: Not started.** Inspection found no malware scanner or scan-state/release gate in the existing attachment upload/download code. The Phase B decision explicitly left this service Not started pending a separate decision. Phase C adds a server-side deny for upload, listing, and download on Innovation & Incubation case attachments until scanning/release controls are approved. Existing generic attachment APIs for other resource types are not modified in this phase; this decision does not certify their existing downloads as malware-scanned.

## Rationale and boundary

A safe release pipeline requires an approved scanner/service, failure policy (for example, fail closed), quarantine and retention behavior, and operational ownership. These are not configured or confirmed in the repository. Choosing a product, inventing operational policy, or treating MIME/signature validation as malware scanning would violate the master brief. Accordingly, idea attachment enablement is **Not started** pending institutional/service confirmation. Registration and tracking can proceed without attachments. The server-side deny is an access safety gate, not a scanner implementation.

## Confirmation needed

`[INSTITUTIONAL CONFIRMATION REQUIRED]` — approve the scanning option and operational controls (scanner, scan timing, failure/timeout behavior, quarantine and release policy, retention, and responsible administrator). Until then, no new idea attachment release UI or scan claim is enabled.
