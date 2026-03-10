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
git clone <your-repo-url>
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
  "companyName": "Acme Corp",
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

<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
