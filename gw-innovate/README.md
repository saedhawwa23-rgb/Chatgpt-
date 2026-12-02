# GW INNOVATE implementation workspace

GW INNOVATE is maintained as a separate institutional platform surface under `gw-innovate/`; the existing Android application remains untouched on its feature branches.

- `backend/` — Node/TypeScript API and tests
- `web/` — React/TypeScript dashboard
- `db/` — PostgreSQL schema and migrations
- `docker-compose.yml` — local PostgreSQL only
- `IMPLEMENTATION_STATUS.md` — verified scope and remaining work

The current slice uses an explicit development authentication header (`x-gw-user`) so permission behavior can be tested without pretending that production SSO is already integrated. Replace it with the approved institutional IdP before deployment.
