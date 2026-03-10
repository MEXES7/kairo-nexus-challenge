# Job Application State Machine

**Kairos Nexus Challenge – Senior Full Stack Engineer**

A NestJS application implementing a Job Application State Machine with audit logging, role-based access control, email notifications via Resend, and CI/CD automation.

---

## Table of Contents

- [Architecture](#architecture)
- [State Machine](#state-machine)
- [Prerequisites](#prerequisites)
- [Setup & Run](#setup--run)
- [Authentication](#authentication)
- [API Reference](#api-reference)
- [Running Tests](#running-tests)
- [CI/CD](#cicd)
- [Environment Variables](#environment-variables-reference)
- [Postman Collection](#postman-collection)
- [Design Decisions](#design-decisions)
- [Future Improvements](#future-improvements)

---

## Architecture

```
src/
├── app.module.ts
├── main.ts
├── auth/
│   ├── auth.module.ts               # JWT PassportJS setup
│   ├── auth.controller.ts           # POST /auth/register, POST /auth/login
│   ├── auth.service.ts              # Registration & login logic
│   ├── jwt.strategy.ts              # JWT validation & user lookup
│   └── dto/
│       └── auth.dto.ts
├── applications/
│   ├── applications.module.ts
│   ├── applications.controller.ts   # PATCH /status, GET /history
│   ├── applications.service.ts      # State machine logic + audit + email
│   ├── applications.service.spec.ts # Unit tests
│   └── dto/
│       └── application.dto.ts
├── email/
│   ├── email.module.ts
│   ├── email.service.ts             # Resend integration with retry logic
│   └── email.service.spec.ts
├── prisma/
│   ├── prisma.module.ts
│   └── prisma.service.ts
└── common/
    ├── decorators/
    │   ├── roles.decorator.ts
    │   └── current-user.decorator.ts
    ├── guards/
    │   ├── jwt-auth.guard.ts
    │   ├── roles.guard.ts
    │   └── roles.guard.spec.ts
    └── filters/
        └── all-exceptions.filter.ts

prisma/
├── schema.prisma               # Application, StatusHistory, User models
└── seed.ts                     # Dev seed script

.github/
└── workflows/
    └── test.yml                # CI: lint → test → build
```

---

## State Machine

```
APPLIED ──→ INTERVIEWING ──→ CONTRACTED ──→ COMPLETED
   │               │               │
   └──→ CLOSED ←───┘       CLOSED ←┘
```

| Transition                | Required Role     | Additional Rules                        |
| ------------------------- | ----------------- | --------------------------------------- |
| APPLIED → INTERVIEWING    | COMPANY or ADMIN  | —                                       |
| APPLIED → CLOSED          | Any authenticated | —                                       |
| INTERVIEWING → CONTRACTED | COMPANY or ADMIN  | `contractUrl` required                  |
| INTERVIEWING → CLOSED     | Any authenticated | —                                       |
| CONTRACTED → COMPLETED    | Any authenticated | —                                       |
| CONTRACTED → CLOSED       | Any authenticated | —                                       |
| COMPLETED → \*            | —                 | Terminal state — no transitions allowed |
| CLOSED → \*               | —                 | Terminal state — no transitions allowed |

Email notification is sent via **Resend** when status transitions to `CONTRACTED`.

---

## Prerequisites

- Node.js 20+
- PostgreSQL 14+
- npm
- A free [Resend](https://resend.com) account for email notifications

---

## Setup & Run

### 1. Clone & Install

```bash
git clone https://github.com/MEXES7/kairo-nexus-challenge.git
cd kairo-nexus-challenge
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your own values:

```env
DATABASE_URL="postgresql://job_user:yourpassword@localhost:5432/job_app_db"
JWT_SECRET="any-random-string-keep-it-secret"
JWT_EXPIRES_IN="7d"
RESEND_API_KEY="re_your_resend_api_key"
EMAIL_FROM="Contact <noreply@yourdomain.com>"
PORT=3000
```

### 3. Set Up Local PostgreSQL Database

Make sure PostgreSQL is installed and running. Open `psql` and run:

```sql
CREATE DATABASE job_app_db;
CREATE USER job_user WITH PASSWORD 'yourpassword';
GRANT ALL ON SCHEMA public TO job_user;
ALTER USER job_user CREATEDB;
\q
```

> **Windows users:** Find "SQL Shell (psql)" in your Start menu after installing PostgreSQL.

> **Mac users:** Run `brew install postgresql@15 && brew services start postgresql@15` then `psql -U postgres`.

### 4. Run Migrations

```bash
npm run prisma:generate
npm run prisma:migrate
```

You should see:

```
Your database is now in sync with your schema.
```

### 5. Seed the Database (Optional)

```bash
npx ts-node prisma/seed.ts
```

This creates 3 test users (ADMIN, COMPANY, APPLICANT) and a sample application.

### 6. Start the Server

```bash
# Development (with hot reload)
npm run start:dev

# Production
npm run build && npm run start:prod
```

Server runs at `http://localhost:3000/api`

---

## Authentication

The API uses **JWT Bearer tokens**. All endpoints require authentication.

### Register a new user

```
POST http://localhost:3000/api/auth/register
Content-Type: application/json

{
  "email": "hr@acme.com",
  "name": "Acme HR",
  "password": "password123",
  "role": "COMPANY"
}
```

Available roles: `APPLICANT`, `COMPANY`, `ADMIN`

### Login

```
POST http://localhost:3000/api/auth/login
Content-Type: application/json

{
  "email": "hr@acme.com",
  "password": "password123"
}
```

Both endpoints return a `token`. Use it in all subsequent requests:

```
Authorization: Bearer <token>
```

---

## API Reference

### Create Application

```
POST /api/applications
Authorization: Bearer <token>
```

```json
{
  "jobTitle": "Senior Software Engineer",
  "companyName": "Kairo Nexus",
  "jobDescription": "We are looking for a senior engineer..."
}
```

---

### Get Application

```
GET /api/applications/:id
Authorization: Bearer <token>
```

---

### Transition Status

```
PATCH /api/applications/:id/status
Authorization: Bearer <token>
```

```json
{
  "status": "INTERVIEWING",
  "contractUrl": "https://contracts.example.com/123",
  "metadata": { "note": "Passed all interview rounds" }
}
```

> `contractUrl` is **required** when transitioning to `CONTRACTED`.

**Response:**

```json
{
  "message": "Application status updated to INTERVIEWING",
  "application": { ... }
}
```

**Error Responses:**

| Status | Scenario                                        |
| ------ | ----------------------------------------------- |
| 400    | Invalid transition (state machine violation)    |
| 400    | Missing `contractUrl` for CONTRACTED transition |
| 401    | Missing or invalid JWT token                    |
| 403    | Insufficient role for privileged transition     |
| 404    | Application not found                           |

---

### Get Status History (Audit Log)

```
GET /api/applications/:id/history
Authorization: Bearer <token>
```

**Response:**

```json
{
  "applicationId": "uuid",
  "currentStatus": "INTERVIEWING",
  "history": [
    {
      "id": "uuid",
      "previousStatus": "APPLIED",
      "newStatus": "INTERVIEWING",
      "changedBy": {
        "id": "uuid",
        "name": "Acme HR",
        "role": "COMPANY"
      },
      "metadata": { "note": "Candidate passed screening" },
      "createdAt": "2024-01-15T10:30:00Z"
    }
  ]
}
```

---

## Running Tests

```bash
# Run all tests with coverage
npm run test

# Watch mode
npm run test:watch

# Coverage report only
npm run test:cov
```

Coverage target: **70%+** across all core modules.

### Test Coverage Includes

- All valid and invalid state machine transition paths
- Role-based access control (COMPANY, ADMIN, APPLICANT)
- `contractUrl` requirement enforcement for CONTRACTED
- Email service with mocked Resend SDK
- Retry logic (3 attempts, graceful failure)
- Audit log creation
- Error cases: 404, 400, 403
- RolesGuard unit tests

---

## Linting

```bash
npm run lint
```

---

## CI/CD

GitHub Actions workflow at `.github/workflows/test.yml` runs on every push and PR:

1. Spins up a PostgreSQL service container automatically
2. Installs dependencies (`npm install`)
3. Generates Prisma client
4. Runs database migrations
5. Runs linting (`npm run lint`)
6. Runs tests with coverage (`npm run test`)
7. Builds the application (`npm run build`)
8. Uploads coverage report as artifact

> No external database needed for CI — GitHub Actions spins up its own temporary PostgreSQL container.

---

## Environment Variables Reference

| Variable         | Required | Description                                   |
| ---------------- | -------- | --------------------------------------------- |
| `DATABASE_URL`   | ✅       | PostgreSQL connection string                  |
| `JWT_SECRET`     | ✅       | Secret for signing JWT tokens                 |
| `JWT_EXPIRES_IN` | ✅       | JWT expiry e.g. `7d`, `24h`                   |
| `RESEND_API_KEY` | ✅       | API key from [resend.com](https://resend.com) |
| `EMAIL_FROM`     | ✅       | Sender email address                          |
| `PORT`           | ❌       | Server port (default: 3000)                   |
| `NODE_ENV`       | ❌       | `development` / `production` / `test`         |

---

## Postman Collection

Import `postman-collection.json` into Postman.

1. Set the `token` collection variable after logging in
2. Set the `applicationId` collection variable after creating an application
3. Run requests in this order for the full flow:
   - Register → Login → Create Application → Transition to INTERVIEWING → Transition to CONTRACTED → Get History

---

## Design Decisions

**Database transactions:** Status update and audit log write are wrapped in a single `prisma.$transaction()` to guarantee atomicity — if either fails, both roll back.

**Email outside transaction:** The Resend email call is intentionally outside the transaction and uses `setImmediate` so a transient email failure never blocks a valid status transition.

**Retry with backoff:** Email retries use linear backoff (1s, 2s, 3s) and silently log failure after 3 attempts rather than throwing, ensuring API responsiveness.

**Terminal states:** `COMPLETED` and `CLOSED` have no valid transitions defined in the `VALID_TRANSITIONS` map, making them explicit terminal states enforced by the state machine.

**Security:** All endpoints protected by `JwtAuthGuard`. Privileged transitions (INTERVIEWING, CONTRACTED) additionally checked in the service layer for granular error messages.

**Password hashing:** All passwords are hashed using bcrypt with a salt round of 10 before storage.

---

## Future Improvements

- Replace in-memory retry logic with a message queue (RabbitMQ/Bull) for guaranteed email delivery at scale
- Add Docker and docker-compose for zero-config local setup
- Add refresh token support
- Add pagination to history endpoint
- Add rate limiting to auth endpoints
- Add Swagger/OpenAPI documentation
