# Architecture and security

The project uses npm workspaces, a React and Vite frontend, and an Express modular monolith. Prisma connects to MySQL 8.4 through its supported MySQL adapter. The API is versioned at `/api/v1`. The browser uses same-origin requests through the Vite proxy during development.

```mermaid
flowchart LR
  B[Browser] --> E[Express routes]
  E --> A[Authentication and organization authorization]
  A --> V[Zod validation]
  V --> D[Domain services]
  D --> P[Prisma transactions]
  P --> M[(MySQL)]
  M --> J[Background processing]
  J --> S[SMTP]
  M --> R[Authenticated Socket.IO updates]
  R --> B
```

Access JWTs expire after 10 minutes and are held in browser memory. Refresh tokens are random, stored as digests, and rotate in a scoped HttpOnly cookie. Reuse revokes the session. Email links carry expiring single-use tokens in the fragment. Passwords use Argon2id. Browser mutations require the configured origin and a custom request header. Logs include correlation IDs and request methods. Sensitive bodies, query strings, and credentials are excluded from request logging.

Organization membership is checked against a verified organization and a permitted role on private operations. Clinical permissions are explicit membership grants. Review, release, reservation, dispatch, and receipt are distinct business actions. The state transition, movement, and audit participate in the same transaction. Public search exposes aggregate availability, bank information, and stock timestamps.

Inventory and reservation timeout processing use conditional database writes. Email jobs use persisted attempts, leases, and unique event keys. SMTP may deliver a duplicate when delivery succeeds before a worker loses its lease or database connection. Socket.IO payloads signal a user-specific change and the API returns authorized data.

For deployment, terminate HTTPS at a trusted proxy, restrict direct backend access, use a dedicated database account with runtime privileges, run migrations as a separate database user, and provision secrets and SMTP outside the repository. Validate proxy client-IP handling and use a shared rate limiter before deploying multiple API instances. Confirm data backup and restore, access reviews, audit retention, incident monitoring, and jurisdiction-specific privacy requirements before using real data. This demonstration does not set a real-world policy for retaining donor or patient records.
