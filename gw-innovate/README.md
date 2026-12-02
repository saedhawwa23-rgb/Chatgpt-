# GW INNOVATE implementation workspace

GW INNOVATE is maintained as a separate institutional platform surface under `gw-innovate/`; the existing Android application remains untouched on its feature branches.

- `backend/` — Node/TypeScript API and tests
- `web/` — React/TypeScript dashboard
- `db/` — PostgreSQL schema and migrations
- `docker-compose.yml` — local PostgreSQL only
- `IMPLEMENTATION_STATUS.md` — verified scope and remaining work

The current slice uses an explicit development authentication header (`x-gw-user`) so permission behavior can be tested without pretending that production SSO is already integrated. Replace it with the approved institutional IdP before deployment.

The current increment removes that header from the API. Run PostgreSQL with `docker compose up -d postgres`, apply `db/001_initial.sql` and `db/002_persistent_workflows.sql`, set `DATABASE_URL` and a strong `GW_JWT_SECRET`, then start the backend with `npm run dev`. The web dashboard can be started separately with `npm run dev` from `web/`. The first institutional administrator must be provisioned through the approved deployment/bootstrap process; the API exposes an administrator-only `/api/admin/users` route for controlled provisioning.
