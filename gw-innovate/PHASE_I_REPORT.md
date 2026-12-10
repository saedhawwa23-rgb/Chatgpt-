# Phase I report — Delayed procurement and finance escalation

## Implemented behavior

The escalation API exposes a leader-controlled policy for the finance initial deadline and ordered escalation levels. Policy validation enforces unique increasing levels, nondecreasing timer thresholds, valid recipient roles, and at least one institutional leader recipient. Exact timers and role assignments remain **[INSTITUTIONAL CONFIRMATION REQUIRED]**; the system does not seed a timer policy.

The overdue queue reports the responsible office and officer, recorded delay reason, original deadline, and elapsed overdue time. Procurement deadlines use `dueAt`, `deadlineAt`, or `requiredAt`; pending Finance items use an explicit deadline or the configured initial deadline measured from record creation. First Dean and Second Leader users can see institution-wide overdue items. Procurement and Finance users see only their office's items. Teachers see only items allowed by department or requester scope. Students are denied access to this operational queue.

The authorized escalation runner selects the highest timer level currently reached. It is idempotent for already-applied levels and uses expected-version checks. Notifications go to the requester, assigned officer, department members, and roles configured for the selected level. The escalation change, audit event, and in-app notifications are written in one repository transaction.

First Dean and Second Leader users can record a resolution with a closure note. The endpoint enforces optimistic version checks and writes an audit event plus in-app notices. If Procurement later records a new delay or deadline after resolution, the escalation reopens, its level resets, and the reopening is audited.

The React web and Expo Android clients expose the overdue queue, policy controls for authorized leaders, escalation-run action, and resolution controls. Existing repository persistence is reused; no database migration was added. Notification delivery is in-app and polling-based.

## Verification

Local backend verification passed **95/95** tests, TypeScript typecheck, production build, high-severity dependency audit, and `git diff --check`. Coverage verifies sensitive-queue denial, role-scoped queues, policy validation and permissions, timer-level idempotency, notifications to department and configured leader roles, audit evidence, versioned resolution, and reopening after a new procurement delay.

Web typecheck/build/high-severity audit passed. Expo TypeScript, lint, public config, and **14/14** mobile contract tests passed. Expo reports three low-severity dependency findings; its high-severity audit gate passes.

## Institutional confirmations and boundaries

- First Dean, Second Leader, Third Dean, Procurement, Finance, teacher, and department mappings and authority: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Finance initial deadline, timer levels, escalation order, recipients, exception handling, and closure authority: **[INSTITUTIONAL CONFIRMATION REQUIRED]**. No default values are populated.
- Deadline field precedence and the treatment of canceled/failed/closed procurement states: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Department membership accuracy, notification retention, and external email/push delivery: **[INSTITUTIONAL CONFIRMATION REQUIRED]**. Only persisted in-app notifications are implemented.

The Phase I implementation commit [`9d9f2dbfaeedb541bd1add9d4d00747b48b4524c`](https://github.com/saedhawwa23-rgb/Chatgpt-/commit/9d9f2dbfaeedb541bd1add9d4d00747b48b4524c) passed all four GitHub Actions jobs in [run 48356692336](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/48356692336): backend, web, mobile, and fresh PostgreSQL migrations/security assertions. No merge, deployment, or live Supabase change was authorized or performed.
