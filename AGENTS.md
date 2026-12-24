# BBMS development conventions

- Read `plan.txt` and `PROGRESS.md` before changing a workflow. Record completed work and verification results in `PROGRESS.md`.
- Validate requests at the Express boundary and enforce permissions and organization scope before accessing private data. Keep business decisions and transactions in the domain service. Publish typed, versioned APIs.
- Use Prisma migrations for schema changes. Use isolated test databases and synthetic data. Preserve audit, clinical decision, and stock movement records. Never reset a persistent database or remove its volume without explicit approval.
- Record human clinical approvals. Inventory actions require atomic state transitions and an audit entry in the same transaction. Keep sensitive values out of logs, URLs, QR payloads, and notifications.
- Use `npm.cmd` in PowerShell when script execution policy blocks `npm.ps1`. Keep root scripts portable across Windows and Linux.
