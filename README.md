# Blood Bank Management System

A demo application for managing blood donors, appointments, blood inventory, and blood requests.

## Technologies

- Frontend: React and TypeScript
- Backend: Node.js and Express
- Database: MySQL
- Database tools: Prisma and Docker

## Features

- Donor registration and login
- Blood donation appointments and camps
- Blood inventory management
- Hospital blood requests
- Laboratory records
- Blood bank search and enquiries
- Notifications and reports

Some features and translations are still under development.

## How to Run

1. Install Node.js and Docker Desktop.
2. Open Docker Desktop and wait for it to start.
3. Open a terminal in the project folder and run:

```powershell
npm.cmd ci
npm.cmd run setup:env
docker compose --profile email up -d --build --wait
```

4. Open the application:

- Website: http://localhost:5173
- API documentation: http://localhost:5173/api/docs/
- Test emails: http://localhost:8025

## Database

The application stores data in MySQL running in Docker. The database data is kept in a Docker volume.

## Note

This project is for educational demonstration using synthetic data. It is not clinically validated for real patient care.
