# BrgyConnect — Barangay Daine Digital Portal

BrgyConnect is the public digital portal for Barangay Daine 1 and Barangay Daine 2 in Indang, Cavite. It gives residents one place to read civic notices, find local businesses and emergency contacts, request barangay documents, and follow a request after it is filed.

**Live site:** [https://ag-brgy-connect.vercel.app](https://ag-brgy-connect.vercel.app)

## Problem it solves

Barangay services are often split across bulletin boards, office visits, and informal messages. Residents need to know which documents exist, what they require, whether a request is ready, where to go in an emergency, and what is happening in Daine 1 or Daine 2. Staff need a signed-in desk for requests, announcements, events, businesses, and incident reports, scoped to the right barangay.

BrgyConnect puts the public information and the request workflow in one web app, with a separate signed-in area for residents and administrators.

## Screenshots

Captured from the public live pages. The officials roster and pages with crowd photos are omitted.

| Home | Document requests |
| --- | --- |
| ![BrgyConnect home page](docs/screenshots/home.png) | ![Public document request information](docs/screenshots/documents.png) |

| Business directory | Document tracking |
| --- | --- |
| ![MSME and business directory](docs/screenshots/directory.png) | ![Public document tracking](docs/screenshots/track.png) |

| GIS and evacuation map | Emergency hotlines |
| --- | --- |
| ![Interactive GIS and evacuation directory](docs/screenshots/map.png) | ![Emergency hotlines and disaster response](docs/screenshots/emergency.png) |

## Key features

Verified from the source in this repository:

- **Public home** with service shortcuts, civic notices, upcoming activities, and a document-tracking entry point.
- **Document information** for Barangay Clearance, Certificate of Indigency, Certificate of Residency, and Business Clearance, including listed requirements.
- **Online document requests** for signed-in residents, plus **public tracking** by reference code at `/track`.
- **Document verification** pages under `/verify`, including a QR check described on the tracking flow.
- **Civic announcements** and a **community events** calendar, filterable by barangay scope.
- **Business directory** for local MSMEs, with open/closed status derived from listed hours.
- **Officials roster** for Daine 1 and Daine 2.
- **Emergency hotlines** and disaster contacts, with static offline 911 guidance after the service worker has been installed.
- **Interactive GIS map** of evacuation shelters, water stations, health and daycare spots, and related local places, using Leaflet.
- **Ka-Daine**, a resident assistant chat backed by Gemini on the server.
- **Resident dashboard**, profile, notifications, incident reports, and business listing tools behind sign-in.
- **Admin console** for documents, announcements, events, businesses, complaints, officials, users, and emergency contacts, including Recharts summaries on the admin overview.
- **Barangay scope switcher** so guests and admins can view All Barangays, Daine 1, or Daine 2.
- **Installable PWA** shell. Offline behavior is limited: see the notes below.

Not included: SMS or web-push alerts. Those are still open in [issue #6](https://github.com/mark-ai-0420/ag-brgy-connect/issues/6).

## Stack

- TanStack Start and TanStack Router (file-based routes), React 19, TypeScript
- Tailwind CSS
- Supabase Auth and Postgres, with Row Level Security in the SQL migrations
- Google Gemini via `@google/genai` for the Ka-Daine assistant
- Leaflet for the GIS map
- Recharts for admin dashboard charts
- Nitro for the production server build
- pnpm

## Architecture overview

- **Routes.** Public pages live under `src/routes`: home, documents, directory, announcements, events, map, officials, emergency, track, verify, privacy, and terms. Signed-in resident and admin pages live under `src/routes/_authenticated` and redirect to sign-in when there is no session.
- **Auth and RLS.** Supabase Auth handles sign-in. The browser uses the public anon key. Database access is constrained by Row Level Security policies in `supabase/migrations`, so public reads and signed-in resident or admin writes are separated at the database, not only in the UI.
- **Gemini assistant.** `src/server/aiChat.ts` calls Gemini with `GEMINI_API_KEY` on the server. The key is not a browser variable. The assistant is scoped to barangay services and has a server-side rate limit.
- **Map.** `/map` loads Leaflet and plots directory spots such as evacuation centers.
- **Dashboards.** The admin overview uses Recharts for request summaries.

## Privacy and security notes

- The portal's privacy page describes collection for barangay services under the Data Privacy Act of 2012 (RA 10173). This README does not reproduce resident records.
- Signed-in routes require a session. Admin tools are separate from the public pages.
- The Digital Resident ID is shown only when the loaded profile matches the signed-in resident. The app does not keep an offline ID in browser storage. See the resident ID notes that were already in this repository's history and the related browser tests.
- The service worker precaches only `/logo.jpg`, `/manifest.json`, and `/emergency-offline.html`. Other portal pages and live data need a connection. It does not store or replay those responses.
- Do not commit `.env` files, database passwords, test account passwords, or service-role keys.
- Screenshots in `docs/screenshots/` are public pages only. They do not include admin screens or resident profiles.

## Local setup

Use Node and pnpm. Copy the variable **names** below into a local env file. Do not commit values.

```bash
pnpm install
pnpm dev
```

The dev server defaults to port 3000.

```bash
pnpm build
pnpm preview
```

Environment variable names from `.env.example`, plus the server-only Gemini key used by the assistant:

```bash
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_DB_HOST=
SUPABASE_DB_PORT=
SUPABASE_DB_USER=
SUPABASE_DB_PASSWORD=
SUPABASE_DB_NAME=
GEMINI_API_KEY=
TEST_ADMIN_EMAIL=
TEST_ADMIN_PASSWORD=
TEST_RESIDENT_EMAIL=
TEST_RESIDENT_PASSWORD=
```

`SUPABASE_URL` and `SUPABASE_ANON_KEY` are server fallbacks for the `VITE_` Supabase variables. Test account variables are only for local browser tests.

## What this demonstrates for a client

- A civic portal that combines public information, request tracking, and a signed-in staff workflow.
- Multi-barangay scoping for Daine 1 and Daine 2 without separate apps.
- Supabase authentication with database-level access rules.
- A server-side AI assistant, a Leaflet operations map, and Recharts admin summaries.
- Practical PWA boundaries: offline emergency guidance without caching private portal responses.

## Roadmap

Open issues, not built features:

- [#2 Roadmap, AI rate limiting, Supabase parity checker, and repo cleanup](https://github.com/mark-ai-0420/ag-brgy-connect/issues/2)
- [#3 GitHub Actions CI for typecheck, build, and migration parity](https://github.com/mark-ai-0420/ag-brgy-connect/issues/3)
- [#4 Verified Resend domain and secrets for document status emails](https://github.com/mark-ai-0420/ag-brgy-connect/issues/4)
- [#5 Online fee and Official Receipt tracking with GCash/Maya](https://github.com/mark-ai-0420/ag-brgy-connect/issues/5)
- [#6 Web Push and SMS alerts](https://github.com/mark-ai-0420/ag-brgy-connect/issues/6)
- [#7 Immutable admin audit trail and DILG compliance exports](https://github.com/mark-ai-0420/ag-brgy-connect/issues/7)

## Existing project notes

- Offline emergency guidance: [browser walkthrough](tests/e2e/brgyconnect-offline.spec.ts)
- Resident ID storage tests: [resident ID browser tests](tests/e2e/resident-id-storage.spec.ts)
- OneIndang council exercise: [walkthrough](docs/oneindang-walkthrough.md) and [council brief](docs/oneindang-council-brief.html). It runs only on a disposable loopback Supabase instance.
