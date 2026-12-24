# API reference

Use [Swagger UI](http://localhost:5173/api/docs/) or fetch the [OpenAPI document](http://localhost:5173/api/v1/openapi.json). The typical success response contains `data` and `requestId`. Error responses contain `error.code`, `error.message`, and `requestId`. User-facing validation errors may include field details. Successful actions that need no response body return `204`.

Protected requests use `Authorization: Bearer <access token>`. Send browser mutations from the configured app origin with `X-BBMS-Request: 1`. Swagger can make those requests when opened through the frontend origin. Start a session via `/auth/login` and use the returned access token for protected requests. Refresh and logout use the scoped browser cookie.

| Area                        | Main endpoints under `/api/v1`                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Health                      | `GET /health`, `GET /ready`                                                                                              |
| Accounts                    | `/auth`, `POST /users/{id}/suspension`                                                                                   |
| Organizations               | `/organizations`, `/organizations/mine`, `/organizations/admin`, `/organizations/{id}/staff`                             |
| Public availability         | `GET /blood-banks` with optional `bloodGroup`, `component`, and `city`                                                   |
| Donors and camps            | `/donors/me`, `/appointments`, `/donations/mine`, `/camps`                                                               |
| Bank operations             | `/organizations/{organizationId}/appointments`, `/inventory`, `/blood-units/{code}`                                      |
| Requisitions                | `/organizations/{organizationId}/blood-requests` and actions `decision`, `reserve`, `dispatch`, `receipt`, and `returns` |
| Transfers and returns       | Organization-scoped `/transfers` and `/returns`                                                                          |
| Enquiries and notifications | `/enquiries`, `/notifications`, and organization-scoped `/enquiries`                                                     |
| Reports and auditing        | Organization-scoped `/analytics` and `/cold-chain`, platform `/analytics/platform`, `/audit-logs`                        |

Organization scope is validated on the server. The unit QR encodes a unit code only. Staff must open it within an authorized organization workspace. Clinical expiry and review references are recorded by authorized staff. Emergency priority affects how requests are displayed and notified. The same authorization and state checks apply to every priority.

Laboratory staff with the `LAB_RESULTS` permission may record and review quality-control history at `/organizations/{organizationId}/blood-units/{code}/quality-control`. Crossmatch queues and history use `/organizations/{organizationId}/laboratory/crossmatches` and `/organizations/{organizationId}/laboratory/crossmatches/{reservationId}`. Each entry records a qualified staff decision and preserves earlier results. Issue authorization requires the latest crossmatch for each reservation to be accepted.

The organization-scoped `/rare-donors` routes record staff-approved donor classifications and consent-based outreach. `/donor-duplicates` lists matching records and `/donor-duplicates/review` records manual decisions. `/inventory-checks` records physical checks and authorized adjustment decisions. `/reports/{kind}` returns PDF or CSV using `from`, `to`, and `format` query parameters. Report and laboratory access are restricted to authorized organization members.
