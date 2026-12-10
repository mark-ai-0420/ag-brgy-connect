# OneIndang municipal exercise

Open the [one-page council brief](oneindang-council-brief.html) in a browser or print it on A4. This is a local demonstration, not enrollment or a production deployment. Do not enter real names, reports, emergency details, addresses, or coordinates. Do not call 911 while demonstrating.

## Start from disposable data

1. On an Apple silicon Mac with `sandbox-exec`, install the project dependencies and local Playwright Chromium, and use Supabase CLI 3.5.0 or a compatible native-capable version. Run `bash scripts/oneindang/run.sh`. It uses Python 3, Node, loopback ports 56318, 56321 and 56322, and the local Supabase stack ports. Stop other instances before restarting. Do not link it to a hosted project. The runner downloads public Supabase binaries before startup; after that it blocks non-loopback connections and runs from a clean source copy without project dotenv files.
2. Open `http://127.0.0.1:56318/oneindang` in a new browser profile. The runner prints where to read the distinct disposable passwords. Each account below ends in `@oneindang.example`; its password is valid only for this instance. Use separate browser profiles or private windows for resident and staff.
3. Keep the runner in the foreground. Stop it with Ctrl-C; it deletes the managed stack and its fixture data. Run it again for a clean exercise. For automation, run `bash scripts/oneindang/run.sh --test`, or add `tests/e2e/oneindang.spec.ts` after `--test` to run the integrated demo journeys. The console has no real notification provider or edge functions.

## Council walkthrough

| Step | What to do | What should happen |
| --- | --- | --- |
| Directory and 911 | Open the portal signed out. Search for `Buna Lejos`. | The full roster counts 36. Buna Lejos I has an exercise link; Buna Lejos II is directory only. 911 guidance is visible before sign-in. |
| Confirm service jurisdiction | As `resident`, file a service complaint after choosing and confirming Daine I. Repeat with Buna Lejos I, adding the public sample attachment. | `daine-triage` sees the first complaint. `buna-triage` sees the second and can read its sample attachment. The resident’s verified Daine I home does not change. |
| Denied access | In the `daine-triage` window, refresh the queue and enter the Buna Lejos I complaint reference. | The record is not listed and the reference check returns unavailable. The integrated check also verifies denied attachment reads and status changes for unauthorized accounts. |
| Verified-residence clearance | In the resident window, select Buna Lejos I as the service location, then switch the service to barangay clearance and submit. | `daine-secretary` sees the new clearance in the Daine I queue with the `verified-residence` rule. No finance queue exists in this exercise. |
| Practice handoff | As `resident`, select emergency handoff practice, confirm Buna Lejos I and send. Sign in separately as `buna-practice`, refresh, and acknowledge the matching receipt. | The practice inbox shows the reason and receipt time. An acknowledgment appears. It is not a dispatch and not an alert. |
| Location uncertainty | Deny GPS, or use a low-accuracy sample through browser tools. Try a directory-only barangay or choose Outside Indang. | No coordinates are submitted, no barangay is guessed, and a closed queue blocks submission. Use manual confirmation for an open exercise barangay. An uncertain formal dispute can be held for authorized venue review. |
| Historical record and offline | Track `BD1-8F3A29D1` from the OneIndang page and open the existing `/verify/8f3a29d1-1234-4567-89ab-cdef01234567` URL. In a mobile viewport signed out, wait for offline readiness, disconnect the browser and reload the OneIndang route. | Tracking and verification show Barangay Daine 1 as the historic issuer without resident details. The offline shell shows 911 guidance and cannot submit or acknowledge an exercise. Read the guidance without placing a call. |

Daine II stays in the existing routing regression and out of the council exercise. The authorization exercise covers the specified queues, complaints, attachments and practice handoffs; it is not a proof of all legacy tables. Legacy admin roles retain broader profile access, which must be reviewed before any live pilot. No independently accepted Indang boundaries were available for the demonstration. The public directory does not verify official codes, landmarks, dispatch jurisdiction, contacts, or coverage. Use the brief to distinguish this proof from later municipal sign-off.
