# Local setup

## Prerequisites

Use Node.js 24, npm 11, Git, Docker Desktop in Linux container mode, and Docker Compose. MySQL Workbench is optional. Run all commands in the workspace root. PowerShell and CMD can both use `npm.cmd`.

## MySQL in Docker, applications through npm

1. Run `npm.cmd ci` and `npm.cmd run setup:env`.
2. Run `docker compose --profile email up -d mysql mailpit --wait`.
3. Run `npm.cmd run db:generate` and `npm.cmd run db:migrate`.
4. Run `npm.cmd run db:seed` to generate demo accounts and record the printed password locally.
5. Run `npm.cmd run dev` and open [BBMS](http://localhost:5173).

## Everything in Compose

Run `npm.cmd run setup:env` if `.env` is absent. With ports `5173` and `5000` available, run `docker compose --profile email up -d --build --wait`. Compose waits for the database, applies migrations, starts the API, and then starts the web client. To seed, run `docker compose exec backend npm run db:seed`. Use `docker compose stop` to pause the stack and retain local data.

Omit `--profile email` when testing with the configured SMTP provider outside the local stack. For the stock full Compose configuration, Mailpit is the configured SMTP host. Its inbox is at [Mailpit](http://localhost:8025).

## Configuration

`npm run setup:env` generates passwords and a JWT secret and creates `.env` only if the file is absent. `.env.example` documents the variables. The front end uses same-origin API requests. `APP_ORIGIN` must match the browser scheme, hostname, and port exactly. The default is `http://localhost:5173`. Use `localhost` in the browser and `127.0.0.1` for MySQL Workbench.

| Setting                | Local value or purpose                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| MySQL host             | `127.0.0.1` from Windows, `mysql` inside Compose                                                 |
| MySQL port             | `3306`                                                                                           |
| MySQL schema and user  | `MYSQL_DATABASE` and `MYSQL_USER` from `.env`                                                    |
| MySQL password         | `MYSQL_PASSWORD` from `.env`                                                                     |
| API and frontend ports | `5000` and `5173`                                                                                |
| Mailpit SMTP and inbox | `1025` and `8025`                                                                                |
| Shadow database        | Set `SHADOW_DATABASE_URL` to a dedicated disposable schema when authoring migrations with Prisma |

`DATABASE_URL` overrides component fields for the local API and migration CLI. Append `?ssl=true` to require certificate verification in the runtime driver in a deployed environment. The local Compose MySQL initialization variables apply when the volume is first created. To change credentials in an existing database, rotate the database user password and update configuration together.

## Demo accounts

The seed prints a generated shared password for the local synthetic accounts. Re-running it rotates that demo password and revokes existing demo sessions. Addresses are `admin@bbms.test`, `bank@bbms.test`, `lab@bbms.test`, `hospital@bbms.test`, `donor@bbms.test`, and `patient@bbms.test`. The `bank` and `lab` demo memberships have explicit authorization grants for exercising the synthetic workflows.

## Troubleshooting

- Use `docker compose ps` to confirm the database and API are healthy. `docker compose logs migrate` shows startup migration output.
- Check [API liveness](http://localhost:5000/api/v1/health) and [database readiness](http://localhost:5000/api/v1/ready) separately. Readiness requires the migrated schema.
- If registration, verification, or reset reports that it sent an email, look in Mailpit. Verify `SMTP_HOST`, `SMTP_PORT`, and that the email profile is running.
- If a port is occupied, stop the other BBMS startup workflow or use a free host port and update the frontend origin and proxy accordingly.
- If native packages fail after copying `node_modules` between operating systems, run the install on that operating system. The Docker build installs its own packages.
- The test service stores data in memory on port `3307`. Integration and browser fixtures stay out of the development database.
