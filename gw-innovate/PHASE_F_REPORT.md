# Phase F report — Persistent institutional messaging

## Implementation status

Phase F implementation is complete locally on `feature/integrated-ecosystem`. Conversation and message records use the existing PostgreSQL-backed `gw_record` repository boundary. Chat files use the existing private PostgreSQL attachment pipeline. No new delivery or object-storage service was introduced.

The authenticated API supports private 1-to-1 conversations, project conversations, department channels, and conversations for accepted mentorship requests. Conversations may reference an Innovation Idea or project record. Messages support text and validated image, PDF, and document attachments. Search filters persisted message history. The API returns delivery status and participant read receipts.

The React web client and Expo Android client provide conversation creation, conversation history, search, message composition, and attachment access. The mobile client uses the existing system photo/document pickers and authenticated attachment flow.

## Access and delivery controls

Every conversation list, history, message-send, read-receipt, attachment-list, upload, and download operation checks participation server-side. Requests by nonparticipants return 404 for protected resources. Department-channel participants are derived from active directory accounts in the selected department. Project group members are restricted to the project's owner/task roster unless the creator has an authorized oversight role. Mentorship conversations require an accepted request and use its student and teacher as participants.

Migration `018_messaging_attachments.sql` extends attachment constraints for conversation-scoped files. Each chat attachment carries a conversation namespace and can be retrieved only after participant authorization. Existing type, content-signature, size, idempotency, audit, and `nosniff` controls remain in effect. Malware scanning is not part of this pipeline.

Delivery uses authenticated polling every five seconds. Supabase Realtime is not configured. Voice messages are deferred to a future phase.

## Automated coverage and local checks

Backend tests passed **89/89**, including rejection of nonparticipant history reads, persisted message retrieval/search, read receipts, invalid PDF content rejection, accepted PDF upload, and participant-only attachment download. Backend typecheck, build, and high-severity dependency audit passed.

Web typecheck, production build, and high-severity audit passed. Expo TypeScript, lint, public config, and **14/14** mobile contract tests passed. `git diff --check` passed. Expo's audit reports three low-severity findings under Expo SDK 58; the CI high-severity audit gate is unaffected.

A local PostgreSQL server/client was not available, so migration execution is not verified locally. The first GitHub Actions run ([48136685664](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/48136685664)) ran all four jobs: backend, web, and mobile passed; fresh PostgreSQL migration/security assertions failed because migration 018's broad legacy-constraint cleanup also removed the newly added resource-type CHECK constraint. Migration 018 has been narrowed to remove only constraints that mention both resource type and qualifier. This fix is being committed and pushed as a follow-up; its complete four-job rerun is pending. Do not treat Phase F CI as passing until that run succeeds.

## Institutional confirmations required

- Department names, authoritative membership source, and whether channels include all department staff or selected roles: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Project group participant eligibility, mentorship conversation retention, message retention/deletion, and audit retention: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Malware scanning and attachment release controls: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Supabase Realtime enablement or polling interval expectations, voice-message policy, and notification/email/push delivery: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.

No live Supabase migration, merge, or deployment was performed. The feature branch remains unmerged and undeployed.
