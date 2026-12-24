# Database design

The relational schema and migration history live under `backend/prisma`. MySQL timestamps are stored in UTC. Application queries preserve organization ownership, and permissions are tied to individual memberships. Public enquiries have their own records and lifecycle.

```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : holds
  ORGANIZATION ||--o{ MEMBERSHIP : authorizes
  MEMBERSHIP ||--o{ MEMBERSHIP_PERMISSION : grants
  USER ||--o{ SESSION : signs_in
  SESSION ||--o{ REFRESH_TOKEN : rotates
  USER ||--o{ ACTION_TOKEN : receives
  USER ||--o| DONOR_PROFILE : owns
  DONOR_PROFILE ||--o{ DONOR_CONSENT : records
  ORGANIZATION ||--o{ APPOINTMENT_SLOT : publishes
  APPOINTMENT_SLOT ||--o{ APPOINTMENT : schedules
  DONOR_PROFILE ||--o{ APPOINTMENT : books
  APPOINTMENT ||--o{ DONOR_SCREENING : documents
  APPOINTMENT ||--o| DONATION : results_in
  DONATION ||--o{ BLOOD_UNIT : produces
  BLOOD_UNIT ||--o{ LAB_RESULT : records
  BLOOD_UNIT ||--o{ INVENTORY_MOVEMENT : tracks
  BLOOD_UNIT ||--o{ CLINICAL_AUTHORIZATION : requires
  BLOOD_UNIT ||--o{ BLOOD_TRANSFER : moves
  BLOOD_UNIT ||--o| BLOOD_RECALL : recalls
  ORGANIZATION ||--o{ BLOOD_REQUEST : participates
  BLOOD_REQUEST ||--o{ BLOOD_RESERVATION : allocates
  BLOOD_UNIT ||--o{ BLOOD_RESERVATION : reserves
  BLOOD_RESERVATION ||--o| BLOOD_RETURN : returns
  ORGANIZATION ||--o{ DONATION_CAMP : hosts
  DONATION_CAMP ||--o{ CAMP_REGISTRATION : records
  USER ||--o{ PUBLIC_ENQUIRY : submits
  USER ||--o{ NOTIFICATION : receives
  NOTIFICATION ||--o| NOTIFICATION_JOB : queues
  ORGANIZATION ||--o{ COLD_CHAIN_LIMIT : configures
  COLD_CHAIN_LIMIT ||--o{ TEMPERATURE_READING : evaluates
  ORGANIZATION ||--o{ AUDIT_LOG : records
```

Inventory balances come from unit rows with available status, a recorded release, and future expiry. Reservations use conditional unit updates and a requisition row lock. Transfer receipt changes custody on the existing unit and requires review at the destination. Releasing a reservation checks the state and expiry again. Clinical records and movement history are preserved even as statuses change.
