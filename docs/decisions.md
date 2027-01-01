# Decisions log

Choices made by the product owner (Utility section engineer/manager), newest last.
Each entry: date, decision, who decided, notes.

## 2026-10-09: Phase 1 plan approved
- **Decision:** Proceed with Phase 1 (foundation, master data, parameter logging, duty register,
  flags/escalation, downtime & RCA, MTTR/MTBF/availability, basic dashboard) in five steps (1a–1e).
- **Stack:** Next.js (App Router, TypeScript, Tailwind) on Vercel; Supabase (Postgres, Auth, RLS, pg_cron).
  Email first; WhatsApp behind an interface until Phase 3.
- **Decided by:** owner (plan approval).

## 2026-10-09: Accounts and hosting
- **Supabase:** a new organisation, **"CHI Engineering"** (free plan), so it can serve other engineering sections later.
  Its existing empty project **"Engineering Data Capturing"** (eu-west-1, Ireland) is used as the **test/dev database**.
  The second free project slot is kept for production.
- **Vercel:** Hobby (free) for testing only; company use needs Pro.
- **Connectors** use samtonmajek13@gmail.com until samuel.majekodunmi@chilimited.com is ready. Both addresses are
  bootstrap admins (they become active admins on first sign-in).
- **Decided by:** owner.

## 2026-10-09: Build without stopping
- **Decision:** the owner asked for the whole of Phase 1 to be built without pausing for approval at each step;
  adjustments come after review.
- **Consequences:** where a choice was needed it was made conservatively and is listed below for review.

## 2026-10-09: Choices made during the build (review these)
- **Limits:** where sources conflict, the Equipment Standard sheet's main-block value is used and marked
  "needs review" (Admin → To review).
- **Log day:** 07:00 to 07:00 (Lagos), matching the shifts. Readings at 00:00–06:59 belong to the previous log day.
- **Missing vs late:** a slot is flagged missing 120 min after it is due (`reading_missing_after_min`, Admin → Settings).
- **Monitoring:** only registers switched on under Admin → Registers raise missing-reading flags, so flags start
  only when a register is actually in use.
- **New accounts:** people use "Request access" on the sign-in page; the account stays inactive (no plant data)
  until an admin sets the role and activates it.
- **Charts:** drawn without an extra chart library, to keep pages light on slow networks.
- **Email:** escalations and digests are queued, not sent, until the owner approves a provider (plant data would go
  to that provider). The sender is ready for Resend; M365 SMTP can be added.
- **Demo data:** generated in the test database and flagged `is_demo`; users cannot create demo rows.

## 2026-10-10: Preventive maintenance (Phase 2 started without waiting, per the owner's instruction)
- PM tasks come from `seed_data/pm_task_library.csv` (277 rows, CHIENGUTRG08), mapped to equipment through the PM names.
  10 names stay unmapped for the owner (boreholes, degassers by borehole, flowmeters, pressure gauges, relief valves,
  steam traps, distribution line, "General").
- Periods: daily = log day (07:00–07:00); weeks start Sunday (as the paper log); months, quarters, half-years, years by calendar.
- Codes as on paper: Done OK (√), Not done (--), Done not OK (X). "Not done" and "Done not OK" need a note;
  "Done not OK" opens a follow-up flag.
- Adherence = PMs carried out (√ or X) ÷ PMs due, for periods that have ended; "--" and blanks count as missed.
- Missed-PM flags start only from the date set in Admin → Settings → `pm_monitor_from` (off until go-live).
- Running-hours services (2,000 / 4,000 / 8,000 / 16,000 h) are shown on the task; automatic triggering from compressor
  running-hour readings is a later step.

## 2026-10-10: AMC tracker and cleaning roster
- AMC: the 4 contracts from the AMC sheet are loaded. Engineers plan visit months by tapping the month; a planned month
  that ends with no visit shows "Past due" and raises a flag. AMC completion % = planned visits done ÷ planned visits
  whose month has ended. Visits record date, vendor engineer, findings, recommendations and optional cost (NGN).
- Cleaning: Monday–Friday each cover one zone (as on the roster), 3 activities each, Done / Not done (reason required).
  A shift/section manager signs off the week, which locks it. Compliance % = Done ÷ (5 zones × 3 activities × weeks).
- 2026-10-10: the owner gave standing permission for all necessary tasks. Connector actions are allowed in
  `.claude/settings.json`. The Supabase connector still holds statements that delete rows until approved in its own
  prompt, so the two "clear demo data" functions must be pasted into the SQL Editor by the owner.

## 2026-10-12: Water quality, calibration, and "snap the HMI"
- Water quality: the CHICQARG24 plan is loaded (112 tests at 18 sampling points). Rule: outside the specification =
  "out of spec" (flag, comment required); inside but at/above the alert limit = "alert"; "< 100" means 100 is out of spec.
  21 tests have no or unclear limits and are marked "to be confirmed".
- Calibration: no instrument list was supplied, so 6 DEMO instruments show how it works. Next due = last calibration +
  interval; a flag is raised 30 days before (Admin → Settings → calibration_warn_days) and when overdue.
- Snap the HMI (owner request): the operator photographs the equipment screen; text is read **on the phone**
  (Tesseract.js, engine and English model served by the app itself — the photo is never sent to an outside AI service).
  Numbers are matched to the form's fields by label words, HMI abbreviations, unit and plausible range; matched boxes are
  highlighted "from photo — check" and the operator confirms before saving. Unclear numbers are left blank rather than
  guessed. Each reading records entry_method (manual/photo) and the photo is kept in the private "hmi-photos" bucket
  as evidence.
- Option for later (needs owner approval and costs per photo): a cloud vision AI would read difficult screens
  (seven-segment displays, glare) more reliably. It would mean sending plant photos to that provider.

## 2026-10-12: Reading slot timing and flags (owner request)
- **Missing:** a slot is flagged when nothing has been recorded **60 minutes after its time** (owner: "flagged after 1 hr").
  Setting: Admin → Settings → `reading_missing_after_min`.
- **Early entry:** each slot **opens 15 minutes before its time** (to allow for the walking round). A reading entered before the slot
  opens is saved but **flagged as an early entry** (owner: "recorded before time … should be flagged"), with who entered it and how
  many minutes early. The entry screen warns first. More than a day ahead is refused (wrong date). Setting: `reading_early_window_min`.
  Shift slots open at the start of the shift; daily slots at 07:00 of the log day.
- **Applies to every Utility 1 and 2 register** (all switched on; one can be switched off under Admin → Registers if not in use).
- **Each machine counts:** on registers that cover several machines (e.g. air compressors 2–12), every machine must be recorded;
  the flag lists the machines still missing and closes itself when the last one is entered.
- **Machines that are down are not expected:** a machine with an open downtime event at the slot time (breakdown, planned
  maintenance, idle/standby) is skipped, so operators log "standby" once in Downtime instead of getting flags every hour.
- **The reading time comes from the slot, not the phone**, and lateness/earliness are measured with the server clock.
- **Go-live cut-off:** flags start from `reading_monitor_from` (set when this was switched on), so past days are not flooded.
- Escalation e-mails list at most 30 items, then "…and N more".

## 2026-10-24/27: Owner's 14-item list, staff list, training needs
- **Downtime follow-up:** each event gets a timeline of *Containment* (temporary fix), *Further action requested*
  (needs who + target date; flagged when overdue) and *Completely resolved* (engineers/managers only, needs the end time).
- **Attended by:** tick any number of sections (six from the template plus Mechanical, Production, QA, Projects, HSE,
  Facilities/Civil) and type any other; stored as "A; B; Other: X".
- **Equipment state:** Available / Standby / Unavailable, with a reason (PM, Breakdown, CBM, External supply, Awaiting
  spares, Awaiting vendor, Low demand, Other). Logging an open downtime event sets it automatically and entering the
  end time sets it back to Available. Standby/unavailable machines raise no "missing reading" flags. New downtime type
  "Condition-Based Maintenance (CBM)".
- **Equipment list:** /equipment shows every asset with PM code, PM schedule (frequency + S/N on CHIENGUTRG08),
  make/model/capacity/specs; CSV download. PM codes and specs are typed in by the section manager (none were in the files).
- **Running hours:** 44 service intervals (2000/4000/8000/16000 h for compressors 2–12) from the PM library. Flag
  200 h before due (configurable per interval). Tracking starts once the last service hours are entered; a bigger service
  resets the smaller ones.
- **Evidence:** photos and documents (PDF, Word, Excel, PowerPoint, ≤10 MB; photos shrunk to 1600 px) in the private
  "evidence" bucket, on downtime, follow-ups, PM affirmations, training and equipment.
- **PM affirmation:** an engineer/manager signs off each frequency × area × period; counts are frozen; gaps need a note.
  Printable PM report with adherence, affirmations and every exception.
- **Staff:** the 15 people in Utility_Staff_List.xlsx are loaded (staff ID, band). An admin adds an email + role on
  Admin → Staff; when that person taps "Request access" with that email, the account is active immediately with that role.
  Names differ between files (e.g. Adeogun *Adewale* vs *Sulaimon*, Rotimi *Oluwaseun* vs *Isaac*, Enaebule vs Enabulele):
  matched by staff ID; the staff list spelling is used.
- **Training:** the FY2026 Training Needs (15 people, 11 courses, ETL Nigeria Limited, Nov–Dec 2026) are loaded.
  Engineers/managers tick Done (with date) or Not attended / Postponed / Cancelled (with a note), and attach certificates.
  A flag is raised 2 days after a planned end date that is not ticked.
- **Access control:** reading any plant data now requires an *active* account (before, a pending sign-up could read).
  Admin → Access shows the role/permission matrix, enforced in the database.

## 2026-10-27: Outage plan (app/internet down) and documents
- **Outage plan** (/outage, printable): check → tell on-duty engineer → declare outage → log on blank paper sheets
  (printed from each register) → phone critical values → end outage → back-enter within 24 h (setting
  `outage_backfill_hours`) ticking "Entered from a paper sheet" → photo of sheets attached to the outage.
- While an outage is open and for 24 h after it ends, no missing-reading flags are raised; after that, empty slots
  flag as usual. Paper readings are marked `entry_method = paper` and linked to the outage for compliance reports.
- Values typed on a phone are kept on that phone until saved, so a dropped connection loses nothing.
- **Documents (item 9):** files are stored against the equipment or instrument record with a document type
  (manual, datasheet, drawing, certificate, calibration certificate, PM checklist, service/test report). Figures are
  not read out of the files automatically (owner's choice).

## 2026-10-27: Utility consumption (7A.M Daily Utility Consumption Report)
- 93 meters from the template's sheets: 7 A.M. report (boiler gas/steam totalisers and diesel/gas hours, VAM hours and
  gas, Trane and compressor hours), water flowmeters (WTP, backwash, recovery, lines 1–10), energy meters (kWh),
  boreholes, condensate. Read once a day at 07:00; daily use = today − previous reading.
- A reading lower than the previous one is refused unless "meter reset/replaced" is ticked with a comment; a missed day
  is carried by the next reading (so monthly totals stay right). Condensate and boiler 4 kg/h are recorded as read.
- Monthly report: daily use per meter, totals, gas per steam (boilers 1, 2, 4) and lines ÷ WTP output; CSV.
- The template's handover sheet (running / standby / maintenance per equipment group) is covered by the equipment
  state toggle; a printable handover summary can be generated from it.
- To confirm with the owner: condensate unit; which compressor "Atlas Comp." is; whether compressor figures on the
  7 A.M. sheet are hours (assumed) or kWh; production and air-flow sources for kWh/m³ air, kWh/TR, water per unit product.

## 2026-10-27: Individual Engineer KPI Tracker
- The 11 KPIs and targets from Individual_Engineer_KPI_Tracker_FY2026.xlsx. Scorecard as "My Performance":
  months, quarter and YTD, ✅/❌ against target.
- **Calculated by the app** (no typing): PM completion (PM periods ending in the month in my areas carried out ÷ due),
  AMC completion (visits ÷ planned), availability on my shifts (equipment-hours − unplanned breakdown hours), and
  CW temperature / water quality / dew point compliance (readings in spec on my checked-in shifts).
  "My shift" = the shifts the engineer checked in for on the On duty page.
- **Weekly log** (as the Weekly Log sheet): GEMBA, unsafe acts, near misses, permits / non-routine jobs, leakages
  (closed within 24 h), THERMAX callouts. Entered by the engineer for themself, or by a manager.
- Quarter/YTD figures add up the counts behind each month (not an average of percentages).
- Owner confirmed (2026-10-28): "CW temp" = **cooling water** temperature (VAM cooling water inlet 30–34 °C /
  outlet 32–36 °C); PM and AMC by area is fine; **leakage comes automatically from the registers' Leak / No Leak checks**:
  one leak per first "Leak" answer on a check and machine, closed when "No Leak" is recorded within 24 h, counted for
  the engineer on duty when it was first recorded. The weekly log no longer asks for leakages.

## 2026-11-03: Handover report, consumption DEMO data, presentation generator, security patch
- **Handover report** (/duty/handover, printable): the consumption report's handover sheet, filled in from the app:
  running / standby / maintenance per equipment group (equipment state), fuel use from the 07:00 report, latest tank
  levels, open downtime and flags, engineers on duty and their handover notes, sign-off lines.
- **Consumption DEMO**: 45 days of 07:00 readings for all 93 meters (labelled DEMO) so the screens can be reviewed.
- **Presentation generator** (/reports): templates Weekly utility review, Monthly management report, Downtime & RCA,
  PM & AMC compliance, Energy & consumption, Engineer performance, or a custom tick-list of 10 sections; scope by dates
  and area; commentary per slide. Output .pptx (PptxGenJS): logo, data period and "generated at" on every slide, a
  source line per slide, editable native charts, DEMO warning when demo data is included. Built from live data as the
  signed-in user (access rules apply). The look is in one file (src/lib/deck/theme.ts) so the corporate template can be
  swapped in. PDF: save from PowerPoint for now. Saved custom templates and scheduled (e-mailed) decks: next.
- **Security**: Next.js 15.5.27 → 15.5.28 (fixes a critical image-optimisation remote-code-execution advisory); zod
  updated. Remaining: a moderate Next.js advisory that needs the v16 major upgrade (planned separately), and an
  image-size advisory inside PptxGenJS that only affects crafted image files (the decks only embed our own logo).

## 2026-11-03: Saved and scheduled decks, Inbox
- Reports → "Save these sections as a template": name, rolling period (last week Mon–Sun, last 7 days, last month,
  month to date, last 30 days), area, visible to everyone or private. Engineers and managers can schedule it weekly
  (day + hour) or monthly (day 1–28 + hour), Lagos time, to chosen people.
- At that hour each recipient gets an Inbox message (and a queued e-mail) containing only the report name and a link;
  the deck is built from live data, with the recipient's own access, when they open the link. No plant figures go
  into messages, so switching on e-mail later does not send plant data to the e-mail provider beyond the subject line.
- New Inbox page (header shows unread count): scheduled reports, escalations and digests; "mark as read".

## 2026-11-03: Logger import (phase 3 item, started early)
- Admin → Loggers: create a logger and issue its key (shown once; only a hash is stored; issuing again replaces it).
- Devices POST to /api/logger/readings with "Authorization: Bearer <key>": rows {asset_code, parameter, value,
  timestamp} or {meter_code, value, timestamp}, up to 5000 per request. Engineers can upload the same data as CSV.
- Every value is kept in logger_data. A value within 15 min of a register slot fills that slot (if empty), tagged to the
  logger, not late/early, judged against the standard; an out-of-spec value gets an automatic note so the engineer adds
  the action. A meter value between 06:45 and 07:15 becomes that day's 07:00 reading (normal checks apply).
- Unknown equipment / parameters / meters, bad or future timestamps are rejected with a reason in the reply.
- To do with the owner: which devices exist (energy meters, flowmeters, SCADA/THERMAX) and how they export.

## 2026-11-03: QR labels; dev-tool security update
- Equipment → QR labels: printable sheet (filter by area / category), one label per machine with logo, code, name and a
  QR code that opens the machine's page (state, running hours, PM, photos, downtime). Plus a control-room label per
  area that opens On duty for check-in. Signed-out phones go to sign-in, then straight to the scanned page.
  The QR points at the address the sheet was printed from, so print the final sheets from the live (production) address.
- Proof-of-presence check-in (rotating code that only works in the control room) is not built yet.
- Vitest 3 → 5 and @types/node 20 → 22 (test tools only) to clear two critical advisories.

## 2026-11-05: New look; proof-of-presence check-in
- Layout: grouped navigation (Overview, Operations, Maintenance, Quality, People, Reports & data, Admin) as a sidebar on
  computers and a full "Menu" sheet on phones — no sideways scrolling. Page tabs are pills that wrap. One style for
  page titles, cards, buttons and data tables (src/app/globals.css: tab, page-title, data-table, table-wrap…).
- Control-room check-in codes (Equipment → QR labels, admin / section manager): a secret code per control room printed
  as a QR label. Scanning it during the shift checks the person in (if needed) and marks the session "✓ in control room"
  on On duty. Issuing new codes invalidates old printouts. Only a hash is stored. Sign-in keeps the scanned link.
- Next.js 16 upgrade (owner asked, 2026-11-06): Next 16 + React 19; middleware renamed to src/proxy.ts; ESLint flat config.
- Handover (owner: "not detailed as in the template, no checklist"): own Handover tab. The report follows the
  UTILITY HANDOVER REPORT sheet — per group (compressors, dryer, chiller, cooling tower, boiler, fire hydrant, borehole,
  degasser) running / standby / maintenance-faults, fuel usage, water treatment plant (pumps, pH, raw/treated levels),
  caustic mixing, footnote — pre-filled from the app, plus a checklist (Admin → Settings "handover_checklist") where
  every item is Yes / No / N/A and "No" needs a note. Submitting checks the engineer out. The incoming engineer
  acknowledges it and a manager signs it off. Printable with the logo.
- Area patrols (owner's idea, 2026-11-06): patrol points (e.g. remote borehole field) each get a QR label with a secret
  code (Patrols → "Issue code & label"; only a hash is stored, a new label invalidates the old one). The operator or
  engineer scans it on site, answers the point's checks (OK / Issue, a note required for an issue, optional photo);
  that proves the visit. Each point needs N rounds per shift; a missed round is flagged 30 min after the shift ends,
  and an issue raises a flag immediately.
- OEE confirmed by the owner: Availability × Performance × Quality (OEE page under Overview).
  Availability = (scheduled − unplanned downtime) ÷ scheduled; Performance = output-meter total ÷ (rated output ×
  running hours), capped at 100 %; Quality = readings in spec ÷ readings judged. Blank until all three exist —
  rated outputs must be entered under Admin → Equipment (none are in the source files).
- Presentation layout: keep the app's own deck layout until the corporate template arrives (owner, 2026-11-06).
- Live address: the Vercel production link (*.vercel.app) is acceptable as the live address; custom domain optional.
- 7 A.M. consumption sheet (owner, 2026-11-06): condensate flow is kg/h; "ATLAS COMP." is an Atlas Copco air
  compressor (added as CMP-AC1, unconfirmed — number, area and model to confirm); the compressor figures on that sheet
  are kWh readings (meters C2–C9-KWH, CATLAS-KWH). Electricity totals use only the Energy sheet meters so compressors
  are not counted twice. No air flow meters yet, so kWh per m³ of air waits until they are installed.
- Shift handover for the team (owner, 2026-11-12): equipment on the handover is ticked per machine (Running / Standby /
  Maint.-fault, pre-ticked from the app; a group with no listed equipment, e.g. fire hydrant, gets one tick row), with a
  fault-details box per group. One handover per shift covering everyone on duty and all their areas: anyone on the shift
  writes it; team-mates add notes to it and check out "covered by the shift handover". Anyone on duty in the next shift
  acknowledges it (every acknowledgement is recorded); people checked in see a "Read & acknowledge" prompt on On duty and
  Handover. Flags: no handover 30 min after a shift ended; not acknowledged 1 h into the next shift.
- Equipment list corrections (owner, 2026-11-12): BLR-06 = BLR-03 (2 t/h) and BLR-07 = BLR-04 (3.5 t/h waste heat),
  both Utility 2; IR MH75 (CMP-13) = CMP-11, CMP-11 and CMP-12 in Utility 2; Atlas Copco compressor = CMP-10
  ("Air Compressor 10 - Oil-free (Atlas Copco)"); DRY-09/10 Utility 2 Ingersoll Rand; DRY-04/05/08 Atlas Copco; Carrier
  chiller Utility 1; VAM Chiller 4 Utility 2. Removed: DRY-11, DRY-12, VAM Chiller (Utility 2) (merged into CHV-04),
  Nitrogen Generators 1-2 (Utility 2), Borehole 3 (decommissioned). Added for Utility 2: air receiver tanks and softener
  plant (PM copied from Utility 1), and the five distribution systems. Nothing is deleted: duplicates are merged and
  retired, removed items are retired, and register lists switch a machine off instead of deleting the link.
  Names in title case (e.g. "Utility 1 General Plant", "Boiler 1 (Loos)", "Trane Chiller 1", section titles).
- Handover water treatment plant (owner, 2026-11-12): "No. of raw water pumps running", "No. of treated water pumps
  running", "pH – raw water", "pH – treated water".
- Passwords: "Forgot password?" on the sign-in page emails a reset link (needs the live address set in Supabase and a
  proper email sender: Supabase's built-in email only reaches members of the Supabase organisation). Until then an admin
  can set a temporary password (Admin → Users); only the hash is stored and the action is audited. Everyone can change
  their password from the menu ("Change password").
- Tables: one table style across the app (header alignment follows the column: numbers right, ticks centred; tables in
  cards line up with the card heading). Lists with expandable rows (Calibration, Jobs & POs) use aligned columns;
  Downtime and RCA are tables.
- Menu names (owner, 2026-11-12): Preventive Maintenance, Annual Maintenance Contract, Job Orders & POs, Cleaning Schedule,
  Downtime Log & Analysis, RCA Log & Analysis, Utility Consumption, Water Quality, Instrument Calibration, Equipment
  Registers, Equipment Inventory (page titles match).
- Downtime rework (owner approved, 2026-11-12):
  - Types: Unplanned Breakdown, Condition-Based Maintenance (CBM), Planned Maintenance, External Supply Failure.
    Idle / Standby is not downtime (equipment status covers it); old events keep their type and are ignored by KPIs.
  - Availability (and OEE) = (scheduled − planned − lost) ÷ (scheduled − planned). Lost = breakdowns + CBM stops that had
    to happen at once + time planned work ran over its planned duration. Planned work within its plan is taken out of
    scheduled time. External supply failures are reported separately, not charged to the machine. MTTR / MTBF count
    unplanned breakdowns only. (Engineer KPI shift availability counts breakdowns and urgent CBM stops.)
  - RCA: automatic for unplanned breakdowns ≥ 4 h or 3rd repeat of the same failure mode on the machine in 12 months,
    and for the 3rd CBM repeat; never for planned work or external supply failures. A draft RCA is created at once and
    assigned to the engineer on duty in that area (target date + 14 days, setting rca_target_days).
  - Cause tree (seed_data/downtime_causes.json, scripts/build_downtime_causes.py, 253 causes): downtime type → failure
    category → failure mode → suggested issue descriptions, with machine-specific causes for 15 equipment types plus
    causes for every machine. The form shows only the causes that fit the chosen machine and the previous step; issue
    description can be picked or typed. Editable in Admin → Downtime causes.
- PM results renamed (owner, 2026-11-12): √ "Completed – no issue found", X "Completed – issue found" (opens a follow-up),
  P "Pending" (new; must give the date it will be done by; flagged when that date passes; finished later with the final
  result, the pending entry kept), -- "Skipped" (reason required). Only √ and X count as carried out.
- Handover water levels are entered and shown as % (owner, 2026-11-12).
- PM verification (owner chose 1, 3, 4 + photos for critical equipment, 2026-11-12):
  machine scan labels with a secret code (Equipment → QR labels; issuing again invalidates old labels): once a machine
  has a code, its monthly-and-longer PMs can only be completed after scanning its label (valid 12 h, setting); weekly
  random spot-checks (3 per area) of "Completed – no issue found" PMs, checked on site by another engineer — "Not
  satisfactory" reopens the PM; "Breakdown soon after PM" flag (within 7 days); photo required (flag after 24 h) for
  monthly-and-longer PMs on criticality A equipment. All thresholds in Admin → Settings.
- Cleaning Schedule: photo evidence per cleaned zone; the manager's sign-off needs a comment if any cleaned zone has no photo.
- Water Quality plan (owner, 2026-11-12): treated water keeps only "Water from utility"; "Utilities – ETP" removed
  (both inactive, results kept); "Borehole 1, 2, 4, 5, 6, 7" (Borehole 3 decommissioned); "Lithium Bromide" spelling.
  Owner will adjust the parameters.
- AMC: managers edit contracts and can end one (no more flags, open flags closed, history kept, can be brought back).
- Audit trail viewer: Admin → Audit trail lists every create / change / void by anyone (who, when, old → new, reason).
- Casing (owner, 2026-11-12): page and section headings and Admin tabs in Title Case; PM equipment names from the paper
  log shown in normal casing (stored text unchanged); AMC names and vendors converted from capitals; Water Quality
  categories and points in Title Case. Water points renamed: "Raw Water – Water from Raw Water Storage Tank",
  "Treated Water – Water to Distribution Header".
- Admin can now maintain (2026-11-12): equipment (add; edit category, make, model, capacity, location; retire via
  status), register machine lists (add / take off, audited), PM task library (edit, add, retire), pick lists (add, hide,
  reorder; values used by the app's logic are locked; used values are never renamed), cleaning zones and activities
  (edit, add, retire), instruments (retire with reason). Utility 2 has never had nitrogen generators (its log stays off).
- Utility Consumption restructure (owner, 2026-11-12): tabs Compressed Air Flowmeters (Compressors 2–12 + Central Air
  Headers 1–3), Steam Flowmeters (Boilers 1–5 + VAM 1, which is steam-fired), Gas and Diesel Flowmeters (Boilers 1, 2, 3, 5
  and VAM 2, 3 — not Boiler 4, VAM 1, VAM 4), Energy Meters, Water, Boreholes, Condensate, Running Hours (renamed from
  "7 A.M."; only VAM 2/3 gas hours, which no register records). The 7 A.M. sheet's "Boiler 4" is Boiler 5. Switched off
  (readings kept): VAM 1 gas, compressor kWh duplicates (on Energy Meters), Trane/VAM/boiler hours (in the registers).
  New KPI: compressed air kWh per m³.
- VAM gas running hours are a reading on the Utility 1 VAM register (Shift Checks), so the Running Hours consumption tab
  is gone. Steam flowmeters are read in kg and reported in tonnes (kg ÷ 1000); OEE converts kg to t for t/h ratings.
  VAM 4 energy meter and steam flowmeter added switched off (planned) — switch on in Admin → Meters when installed.
  Two central diesel flowmeters added. Admin → Meters: rename, set unit, switch on/off, add meters.
- Meter readings in one place (owner, 2026-11-12): register totalisers switched off (Boiler and VAM "Gas Flowmeter
  Reading", Nitrogen "Total flow"); entered on Utility Consumption (new Nitrogen Flowmeters tab, N2G 1–4).
- Menu: "Area Patrols".
- Removal rule (owner, 2026-11-12): equipment that never existed is removed completely; equipment that existed and was
  decommissioned (e.g. Borehole 3) is retired. Removed: N2G-U2-01/02, DRY-11, DRY-12 and the duplicate entries BLR-06,
  BLR-07, CMP-13, CMP-AC1, CHV-U2, plus the Utility 2 Nitrogen Generator log. Deletion stays blocked everywhere else;
  the admin-only removal refuses anything with real records and writes every removed row to the audit trail.

## Open questions (awaiting owner)
- Conflicting equipment standards (14 items: see the Phase 1 plan, section 2A). Until answered,
  the Equipment Standard sheet's main-block value is loaded and marked `needs_review`.
- Equipment list reconciliation (Boiler 4 / waste-heat boiler, compressors 1 & 10, dryer 11,
  Clivet/Carrier/nitrogen counts, Utility 1 vs 2 split, asset code scheme).
- Register document numbers (keep as printed or correct), night-hour slots, late vs missing threshold.
- Email sender (M365 SMTP vs Resend), IT approval for cloud hosting, Supabase region.

## 2026-11-12 — Demo data cleared before go-live
- Owner asked to clear the DEMO data; the team will be added by the owner (Admin → Staff).
- `clear_demo_data_all()` removed only rows marked DEMO, plus flags/follow-ups/spot-checks that existed only because of them
  (each removal written to the audit trail). Removed: 19,074 readings, 4,278 meter readings, 1,038 PM records, 648 water results,
  95 flags, 8 downtime events, 3 RCAs, 6 instruments (and their calibrations), cleaning/AMC/duty demo rows.
- The 5 demo logins (`*.demo@chi-utility.test`) were deactivated, not deleted.

## 2026-11-13 — Hosting plan, registers, AMC planning
- Hosting: stay on the free Vercel and Supabase plans for now.
- Supabase Auth URL settings and "Confirm email" off: done by the owner. Criticality A marking: in progress (owner).
- Trane Chiller 3 (CHT-03) is logged on the Trane Chiller Log Report (CHIENGUTRG07) with Trane Chillers 1, 2, 4 and 5.
- Degasser 3 added to the Utility 1 General Log Report next to the other degassers ("Degasser 3 Blower Operation", per shift).
- Carrier chiller: the owner will create its register (Admin → Equipment Registers).
- CMP-12 confirmed on the Utility 2 IR MH75 Air Compressor Log Report together with CMP-11 (already set up).
- AMC: the section manager/admin can tick a contract's planned months for any year in one save
  (Annual Maintenance Contract → Edit Contracts, Planned Months or End a Contract). Months with a recorded visit are kept.

## 2026-11-13 — Editable access rights (Admin → Access)
- The admin can change each role's rights and menu screens on Admin → Access (pick a role, tick, save).
- Rights are five groups: Enter records, Engineer tasks, Shift manager tasks, Section manager tasks, Admin tasks.
  They are enforced by the database (`role_capabilities`; every `has_role` permission rule reads it), not just by the menus.
- Defaults are exactly the previous fixed rules. The Admin role always keeps every right and the Admin screen (no lock-out).
- Hiding a screen removes it from the menu; what a person can change is controlled by the rights groups.
- Every change is in the Audit Trail.

## 2026-11-13 — Office-hours staff (Mon–Fri 08:00–17:00)
- Some users are not on shifts: e.g. the Engineering Manager (viewer) and the maintenance team.
- Each person has a work pattern: shift worker (day/night) or office hours. Set on Admin → Staff (before sign-up) or
  Admin → Users; the Excel import accepts "office" (or "8-5") in the shift column.
- Office-hours people are not expected to check in to a shift (they can still check in when covering one), do not write
  shift handovers, and are listed on the On Duty page as the Office Hours Team.
- Alerts per person: "Maintenance alerts" = PM, follow-up, AMC, calibration, open downtime and RCA flags in their areas,
  e-mailed in batches during office hours, each flag once; "Daily digest" = the 07:00 compliance summary (section
  managers always get it). Office hours are settings `office_start_hour` (8) and `office_end_hour` (17).
- E-mail sending still needs the email provider (pending owner choice).

## 2026-11-13 — Maintenance KPIs: PM completion and follow-ups
- PM Task Completion % (already on the tracker) is measured on the person's areas, so it works for office-hours staff.
- New KPI "Follow-ups Closed on Time %" (target ≥90%, Maintenance): follow-ups due in the month in my areas closed by their
  due date ÷ follow-ups due. Follow-ups = downtime further actions (due = target date; closed when marked complete or the
  event is resolved) and PM tasks done with an issue (X) (due 7 days after recording, setting `pm_followup_days`;
  closed when the PM issue flag is resolved). Worked example in `supabase/tests/99s_followup_kpi_test.sql` (1 of 2 = 50%).
- The KPI page lists open follow-ups (count, overdue) for the person's areas, with links.
- For office-hours staff, shift-based KPIs (availability on my shift, CW temp, water quality, dew point, leakage) show
  "Not applicable".

## 2026-11-13 — Dashboard: maintenance KPIs and charts
- Dashboard → Maintenance KPIs now also shows PM completion, follow-ups on time, open and overdue follow-ups for the
  selected period (7/30/90 days) and area, using `maintenance_kpis()` (same rules as the Engineer KPI tracker).
- Charts (plain SVG, no chart library): PM completion & follow-ups by month (last 6 months, one 0–100% axis),
  unplanned downtime per week (columns, zero weeks shown), lost hours by equipment, and equipment status by category.
  Every chart has a hover tooltip and a "Show as table" view; series colours pass the colour-blind/contrast check.

## 2026-11-13 — PM go-live date: 1 December 2026
- Setting `pm_monitor_from` = 2026-12-01 (live database). PM completion % (dashboard, Engineer KPIs, reports) counts only
  PM periods starting on or after this date, and missed-PM flags start from it too. Change it in Admin → Settings.

## 2026-11-14 — Running-hours PM cross-check
- Compressor services are due by calendar (PM schedule) or by running hours, whichever comes first.
- A running-hours PM task recorded done (√ or X) also records the service at the machine's last counter reading,
  restarting its hours clock (bigger services restart smaller ones).
- New flag kind `hours_check`: last service unknown; counter went down or rose faster than the clock; hours not logged
  for 7+ days (setting `hours_stale_days`); a service entered at more hours than the counter showed.
- Screen: Preventive Maintenance → Running-hours cross-check (/pm/hours): counter, status per service, quick entry of
  last services (baselines). Worked example: `supabase/tests/99t2_hours_crosscheck_test.sql`.

## 2026-12-08 — Component QR checks with live before/after photos
- Problem: strainers/filters ticked as cleaned on the PM log without being cleaned.
- Maintenance points = components of a machine (seeded from the PM library: strainers, filters, traps, screens,
  elements, filter bags; 102 points on 41 machines). Admin → Maintenance Points to rename, switch off, add, link to PM tasks.
  Jobs not tied to a machine in the PM library (general "Clean the air filters", steam traps, borehole strainer) were
  not created: add them once the machine is chosen.
- Each point gets its own secret QR label (Equipment → Labels → Component labels; shift manager or above issues them).
- Scanning opens a 60-minute check for that person. The app offers only the live camera (no gallery): BEFORE photo,
  AFTER photo (at least 2 min later, must differ from BEFORE), result √/X. Each photo is stamped with step, machine,
  component, person, Lagos time and check number; photos with camera metadata (saved/gallery files) are refused;
  exact or near copies (dHash within 6 of 64 bits) of any earlier photo of the same machine are refused and flagged
  (flag kind photo_reuse). Settings: point_session_minutes, point_min_minutes, point_photo_match_bits.
- A PM task linked to a labelled point cannot be ticked √/X until the point has a check in that PM period
  (owner chose "block the tick"). Points without a label do not block, so PMs keep working while labels go up.
- Limits (told to the owner): a determined person could photograph a picture shown on another screen; the stamp,
  near-copy detection, the 2-minute rule, spot-checks and the photo review on the machine page make this hard to hide.

## 2026-12-08 — HMI photo reading tested on 18 site photos
- Owner sent 18 HMI photos (VAM chiller TAC S2 E4 XN/2137, Trane Adaptive Control, Ingersoll Rand compressor,
  Weishaupt boiler, Mizami/Weishaupt boiler with steam flow, WTP Siemens panel). Photos not stored in the repo.
- Scored against 94 values read by eye: the existing on-phone OCR read 11%. Glare, reflections on the glass and LCD
  fonts defeat Tesseract. Best single method found: local (adaptive) threshold at 2400 px (≈23%); both methods
  combined: 30%. The app now runs both and combines them. The operator still confirms every value.
- A reliable reading (>90%) would need a vision AI service: plant photos would leave the company systems and there is
  a per-photo cost, so it needs the owner's OK (and IT approval) before anything is built.

## 2026-12-12 — HMI readings stay manual (no vision AI for now)
- Owner chose manual entry of HMI values for now: the vision AI option has a monthly bill (estimated ~$4–$500/month
  depending on model and volume) and needs IT approval. The on-phone reader (30% on site photos) stays as a helper;
  the HMI photo is still saved as evidence. Revisit when IT is involved.

## 2026-12-25 — New look, location check-in, meetings, PM assignment and ad-hoc tasks
- **Design:** modelled on the company's SAFECHI app (dark sidebar with icons, light/dark switch). Brand colour deep teal
  (#0f766e: treated water, cooling, steam), amber accent (energy), Chivita red kept for alerts/critical. Dark theme remaps
  the whole palette (screen only; printouts stay light). The theme follows the phone/computer setting until switched;
  the choice is remembered per device. White logo used on the dark sidebar and in dark mode.
- **On-duty QR at site locations:** a printed QR can be photographed and scanned elsewhere, so each scan records server
  time and the phone's GPS position/accuracy; scans outside the radius, without GPS or with poor accuracy are recorded
  and flagged ("Check-in scan doubtful"); shift workers who check in without a good site scan within 60 min are flagged.
  Codes can be reissued. Limit: fake-GPS apps. Office-hours staff: the scan is their attendance (no shift check-in).
- **Meetings:** templates (title, frequency, venue, time, chair, standing agenda, members); "Start" copies them into a
  meeting; attendance present/apology/absent + guests; minutes draft → finalised (locked; reopen needs a reason);
  action plan with responsible (registered user), date of closure, priority, status, closure note; Inbox notice on
  assignment; overdue actions flagged; action tracker (everyone / mine).
- **PM assignment:** managers assign PM tasks to registered users; only the assignee can record an assigned task
  (reassign to let someone else); Inbox notice; "My tasks" view. Unassigned tasks work as before.
- **Ad-hoc tasks:** engineers and above create one-off tasks (equipment, details, priority, assignee, due date); only the
  assignee completes them (√ / X with note, photos optional); reassign/new date/cancel with reason; overdue flagged
  (urgent/high = critical); included in office-hours maintenance alerts.

## 2026-12-26 — QR-only check-in, flexible report periods, complete handovers, pH photo OCR, capitalisation

- **Check-in is by QR scan only.** The "I'm on duty" button is gone. Shift staff scan a check-in location label, which opens their duty session.
  Office-hours staff (work pattern "office", Mon–Fri 08:00–17:00) scan on arrival and again on leaving. Scans in between confirm presence. No duty session is opened for them.
  An arrival not scanned within 30 min of office start (setting `office_scan_grace_min`) raises an info flag.
  Emergency fallback: an admin can set `duty_manual_checkin = 1` to bring the button back, e.g. if labels are damaged.
- **Attendance report:** Duty → Check-In Locations & Attendance. It shows days present, late arrivals and doubtful scans per person, for any period, with a CSV download.
- **Report periods:** one shared picker for the dashboard, OEE, trends, PM report, downtime, flags (closed), RCA, handovers, meetings, attendance and saved decks.
  It offers Today, Yesterday, This/Last Week, last 7/30/90 days, This/Last Month, This/Last Quarter, This/Last Year, last 12 months, or custom dates (up to 3 years).
- **Handover must be complete before submitting:**
  - every machine has a status;
  - fault details are given when a machine is on fault;
  - Running/Standby/Faults are filled ("None" is allowed);
  - fuel, caustic, pump counts and water levels are filled;
  - both pH values are given, each with a photo.
  These checks run in the app and again in the database.
- **pH by camera:** the on-duty person photographs each pH meter with the live camera; gallery photos are refused. The phone reads the number (OCR on the device, nothing is sent outside) and locks it. If it can't be read, the person types it and the photo stays with the handover as the reference. Reused photos are refused. Photos show on the handover page.
- **Capitalisation:** headings, buttons, tabs, table headers, labels and status names use Title Case. Units and codes are kept as written (pH, kWh, m³, PM, RCA, QR).
- Dashboard open-flag count is now exact. It was capped at 1,000 by the database's row limit.

## 2026-12-26 — "I'm On Duty" opens the camera; plain check-in until labels are up

- The On Duty page has an **"I'm On Duty"** button. Tapping it opens the live camera and reads the check-in QR label inside the app; the phone decodes it, with no outside service. It only follows this app's own check-in links.
  Office-hours staff who have already arrived see "Scan to Check Out (Leaving)".
- **QR becomes compulsory per area once that area's labels are issued.** Until then the button does a plain check-in, so the team is not locked out before labels are printed. This is enforced in the database.
  The admin emergency setting `duty_manual_checkin` still overrides this, e.g. if labels are damaged.

## 2026-12-29 — Rotation between shift work and office hours

- Staff rotate between shift work and office hours. Each person has a **usual pattern** (Admin → Users / Staff).
  Managers (shift manager and above) schedule **rotations** on On Duty → Work Rotation: a person, shift or office hours, and from/to dates (up to a year).
  Overlapping rotations are refused. Cancelling needs a reason and is kept in the audit trail.
- The pattern in force today follows the schedule automatically, checked every 5 minutes. Check-in scans (arrival/leaving vs shift check-in), attendance flags, office alerts and KPIs use it.
  The attendance report counts office days and shift days separately for rotating staff.

## 2026-12-30 — Pre-approval also applies after sign-up

- Sometimes a person signs up before their email is on the Staff tab; they become an inactive Viewer.
  Linking their Staff row, or setting its pre-approved role, now gives them that role and activates them.
  This only happens for accounts never approved (inactive Viewer). Fixed for Isah Ibrahim (now Engineer, active).

## 2026-12-31 — Pilot safeguards on the free plans (3-month test run)

- Weekly full backup: Admin → Backup & Usage → Download Backup Now saves every record into one compressed file on the
  admin's device (photos not included). Each backup is logged; a "Weekly backup due" flag is raised when the last one
  is older than `backup_interval_days` (7) and closes itself when a backup is taken.
- Usage meter for database (500 MB) and photo storage (1 GB) against the free-plan limits; a flag at `usage_warn_pct`
  (80%) and at each further 10%. Change `plan_db_limit_mb` / `plan_storage_limit_mb` after moving to a paid plan.
- Fix: editing equipment failed with `invalid input value for enum asset_status: "Active"` (the Title Case change had
  altered the stored value of the Status drop-down). Status options now store lowercase codes.

## 2026-12-31 — Shared shift accountability for register readings

- Several people can be on duty in one shift and split the equipment between them. Every reading keeps the name of
  the person who entered it (from their login), but the shift's result counts for everyone on duty in that shift and
  area: all readings recorded = complete for all of them; any reading not recorded = all of them are accountable.
- Unit: one machine at one reading time on a register (as for the missing-reading flags). Day 07:00–19:00, Night 19:00–07:00.
  Not counted: monitoring off, machine down / outage, slot still within its grace time.
- Report: Equipment Registers → Reading Accountability (by person and by shift, with who was on duty, who entered what,
  and what was missing). Each person's KPI page shows "Register Readings on My Shifts · This Month". Not added to the
  11 corporate KPIs.
- Visibility: the Reading Accountability report (including the per-person table) is visible to every signed-in user
  (owner, 2026-12-31: transparency within the team).

## 2027-01-01 — Readings counted from 11 Jan 2027 07:00; test run before that

- `reading_monitor_from` = 2027-01-11 07:00 Lagos. The team can log readings during the test run, but no missing-reading
  flags are raised and the Reading Accountability report counts nothing before that time. Out-of-spec, critical and
  early-entry checks still work during the test run.
- 2,005 open missing-reading flags from the test period were closed in bulk (resolution note records the reason).
- Other flags (PM overdue, patrols, check-ins, handovers, training, AMC) keep running during the test run (owner, 2027-01-01).
