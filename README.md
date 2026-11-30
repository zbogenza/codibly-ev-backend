# EV Smart Charging Planner — Backend

REST API built with Node.js, Express, TypeScript, and PostgreSQL for querying UK clean energy generation forecasts, computing optimal 1–6 hour EV charging windows, and managing charger reservations without time overlaps.

## Tech Stack

- **Runtime & Framework:** Node.js, Express, TypeScript
- **Database:** PostgreSQL (for example, Neon or Supabase) with `pg` connection pooling and raw SQL migrations
- **External Data Source:** UK Carbon Intensity API (`generation/{from}/{to}`)
- **Testing:** Vitest

## Environment Variables

Create a `.env` file based on `.env.example` (mainly add your DATABASE_URL):

```env
PORT=3000
DATABASE_URL=postgresql://<user>:<password>@<host>/<database>?sslmode=require
CARBON_API_BASE_URL=https://api.carbonintensity.org.uk
CORS_ORIGIN=http://localhost:5173
```

## Local Setup and Running

Install dependencies:

```bash
npm install
```

Run database migrations and seed initial chargers:

```bash
npm run db:migrate
npm run db:seed
```

Start the development server:

```bash
npm run dev
```

Build for production and start compiled output:

```bash
npm run build
npm start
```

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Verifies API and PostgreSQL connectivity. |
| `GET` | `/api/energy/mix` | Returns 3-day daily fuel averages, clean energy share, slot completeness (`isComplete`), and `cleanestDate`. |
| `GET` | `/api/energy/optimal-window?hours=1..6` | Finds the highest clean-energy contiguous 30-minute window for 1–6 hours across a 2-day forecast horizon. |
| `GET` | `/api/chargers` | Lists available EV chargers. |
| `GET` | `/api/reservations` | Lists reservations with charger metadata and resolves elapsed `ACTIVE` reservations to `COMPLETED`. |
| `POST` | `/api/reservations` | Creates a reservation after validating duration, start time, charger existence, and overlap rules. |
| `PATCH` | `/api/reservations/:id/cancel` | Marks a reservation as `CANCELLED`. |

## Key Design Decisions

- **UTC and 30-minute slots:** Timestamps are normalized to UTC and formatted for the Carbon Intensity API (`YYYY-MM-DDTHH:mmZ`). Optimal windows evaluate contiguous 30-minute slots across day boundaries, including midnight.
- **Concurrency and overlap protection:** Reservation creation runs inside a PostgreSQL transaction. Overlapping `ACTIVE` rows for the target charger are locked with `FOR UPDATE`, preventing double bookings while allowing adjacent slots and simultaneous bookings on different chargers.
- **Time-based status resolution:** `resolveReservationStatus` compares `endTime` with the current timestamp. Expired `ACTIVE` bookings become `COMPLETED`, while `CANCELLED` bookings remain unchanged.
- **Resilience and caching:** `CarbonIntensityClient` caches responses with a configurable TTL and enforces request timeouts. `EnergyService` tolerates partial day slot counts without crashing.

## Testing

Run unit and controller tests with:

```bash
npm test
```

The test suite covers:

- Optimal window and energy mix calculations, including midnight boundaries and partial days
- Adjacent versus overlapping reservations
- `ACTIVE` to `COMPLETED` status transitions
- Input, past-start, duration, charger, and cancellation validation
- HTTP status mapping and transaction rollbacks

## Deployment

Deploy to a Node.js hosting provider, such as Render or Fly.io:

1. Use `npm run build` as the build command.
2. Use `npm start` as the start command.
3. Configure `DATABASE_URL`, `CARBON_API_BASE_URL`, and `CORS_ORIGIN`.
4. Set `CORS_ORIGIN` to the deployed frontend origin.
5. Run migrations and seed data against the cloud PostgreSQL database.