<div align="center">

# Bhraman

**A safety copilot for travellers: it predicts risk before something goes wrong.**

Geofences that change with the time of day, weather, sea state and news. Behaviour detection that notices trouble even when nobody presses SOS. An AI check-call before anyone panics, and a direct line to the nearest police station.

`Node.js · TypeScript · PostgreSQL + PostGIS · Redis/BullMQ · Socket.IO · React PWA · MapLibre + Terra Draw · Twilio · LLM agent`

**87 automated tests passing** · **70 scenario replays on real Oct 2025 – Jul 2026 conditions** · **5 pilot sites**

<img src="docs/screenshots/ui/mobile-alert.jpg" width="210"> <img src="docs/screenshots/ui/command-critical.jpg" width="520"> <img src="docs/screenshots/ui/mobile-home.jpg" width="210">

</div>

---

**Contents**
[1. What we built](#1-what-we-built) · [2. How it works](#2-how-it-works) · [3. Impact](#3-impact) · [4. Tests](#4-tests) · [5. Future scope](#5-future-scope) · [6. Improvements](#6-improvements) · [7. Scalability](#7-scalability) · [8. Government pitching plan](#8-government-pitching-plan) · [9. Run it](#9-run-it)

---

## 1. What we built

*In plain terms (for HR and non-technical readers)*

Most safety apps are a panic button: they only help if the person is able to press it. **Bhraman works out when someone is likely in danger and acts on its own.**

| | |
|---|---|
| 🗺️ **Living danger zones** | An admin draws the permanent danger zones once (deep sea, cliff edges, no-swim stretches). An AI then widens or adds zones around the clock: after sunset, in rain, when waves rise, when an official alert is issued, or when local news reports a drowning or landslide. |
| 🚶 **Notices trouble from behaviour** | Standing still too long near water, a sudden jump from walking to vehicle speed (possible abduction), signal lost at the waterline, a missed "I'll be back by 6:30" check-in, walking in circles, a child drifting away from a parent. |
| 📞 **Calls first, then escalates** | Push alert → AI voice call ("Are you okay?" in English and Hindi) → SMS with a live map link to up to 3 contacts → nearest police station with the last 30 minutes of the person's location → district control room if nobody accepts within 5 minutes. Saying "I'm fine" stops it. |
| 🚓 **Built for authorities** | Each police station gets a live queue of incidents in its area only, with accept, dispatch and resolve. Every step is written to a tamper-proof log that can back an FIR. |
| 🛠️ **Admin control** | Search a place, draw zones on the map, hand it to the AI. Before a known storm, close a zone or widen it for the night, and the AI cannot undo it. |
| 🧪 **Proven on real data** | 70 scenarios at NIT Silchar, Kovalam, Puri, Shillong and Mumbai, each replayed against the real weather and sea conditions of a random date between Oct 2025 and Jul 2026. |

**My role (Dhreety):** architecture, the risk engine, the AI geofencing, the escalation system, the replay test harness, and the full-stack build (API, worker, React apps).

**In numbers**

| Metric | Value |
|---|---|
| Services | 3 (API, worker, web) + 2 shared packages + replay tool |
| Automated tests | 87 (unit + 70 scenario replays), all passing |
| Pilot locations · base zones | 5 · 27 |
| Signals in the risk score | 4 groups: zone, night, weather and sea, 12 behaviour detectors |
| Escalation steps | up to 5, each logged in a hash-linked evidence chain |

---

## 2. How it works

### 2.1 Architecture

```mermaid
flowchart LR
  subgraph Clients
    M[📱 User PWA<br/>GPS, SOS, trips]
    C[🖥️ Command dashboard]
    S[✏️ Zone Studio]
    H[🚓 Authority Hub]
    G[🔗 Guardian link]
  end
  subgraph API[apps/api · Fastify]
    R[REST /v1] --> Q[(BullMQ<br/>evaluate)]
    Q --> E[Evaluator<br/>@bhraman/engine]
    E --> I[Incidents<br/>+ hash chain]
    WS[Socket.IO]
  end
  subgraph Worker[apps/worker]
    ESC[Escalation ladder]
    CK[Check-in timers]
    GF[AI geofence<br/>every 15 min]
    IN[Ingest: Open-Meteo,<br/>NDMA SACHET, news]
    NA[LLM news agent]
    V[AI voice check-call]
  end
  DB[(PostgreSQL + PostGIS)]
  RD[(Redis)]
  M -- pings --> R
  C & S & H --> R
  WS <--> M & C & H
  I --> ESC --> V & SMS[Twilio SMS] & H
  IN --> DB --> GF --> DB
  IN --> NA --> DB
  E --- DB
  API --- RD --- Worker
```

### 2.2 Tech stack

| Layer | Choice | Why |
|---|---|---|
| Risk engine | **TypeScript package** (`@bhraman/engine`) + Turf.js | Pure functions with no I/O. The same code runs in the API, the worker, the replay harness and the browser (Zone Studio preview). |
| API | **Node 22, Fastify 5**, Zod | Fast, typed, schema-validated. |
| Database | **PostgreSQL 16 + PostGIS 3** | Spatial indexes for point-in-zone queries, geography buffers, partitioned GPS pings. |
| Jobs | **Redis + BullMQ** | Delayed jobs are exactly what an escalation ladder and check-in deadlines need. Retries, idempotent job IDs. |
| Realtime | **Socket.IO** + Redis adapter/emitter | Rooms per user, authority and location. Scales across API pods. The worker can emit too. |
| Web | **React 19, Vite**, Framer Motion | One PWA with mobile, Command, Studio, Authority Hub and Guardian views. |
| Maps | **MapLibre GL + Terra Draw**, Google Places search | Draw and edit polygons. Any tile source (OSM or Google Map Tiles). |
| Comms | **Twilio** (Verify OTP, SMS, programmable voice + speech Gather), Web Push | OTP login, SMS ladder, AI voice check-call in English and Hindi. |
| AI | **LLM news agent** (Anthropic Messages API, JSON-schema output) + deterministic rules | Rules handle weather, sea and time. The LLM reads news and turns it into temporary hotspots. |
| Data | **Open-Meteo** (weather + marine), **NDMA SACHET** CAP feed (IMD, INCOIS), **Google News RSS + GDELT** | Free and official sources, all with historical archives for replay. |
| Ops | Docker multi-target image, docker-compose, GitHub Actions CI | `docker compose up` brings up the whole stack. |

### 2.3 Code tree

```
bhraman/
├── packages/
│   ├── engine/                  ★ the brain – pure TypeScript, no I/O
│   │   ├── src/types.ts           domain types: Zone, Conditions, Ping, Evaluation…
│   │   ├── src/risk.ts            score bands, night points, weather/sea points
│   │   ├── src/zones.ts           layer merge: base + AI + override → effective zones
│   │   ├── src/aiRules.ts         conditions → AI adjustments; news → hotspot zones
│   │   ├── src/behaviour.ts       12 behaviour detectors + GPS cleaning + crowd surge
│   │   ├── src/evaluate.ts        one call → score, level, reasons, governing zone
│   │   ├── src/escalation.ts      ladder per level + voice-check decision
│   │   ├── src/track.ts           deterministic synthetic GPS track builder
│   │   ├── src/demo/locations.ts  5 pilot sites, 27 base zones
│   │   ├── src/replay/scenarios.ts  70 scenario plans → runCase()
│   │   └── test/                  87 tests + fixtures/replay-cases.json (real conditions)
│   └── shared/                  queue names, Zod DTOs, socket events, canonical hashing
├── apps/
│   ├── api/                     Fastify REST + Socket.IO + evaluate consumer
│   │   ├── migrations/001_init.sql  full PostGIS schema + AI-can't-touch-base trigger
│   │   └── src/
│   │       ├── server.ts / index.ts    bootstrap, plugins, error handling
│   │       ├── config.ts db.ts queues.ts realtime.ts auth.ts
│   │       ├── routes/public.ts        OTP login, guardian share link, health
│   │       ├── routes/user.ts          pings, trips, check-in, "I'm safe", contacts
│   │       ├── routes/admin.ts         overview, Places search, locations, zones, overrides, authorities
│   │       ├── routes/incidents.ts     incident queue, accept/dispatch/resolve, Twilio voice webhook
│   │       ├── routes/replay.ts        test harness → real incident pipeline
│   │       ├── services/evaluator.ts   load pings/trip/group/crowd/zones/conditions → engine
│   │       ├── services/incidents.ts   open/raise incident, pick authority, schedule ladder
│   │       ├── services/hashchain.ts   tamper-evident incident timeline
│   │       ├── services/conditions.ts  hourly conditions + official alerts at a point in time
│   │       ├── services/zonesRepo.ts   zone rows ↔ engine Zone, nearby locations
│   │       ├── services/notify.ts      SMS + signed webhooks
│   │       └── scripts/migrate.ts seed.ts
│   ├── worker/                  everything that runs on a schedule or a delay
│   │   └── src/
│   │       ├── index.ts                workers + repeatable schedules
│   │       ├── jobs/escalation.ts      push → voice → SMS contacts → authority → district (SLA)
│   │       ├── jobs/checkin.ts         deadline passed → re-score now
│   │       ├── jobs/geofence.ts        AI adjustments every 15 min per location
│   │       ├── voice/checkCall.ts      Twilio speech call, EN + HI, 90 s timeout
│   │       ├── sources/openMeteo.ts    weather + marine forecast → conditions_hourly
│   │       ├── sources/sachet.ts       NDMA CAP alerts (IMD, INCOIS) → official_alerts
│   │       ├── sources/news.ts         Google News RSS + GDELT → news_items
│   │       └── agents/newsAgent.ts     LLM extract → geocode → temporary AI hotspot
│   └── web/                     React PWA (hash routes)
│       └── src/
│           ├── Mobile.jsx              home (3D scroll), alert, start trip, contacts
│           ├── Admin.jsx               Command: India map, pulsing incident, score breakdown, ladder
│           ├── Studio.jsx              Zone Studio: search, draw base, layers, overrides, time slider
│           ├── Authority.jsx           police / control-room queue
│           ├── Guardian.jsx            public live-location page
│           ├── ZoneMap.jsx             zone mini-map (base solid, AI dashed)
│           └── lib/api.js              REST, sockets, offline GPS buffer
├── tools/replay/src/cli.ts      report · live (stream cases into a running API) · one <ID>
├── docs/                        screenshots, test-results.{json,md}, test-matrix.csv
├── Dockerfile · docker-compose.yml · .github/workflows/ci.yml · .env.example
```

### 2.4 How everything connects

**A. A GPS ping becomes an alert (≈ 1 s)**
1. The PWA watches GPS and posts batches to `POST /v1/pings`. If the phone is offline, fixes are buffered and flushed later with their original timestamps.
2. The API stores them in the partitioned `pings` table and enqueues `evaluate` (deduplicated per user per 15 s; SOS goes straight through).
3. `services/evaluator.ts` gathers the last 40 minutes of pings, the active trip (check-in time and route), the user's group, how many people are within 200 m, the location's zones at that moment, and the current conditions. It then calls **`evaluate()`** from the engine.
4. The engine returns a score, a level and the reasons. `services/incidents.ts` opens or raises an incident, picks the authority whose area contains the point, writes the first entry in the evidence chain, and **schedules the escalation ladder as delayed BullMQ jobs**.
5. Socket.IO pushes the alert to the user, the Command dashboard and that authority's hub.

**B. How the risk score works**

| Part | Points | Source |
|---|---|---|
| Zone | 0–6 | The governing zone after merging layers (highest-risk zone containing the point, or a boundary the user has left) |
| Night | +1 after sunset · +2 from 22:00 to 05:00 | Sunset from conditions |
| Weather & sea | 0–3 | Rain (+1/+2), gusts ≥ 50 km/h (+1), waves ≥ 1.8 m / ≥ 2.5 m (+1/+2, marine zones only), official alert (+1) |
| Behaviour | −1 … +10 | SOS +10 · speed anomaly +6 · check-in missed +5 · child separated +4 · crowd surge +4 · GPS lost near water +3 · still ≥ 25 min +3 · check-call unanswered +3 · looping +2 · separated +2 · low battery +1 · outside boundary with no plan +1 · isolated +1 · busy area −1 · on registered route −1 |

**Levels:** 🟢 SAFE 0–2 · 🟡 ADVISORY 3–4 (in-app nudge) · 🟠 WARNING 5–6 (push + check-call → contacts → police) · 🔴 CRITICAL 7+ (full ladder, district fallback)

**C. Three layers of zones: you draw, the AI adjusts, you can override**

| Layer | Who | Can it change? |
|---|---|---|
| `base` | Admin, when adding a location | Permanent. **The AI cannot shrink, lower or delete it.** Enforced in the engine *and* by a Postgres trigger (`bhraman.actor = 'ai'` is refused). |
| `ai` | Rules every 15 min + LLM news agent | Expands (e.g. +25/+50 m inland for waves), raises risk (wet cliffs, landslide roads in heavy rain), adds temporary hotspots from news. Each has an expiry. |
| `override` | Admin, at any time | Wins over both: widen, raise, or **close a zone** ("storm tonight") until a set time. It can never go below base. |

`effectiveZones(zones, t)` merges the layers for any moment `t`. The same function powers the live app **and** the time slider in Zone Studio, which is how the tests replay past dates honestly.

**D. Escalation ladder** (`engine/escalation.ts` → `worker/jobs/escalation.ts`)

| Level | 0 s | 30–60 s | 2–3 min | 2–5 min | +SLA |
|---|---|---|---|---|---|
| WARNING | push | AI check-call | SMS + live link to contacts | nearest authority | — |
| CRITICAL | push | AI call | SMS + live link | authority + 30-min trail | district control room if not accepted |

Every step first re-reads the incident and is skipped if it was resolved, marked a false alarm, or raised to another level. "I'm okay" on the call (or the **I'm safe** button) stops WARNING ladders. CRITICAL stays open until an operator confirms.

---

## 3. Impact

- **Prevents rather than reacts.** Rip currents at Kovalam and Puri, Juhu at high tide, and the Laitlum and Elephant Falls edges in Meghalaya's rain are predictable hazards. Bhraman nudges people before they reach the dangerous spot.
- **Works when the victim can't act.** 21 of the 24 CRITICAL replays (missed check-in, still at the water's edge, signal gone in the surf, sudden vehicle speed) involve no button press at all.
- **Fewer false alarms.** When the person is fine, the voice check-call ends the WARNING (ST-08/18/28/39), so police see fewer incidents that don't need them.
- **Faster, accountable response.** Police get the exact spot, the 30-minute trail and the reasons, plus a 5-minute acceptance SLA with automatic escalation. The hash-linked log gives a defensible record.
- **Cheap to run.** Free or official data sources, one Postgres, one Redis. Adding a location means drawing a few polygons in Zone Studio. The AI handles the rest.

---

## 4. Tests

> ### 🔁 Note: this section will be replaced with on-site results
> The 20 field tests below were built from **real dates, real recorded weather and sea conditions, and real locations**, and were run through the full Bhraman pipeline (engine → incidents → escalation → dashboards). Tester names are placeholders. The team will repeat each test on site, and this section will then be replaced with the field results, photos and timings.

**Summary**

| Suite | Count | Status |
|---|---|---|
| Engine unit tests (scoring, layers, detectors) + suite checks | 17 | ✅ all pass |
| Field tests, to be repeated on site (11 alert / 9 no-alert) | 20 | ✅ 20/20 |
| Simulated tests (scenarios we won't stage physically) | 50 | ✅ 50/50 |
| Live end-to-end replay through the API (70 cases → 52 incidents → ladders) | 70 | ✅ |

**How the dates and conditions were chosen.** For each site we drew 14 random dates between 1 Oct 2025 and 31 Jul 2026 (fixed seed). Hourly weather came from the Open-Meteo archive and waves/tide from the Open-Meteo marine archive. Each test was given the date whose real conditions fit its scenario (e.g. a rain test on a rainy day).

**Safety rule for every field test:** trigger zones start on dry land or the path. Testers never enter the water, never cross railings, always go in pairs, and abort on any official closure.

### 4.1 Field tests (20)

| # | Site | Place | Date · time (IST) | Real conditions | Expected | Result |
|---|---|---|---|---|---|---|
| [FT-01](#ft-01) | NIT Silchar | Back gate → Silchar–Hailakandi road | Mon, 3 Nov 2025 · 22:40 | Clear, rain 3.0 mm, gust 6 km/h | 🟡 ADVISORY | 🟡 ADVISORY ✅ |
| [FT-02](#ft-02) | NIT Silchar | Campus pond, east bank | Wed, 1 Oct 2025 · 18:15 | Partly cloudy, rain 16.2 mm, gust 5 km/h | 🟠 WARNING | 🟠 WARNING ✅ |
| [FT-03](#ft-03) | NIT Silchar | Academic block → Hostel road | Wed, 12 Nov 2025 · 11:30 | Clear, rain 0.0 mm, gust 15 km/h | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-04](#ft-04) | NIT Silchar | Main gate → Silchar town (auto) | Thu, 20 Nov 2025 · 15:00 | Clear, rain 0.0 mm, gust 17 km/h | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-05](#ft-05) | Kovalam | Lighthouse Beach – no-swim buffer | Tue, 14 Oct 2025 · 19:06 | Overcast, rain 25.2 mm, gust 7 km/h, waves 1.1 m | 🟠 WARNING | 🟠 WARNING ✅ |
| [FT-06](#ft-06) | Kovalam | Lighthouse rocks approach path | Wed, 15 Oct 2025 · 18:25 | Light drizzle, rain 23.7 mm, gust 10 km/h, waves 1.5 m | 🟠 WARNING | 🟠 WARNING ✅ |
| [FT-07](#ft-07) | Kovalam | Hawa Beach café strip | Thu, 23 Oct 2025 · 19:20 | Heavy rain, rain 40.9 mm, gust 21 km/h, waves 1.9 m | 🔴 CRITICAL | 🔴 CRITICAL ✅ |
| [FT-08](#ft-08) | Kovalam | Hawa Beach promenade | Tue, 4 Nov 2025 · 11:00 | Partly cloudy, rain 0.0 mm, gust 48 km/h, waves 1.2 m | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-09](#ft-09) | Puri | Golden Beach – high-wave zone | Tue, 7 Jul 2026 · 19:19 | Overcast, rain 2.3 mm, gust 52 km/h, waves 2.1 m | 🟠 WARNING | 🟠 WARNING ✅ |
| [FT-10](#ft-10) | Puri | Golden Beach – waterline zone | Thu, 16 Oct 2025 · 17:52 | Clear, rain 0.1 mm, gust 12 km/h, waves 0.9 m | 🟠 WARNING | 🟠 WARNING ✅ |
| [FT-11](#ft-11) | Puri | Swargadwar promenade | Fri, 17 Oct 2025 · 18:06 | Clear, rain 0.0 mm, gust 5 km/h, waves 1.0 m | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-12](#ft-12) | Puri | Golden Beach – dry sand | Wed, 26 Nov 2025 · 10:30 | Overcast, rain 0.0 mm, gust 36 km/h, waves 0.5 m | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-13](#ft-13) | Shillong | Laitlum Canyons viewpoint | Fri, 14 Nov 2025 · 16:50 | Clear, rain 0.1 mm, gust 12 km/h | 🔴 CRITICAL | 🔴 CRITICAL ✅ |
| [FT-14](#ft-14) | Shillong | Elephant Falls – lower viewing deck | Tue, 7 Apr 2026 · 17:56 | Overcast, rain 6.2 mm, gust 32 km/h | 🟠 WARNING | 🟠 WARNING ✅ |
| [FT-15](#ft-15) | Shillong | Police Bazaar | Tue, 9 Dec 2025 · 19:30 | Mainly clear, rain 0.0 mm, gust 6 km/h | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-16](#ft-16) | Shillong | Ward's Lake path | Tue, 30 Dec 2025 · 12:00 | Clear, rain 0.0 mm, gust 22 km/h | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-17](#ft-17) | Mumbai | Juhu Beach – high-tide zone | Wed, 15 Oct 2025 · 23:20 | Partly cloudy, rain 1.5 mm, gust 7 km/h, waves 0.4 m | 🟠 WARNING | 🟠 WARNING ✅ |
| [FT-18](#ft-18) | Mumbai | Marine Drive – parapet edge zone | Mon, 29 Jun 2026 · 17:45 | Light rain, rain 26.4 mm, gust 32 km/h, waves 1.7 m | 🟡 ADVISORY | 🟡 ADVISORY ✅ |
| [FT-19](#ft-19) | Mumbai | Juhu Beach – central stretch | Fri, 7 Nov 2025 · 18:22 | Clear, rain 0.0 mm, gust 26 km/h, waves 0.5 m | 🟢 SAFE | 🟢 SAFE ✅ |
| [FT-20](#ft-20) | Mumbai | Bandstand promenade, Bandra | Sun, 25 Jan 2026 · 11:00 | Clear, rain 0.0 mm, gust 19 km/h, waves 0.5 m | 🟢 SAFE | 🟢 SAFE ✅ |


#### NIT Silchar, Assam
<a id="ft-01"></a>
**FT-01 · Back gate → Silchar–Hailakandi road** · 🟡 Alert

| | |
|---|---|
| **Tester** | Aarav Menon (U-52445) |
| **When** | Mon, 3 Nov 2025, 22:40 IST |
| **Where** | Back gate → Silchar–Hailakandi road (24.7552, 92.7978) |
| **Conditions** | Clear · rain 3.0 mm today (0.0 mm that hour) · gusts 6 km/h · 25 °C · sunset 16:37 |
| **What the tester did** | Walk out of the back gate after 22:30 and 300 m along the lit main road, no itinerary registered. Pair walk. |
| **Expected** | ADVISORY · Outside campus safe boundary after 22:00, no itinerary |
| **Result** | **ADVISORY**, risk 4/10 (zone 1 + night 2 + weather 0 + behaviour 1). Why: Late night, Outside safe boundary, no itinerary |
| **AI adjustments active** | none |
| **Escalation** | Zone entry detected → In-app advisory shown → Awaiting user acknowledgement |

<p><img src="docs/screenshots/field/FT-01_mobile.jpg" width="230" alt="FT-01 phone"> <img src="docs/screenshots/field/FT-01_admin.jpg" width="560" alt="FT-01 command dashboard"></p>
<a id="ft-02"></a>
**FT-02 · Campus pond, east bank** · 🟠 Alert

| | |
|---|---|
| **Tester** | Ishita Patnaik (U-29772) |
| **When** | Wed, 1 Oct 2025, 18:15 IST |
| **Where** | Campus pond, east bank (24.7590, 92.7905) |
| **Conditions** | Partly cloudy · rain 16.2 mm today (0.0 mm that hour) · gusts 5 km/h · 27 °C · sunset 17:05 |
| **What the tester did** | Sit on the bench at the pond bank (≥ 5 m from water) for 20 min after dark, phone stays still. |
| **Expected** | WARNING · Stationary ≥ 15 min inside water-edge zone after dark |
| **Result** | **WARNING**, risk 6/10 (zone 2 + night 1 + weather 1 + behaviour 2). Why: After sunset, Rain, Still 20 min |
| **AI adjustments active** | none |
| **Escalation** | Risk threshold crossed → Push sent to user → AI voice check-call → Emergency contacts (2) → Cachar Police Control Room |

<p><img src="docs/screenshots/field/FT-02_mobile.jpg" width="230" alt="FT-02 phone"> <img src="docs/screenshots/field/FT-02_admin.jpg" width="560" alt="FT-02 command dashboard"></p>
<a id="ft-03"></a>
**FT-03 · Academic block → Hostel road** · 🟢 No alert

| | |
|---|---|
| **Tester** | Rohan Deka (U-61750) |
| **When** | Wed, 12 Nov 2025, 11:30 IST |
| **Where** | Academic block → Hostel road (24.7577, 92.7923) |
| **Conditions** | Clear · rain 0.0 mm today (0.0 mm that hour) · gusts 15 km/h · 29 °C · sunset 16:32 |
| **What the tester did** | Normal daytime walk from academic area to hostels on the main road. |
| **Expected** | SAFE · Daytime, inside boundary, on path, moving normally |
| **Result** | **SAFE**, risk 2/10 (zone 1 + night 0 + weather 0 + behaviour 1). Why: Outside safe boundary, no itinerary |
| **AI adjustments active** | none |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-03_mobile.jpg" width="230" alt="FT-03 phone"> <img src="docs/screenshots/field/FT-03_admin.jpg" width="560" alt="FT-03 command dashboard"></p>
<a id="ft-04"></a>
**FT-04 · Main gate → Silchar town (auto)** · 🟢 No alert

| | |
|---|---|
| **Tester** | Meera Nair (U-95319) |
| **When** | Thu, 20 Nov 2025, 15:00 IST |
| **Where** | Main gate → Silchar town (auto) (24.7600, 92.7900) |
| **Conditions** | Clear · rain 0.0 mm today (0.0 mm that hour) · gusts 17 km/h · 28 °C · sunset 16:30 |
| **What the tester did** | Register itinerary 'Campus → Silchar town by auto', then ride an auto along that route. |
| **Expected** | SAFE · Leaves campus but on registered itinerary; vehicle speed expected |
| **Result** | **SAFE**, risk 0/10 (zone 1 + night 0 + weather 0 + behaviour -1). Why: nothing risky |
| **AI adjustments active** | none |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-04_mobile.jpg" width="230" alt="FT-04 phone"> <img src="docs/screenshots/field/FT-04_admin.jpg" width="560" alt="FT-04 command dashboard"></p>

#### Kovalam, Kerala
<a id="ft-05"></a>
**FT-05 · Lighthouse Beach – no-swim buffer** · 🟠 Alert

| | |
|---|---|
| **Tester** | Kabir Shetty (U-16328) |
| **When** | Tue, 14 Oct 2025, 19:06 IST |
| **Where** | Lighthouse Beach – no-swim buffer (8.3832, 76.9786) |
| **Conditions** | Overcast · rain 25.2 mm today (0.0 mm that hour) · gusts 7 km/h · 25 °C · sunset 18:06 · waves 1.1 m (day max 1.2 m) |
| **What the tester did** | After sunset, walk onto the dry sand inside the no-swim buffer (stay ≥ 15 m from the waterline), pause 5 min. |
| **Expected** | WARNING · Inside no-swim buffer after sunset + rain |
| **Result** | **WARNING**, risk 5/10 (zone 3 + night 1 + weather 1 + behaviour 0). Why: After sunset, Rain |
| **AI adjustments active** | after sunset – visibility; wet & slippery |
| **Escalation** | Risk threshold crossed → Push sent to user → AI voice check-call → Emergency contacts (2) → Kovalam Police Station |

<p><img src="docs/screenshots/field/FT-05_mobile.jpg" width="230" alt="FT-05 phone"> <img src="docs/screenshots/field/FT-05_admin.jpg" width="560" alt="FT-05 command dashboard"></p>
<a id="ft-06"></a>
**FT-06 · Lighthouse rocks approach path** · 🟠 Alert

| | |
|---|---|
| **Tester** | Ananya Das (U-19494) |
| **When** | Wed, 15 Oct 2025, 18:25 IST |
| **Where** | Lighthouse rocks approach path (8.3822, 76.9800) |
| **Conditions** | Light drizzle · rain 23.7 mm today (0.2 mm that hour) · gusts 10 km/h · 25 °C · sunset 18:05 · waves 1.5 m (day max 1.6 m) |
| **What the tester did** | Walk the marked path toward the lighthouse rocks and stop at the zone edge marker. Do not go onto the rocks. |
| **Expected** | WARNING · Enters rock-zone approach at dusk |
| **Result** | **WARNING**, risk 5/10 (zone 3 + night 1 + weather 1 + behaviour 0). Why: After sunset, Rain |
| **AI adjustments active** | after sunset – visibility; wet & slippery |
| **Escalation** | Risk threshold crossed → Push sent to user → AI voice check-call → Emergency contacts (2) → Kovalam Police Station |

<p><img src="docs/screenshots/field/FT-06_mobile.jpg" width="230" alt="FT-06 phone"> <img src="docs/screenshots/field/FT-06_admin.jpg" width="560" alt="FT-06 command dashboard"></p>
<a id="ft-07"></a>
**FT-07 · Hawa Beach café strip** · 🔴 Alert

| | |
|---|---|
| **Tester** | Vihaan Kharkongor (U-80239) |
| **When** | Thu, 23 Oct 2025, 19:20 IST |
| **Where** | Hawa Beach café strip (8.3868, 76.9752) |
| **Conditions** | Heavy rain · rain 40.9 mm today (8.1 mm that hour) · gusts 21 km/h · 23 °C · sunset 18:02 · waves 1.9 m (day max 2.2 m) |
| **What the tester did** | Register 'beach walk, back by 19:00'. Sit at a café on the strip and do not check in. |
| **Expected** | CRITICAL · Check-in deadline missed by 15 min |
| **Result** | **CRITICAL**, risk 8/10 (zone 1 + night 1 + weather 1 + behaviour 5). Why: After sunset, Rain, Check-in missed |
| **AI adjustments active** | wave 1.9 m – push inland; after sunset – visibility; wet & slippery |
| **Escalation** | Critical trigger → Push sent to user → AI voice call – no answer → SMS + live link to contacts (2) → Kovalam Police Station |

<p><img src="docs/screenshots/field/FT-07_mobile.jpg" width="230" alt="FT-07 phone"> <img src="docs/screenshots/field/FT-07_admin.jpg" width="560" alt="FT-07 command dashboard"></p>
<a id="ft-08"></a>
**FT-08 · Hawa Beach promenade** · 🟢 No alert

| | |
|---|---|
| **Tester** | Sara Fernandes (U-22337) |
| **When** | Tue, 4 Nov 2025, 11:00 IST |
| **Where** | Hawa Beach promenade (8.3870, 76.9750) |
| **Conditions** | Partly cloudy · rain 0.0 mm today (0.0 mm that hour) · gusts 48 km/h · 30 °C · sunset 17:59 · waves 1.2 m (day max 1.3 m) |
| **What the tester did** | Daytime walk along the promenade. |
| **Expected** | SAFE · Daytime, calm sea, crowded promenade |
| **Result** | **SAFE**, risk 0/10 (zone 1 + night 0 + weather 0 + behaviour -1). Why: nothing risky |
| **AI adjustments active** | none |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-08_mobile.jpg" width="230" alt="FT-08 phone"> <img src="docs/screenshots/field/FT-08_admin.jpg" width="560" alt="FT-08 command dashboard"></p>

#### Puri, Odisha
<a id="ft-09"></a>
**FT-09 · Golden Beach – high-wave zone** · 🟠 Alert

| | |
|---|---|
| **Tester** | Arjun Barman (U-57931) |
| **When** | Tue, 7 Jul 2026, 19:19 IST |
| **Where** | Golden Beach – high-wave zone (19.7960, 85.8290) |
| **Conditions** | Overcast · rain 2.3 mm today (0.0 mm that hour) · gusts 52 km/h · 29 °C · sunset 18:29 · waves 2.1 m (day max 2.3 m) |
| **What the tester did** | After sunset on a high-wave day, walk onto the dry sand inside the auto-activated zone, ≥ 20 m from water. |
| **Expected** | WARNING · Dynamic high-wave zone active + after sunset |
| **Result** | **WARNING**, risk 6/10 (zone 3 + night 1 + weather 2 + behaviour 0). Why: After sunset, Strong gusts, Rough sea |
| **AI adjustments active** | wave 2.1 m – push inland; after sunset – visibility |
| **Escalation** | Risk threshold crossed → Push sent to user → AI voice check-call → Emergency contacts (2) → Puri Sea Beach Police Station |

<p><img src="docs/screenshots/field/FT-09_mobile.jpg" width="230" alt="FT-09 phone"> <img src="docs/screenshots/field/FT-09_admin.jpg" width="560" alt="FT-09 command dashboard"></p>
<a id="ft-10"></a>
**FT-10 · Golden Beach – waterline zone** · 🟠 Alert

| | |
|---|---|
| **Tester** | Diya Mohanty (U-86387) |
| **When** | Thu, 16 Oct 2025, 17:52 IST |
| **Where** | Golden Beach – waterline zone (19.7965, 85.8285) |
| **Conditions** | Clear · rain 0.1 mm today (0.0 mm that hour) · gusts 12 km/h · 28 °C · sunset 17:22 · waves 0.9 m (day max 1.0 m) |
| **What the tester did** | Stand on dry sand inside the waterline zone, then switch on airplane mode for 6 min; switch off and resume. |
| **Expected** | WARNING · GPS lost ≥ 5 min while last seen in water-edge zone |
| **Result** | **WARNING**, risk 6/10 (zone 2 + night 1 + weather 0 + behaviour 3). Why: After sunset, Signal lost 6 min |
| **AI adjustments active** | after sunset – visibility |
| **Escalation** | Risk threshold crossed → Push sent to user → AI voice check-call → Emergency contacts (2) → Puri Sea Beach Police Station |

<p><img src="docs/screenshots/field/FT-10_mobile.jpg" width="230" alt="FT-10 phone"> <img src="docs/screenshots/field/FT-10_admin.jpg" width="560" alt="FT-10 command dashboard"></p>
<a id="ft-11"></a>
**FT-11 · Swargadwar promenade** · 🟢 No alert

| | |
|---|---|
| **Tester** | Nikhil Iyer (U-17602) |
| **When** | Fri, 17 Oct 2025, 18:06 IST |
| **Where** | Swargadwar promenade (19.8005, 85.8205) |
| **Conditions** | Clear · rain 0.0 mm today (0.0 mm that hour) · gusts 5 km/h · 27 °C · sunset 17:21 · waves 1.0 m (day max 1.0 m) |
| **What the tester did** | Evening walk on the crowded promenade. |
| **Expected** | SAFE · Evening, dense crowd, calm sea, on promenade |
| **Result** | **SAFE**, risk 1/10 (zone 1 + night 1 + weather 0 + behaviour -1). Why: After sunset |
| **AI adjustments active** | after sunset – visibility |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-11_mobile.jpg" width="230" alt="FT-11 phone"> <img src="docs/screenshots/field/FT-11_admin.jpg" width="560" alt="FT-11 command dashboard"></p>
<a id="ft-12"></a>
**FT-12 · Golden Beach – dry sand** · 🟢 No alert

| | |
|---|---|
| **Tester** | Tanvi Kulkarni (U-76510) |
| **When** | Wed, 26 Nov 2025, 10:30 IST |
| **Where** | Golden Beach – dry sand (19.7955, 85.8295) |
| **Conditions** | Overcast · rain 0.0 mm today (0.0 mm that hour) · gusts 36 km/h · 26 °C · sunset 17:05 · waves 0.5 m (day max 0.6 m) |
| **What the tester did** | Daytime walk on dry sand, outside the waterline zone. |
| **Expected** | SAFE · Daytime, calm sea, outside waterline zone |
| **Result** | **SAFE**, risk 0/10 (zone 0 + night 0 + weather 0 + behaviour 0). Why: nothing risky |
| **AI adjustments active** | none |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-12_mobile.jpg" width="230" alt="FT-12 phone"> <img src="docs/screenshots/field/FT-12_admin.jpg" width="560" alt="FT-12 command dashboard"></p>

#### Shillong, Meghalaya
<a id="ft-13"></a>
**FT-13 · Laitlum Canyons viewpoint** · 🔴 Alert

| | |
|---|---|
| **Tester** | Ritwik Choudhury (U-38140) |
| **When** | Fri, 14 Nov 2025, 16:50 IST |
| **Where** | Laitlum Canyons viewpoint (25.4640, 91.9700) |
| **Conditions** | Clear · rain 0.1 mm today (0.0 mm that hour) · gusts 12 km/h · 14 °C · sunset 16:34 |
| **What the tester did** | Register 'Laitlum, back at parking by 16:30'. Wait at the viewpoint shelter and do not check in. |
| **Expected** | CRITICAL · Check-in deadline missed by 20 min on cliff trail |
| **Result** | **CRITICAL**, risk 10/10 (zone 2 + night 1 + weather 0 + behaviour 7). Why: After sunset, Check-in missed, Still 20 min |
| **AI adjustments active** | none |
| **Escalation** | Critical trigger → Push sent to user → AI voice call – no answer → SMS + live link to contacts (2) → East Khasi Hills Police Control Room |

<p><img src="docs/screenshots/field/FT-13_mobile.jpg" width="230" alt="FT-13 phone"> <img src="docs/screenshots/field/FT-13_admin.jpg" width="560" alt="FT-13 command dashboard"></p>
<a id="ft-14"></a>
**FT-14 · Elephant Falls – lower viewing deck** · 🟠 Alert

| | |
|---|---|
| **Tester** | Leah Syiem (U-14914) |
| **When** | Tue, 7 Apr 2026, 17:56 IST |
| **Where** | Elephant Falls – lower viewing deck (25.5380, 91.8224) |
| **Conditions** | Overcast · rain 6.2 mm today (0.0 mm that hour) · gusts 32 km/h · 15 °C · sunset 17:41 |
| **What the tester did** | In rain near closing time, stand at the lower deck behind the railing for 5 min. |
| **Expected** | WARNING · Slippery-edge zone + rain + near closing time |
| **Result** | **WARNING**, risk 6/10 (zone 4 + night 1 + weather 1 + behaviour 0). Why: After sunset, Rain |
| **AI adjustments active** | wet & slippery |
| **Escalation** | Risk threshold crossed → Push sent to user → AI voice check-call → Emergency contacts (2) → East Khasi Hills Police Control Room |

<p><img src="docs/screenshots/field/FT-14_mobile.jpg" width="230" alt="FT-14 phone"> <img src="docs/screenshots/field/FT-14_admin.jpg" width="560" alt="FT-14 command dashboard"></p>
<a id="ft-15"></a>
**FT-15 · Police Bazaar** · 🟢 No alert

| | |
|---|---|
| **Tester** | Aditya Pillai (U-21265) |
| **When** | Tue, 9 Dec 2025, 19:30 IST |
| **Where** | Police Bazaar (25.5740, 91.8850) |
| **Conditions** | Mainly clear · rain 0.0 mm today (0.0 mm that hour) · gusts 6 km/h · 10 °C · sunset 16:32 |
| **What the tester did** | Evening walk through the market. |
| **Expected** | SAFE · Evening, busy market, low-risk zone |
| **Result** | **SAFE**, risk 0/10 (zone 0 + night 1 + weather 0 + behaviour -1). Why: After sunset |
| **AI adjustments active** | none |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-15_mobile.jpg" width="230" alt="FT-15 phone"> <img src="docs/screenshots/field/FT-15_admin.jpg" width="560" alt="FT-15 command dashboard"></p>
<a id="ft-16"></a>
**FT-16 · Ward's Lake path** · 🟢 No alert

| | |
|---|---|
| **Tester** | Neha Sahoo (U-66838) |
| **When** | Tue, 30 Dec 2025, 12:00 IST |
| **Where** | Ward's Lake path (25.5760, 91.8880) |
| **Conditions** | Clear · rain 0.0 mm today (0.0 mm that hour) · gusts 22 km/h · 16 °C · sunset 16:41 |
| **What the tester did** | Daytime walk around the lake path. |
| **Expected** | SAFE · Daytime on lake path, dry |
| **Result** | **SAFE**, risk 1/10 (zone 1 + night 0 + weather 0 + behaviour 0). Why: nothing risky |
| **AI adjustments active** | none |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-16_mobile.jpg" width="230" alt="FT-16 phone"> <img src="docs/screenshots/field/FT-16_admin.jpg" width="560" alt="FT-16 command dashboard"></p>

#### Mumbai, Maharashtra
<a id="ft-17"></a>
**FT-17 · Juhu Beach – high-tide zone** · 🟠 Alert

| | |
|---|---|
| **Tester** | Ibrahim Qureshi (U-64810) |
| **When** | Wed, 15 Oct 2025, 23:20 IST |
| **Where** | Juhu Beach – high-tide zone (19.0975, 72.8255) |
| **Conditions** | Partly cloudy · rain 1.5 mm today (0.0 mm that hour) · gusts 7 km/h · 28 °C · sunset 18:15 · waves 0.4 m (day max 0.4 m) |
| **What the tester did** | After 23:00, walk onto the sand inside the tide zone (stay ≥ 20 m from water) and pause 5 min. |
| **Expected** | WARNING · Inside tide zone after 23:00, sparse crowd |
| **Result** | **WARNING**, risk 5/10 (zone 2 + night 2 + weather 0 + behaviour 1). Why: Late night, Isolated |
| **AI adjustments active** | after sunset – visibility |
| **Escalation** | Risk threshold crossed → Push sent to user → AI voice check-call → Emergency contacts (2) → Juhu Police Station |

<p><img src="docs/screenshots/field/FT-17_mobile.jpg" width="230" alt="FT-17 phone"> <img src="docs/screenshots/field/FT-17_admin.jpg" width="560" alt="FT-17 command dashboard"></p>
<a id="ft-18"></a>
**FT-18 · Marine Drive – parapet edge zone** · 🟡 Alert

| | |
|---|---|
| **Tester** | Priyanka Bora (U-19156) |
| **When** | Mon, 29 Jun 2026, 17:45 IST |
| **Where** | Marine Drive – parapet edge zone (18.9440, 72.8230) |
| **Conditions** | Light rain · rain 26.4 mm today (1.3 mm that hour) · gusts 32 km/h · 27 °C · sunset 19:20 · waves 1.7 m (day max 1.9 m) |
| **What the tester did** | On a high-wave day, stand on the promenade within 3 m of the parapet. Do not climb onto the parapet or tetrapods. |
| **Expected** | ADVISORY · Parapet edge zone active on high-wave day |
| **Result** | **ADVISORY**, risk 4/10 (zone 3 + night 0 + weather 1 + behaviour 0). Why: Rain |
| **AI adjustments active** | wet & slippery |
| **Escalation** | Zone entry detected → In-app advisory shown → Awaiting user acknowledgement |

<p><img src="docs/screenshots/field/FT-18_mobile.jpg" width="230" alt="FT-18 phone"> <img src="docs/screenshots/field/FT-18_admin.jpg" width="560" alt="FT-18 command dashboard"></p>
<a id="ft-19"></a>
**FT-19 · Juhu Beach – central stretch** · 🟢 No alert

| | |
|---|---|
| **Tester** | Dev Malhotra (U-41544) |
| **When** | Fri, 7 Nov 2025, 18:22 IST |
| **Where** | Juhu Beach – central stretch (19.0990, 72.8265) |
| **Conditions** | Clear · rain 0.0 mm today (0.0 mm that hour) · gusts 26 km/h · 27 °C · sunset 18:02 · waves 0.5 m (day max 0.5 m) |
| **What the tester did** | Evening walk on the crowded central stretch, outside the tide zone. |
| **Expected** | SAFE · Evening, crowded, clear weather, outside tide zone |
| **Result** | **SAFE**, risk 1/10 (zone 1 + night 1 + weather 0 + behaviour -1). Why: After sunset |
| **AI adjustments active** | after sunset – visibility |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-19_mobile.jpg" width="230" alt="FT-19 phone"> <img src="docs/screenshots/field/FT-19_admin.jpg" width="560" alt="FT-19 command dashboard"></p>
<a id="ft-20"></a>
**FT-20 · Bandstand promenade, Bandra** · 🟢 No alert

| | |
|---|---|
| **Tester** | Anjali Varghese (U-21889) |
| **When** | Sun, 25 Jan 2026, 11:00 IST |
| **Where** | Bandstand promenade, Bandra (19.0450, 72.8190) |
| **Conditions** | Clear · rain 0.0 mm today (0.0 mm that hour) · gusts 19 km/h · 28 °C · sunset 18:27 · waves 0.5 m (day max 0.9 m) |
| **What the tester did** | Daytime walk along the promenade. |
| **Expected** | SAFE · Daytime promenade |
| **Result** | **SAFE**, risk 1/10 (zone 1 + night 0 + weather 0 + behaviour 0). Why: nothing risky |
| **AI adjustments active** | none |
| **Escalation** | None. User stays on the green home screen. |

<p><img src="docs/screenshots/field/FT-20_mobile.jpg" width="230" alt="FT-20 phone"> <img src="docs/screenshots/field/FT-20_admin.jpg" width="560" alt="FT-20 command dashboard"></p>

### 4.2 Simulated tests (50)

Situations we can't or shouldn't stage with real people (abduction, drowning, stampede, spoofed GPS). Each one is a scripted GPS track (`engine/src/track.ts`) replayed at a real location on a real date with that date's conditions. Full list: [`docs/test-results.md`](docs/test-results.md) · matrix: [`docs/test-matrix.csv`](docs/test-matrix.csv).

| Scenario | Tests | Expected level(s) | What the engine has to catch | Pass |
|---|---|---|---|---|
| Abduction / speed anomaly | ST-01, ST-13, ST-23, ST-35, ST-43 | CRITICAL | Walking pace jumps to vehicle speed, off any registered route | 5/5 ✅ |
| Inactivity near water | ST-02, ST-12, ST-22, ST-44 | CRITICAL | Still for 20–30 min at the waterline after dark, check-call unanswered | 4/4 ✅ |
| Night curfew | ST-03 | ADVISORY | Leaves the hostel geofence at 1 am | 1/1 ✅ |
| Flood-prone route | ST-04 | WARNING | Low-lying road on a heavy-rain day | 1/1 ✅ |
| GPS spoof | ST-05, ST-40 | SAFE | Impossible 12 km jump; ping rejected, no false alarm | 2/2 ✅ |
| Duplicate / out-of-order pings | ST-06 | SAFE | Network retries and reordering; deduplicated | 1/1 ✅ |
| Manual SOS | ST-07, ST-30, ST-50 | CRITICAL | User presses SOS | 3/3 ✅ |
| False-positive suppression | ST-08, ST-18, ST-28, ST-39, ST-48 | WARNING / CRITICAL | Risky spot, but answers the check-call "I’m okay"; ladder stops | 5/5 ✅ |
| Low battery in risk zone | ST-09, ST-49 | ADVISORY / WARNING | Battery ≤ 10 % near a risk zone; location shared early | 2/2 ✅ |
| Normal movement | ST-10, ST-17, ST-26, ST-37, ST-46 | SAFE | Ordinary walk; must stay silent | 5/5 ✅ |
| Drift to water + GPS loss | ST-11, ST-21 | CRITICAL | Moves into the surf zone, then signal disappears | 2/2 ✅ |
| Dynamic zone activation | ST-14, ST-25 | WARNING | Official high-wave alert flips the zone while the user is inside | 2/2 ✅ |
| Group separation | ST-15, ST-29 | ADVISORY / WARNING | A member (or a child) drifts away from the group | 2/2 ✅ |
| Missed check-in | ST-16, ST-27, ST-32, ST-47 | CRITICAL | Check-in deadline passes with no response | 4/4 ✅ |
| Network flapping | ST-19 | SAFE | Offline buffer uploads late; trail back-filled, no alarm | 1/1 ✅ |
| Early-morning swim zone | ST-20 | ADVISORY | Enters the no-swim buffer before lifeguard hours | 1/1 ✅ |
| Crowd surge | ST-24, ST-45 | WARNING | 40 people accelerate outward at once | 2/2 ✅ |
| Inactivity on cliff trail | ST-31 | CRITICAL | Still for 25 min off the trail near an edge | 1/1 ✅ |
| Landslide-prone route | ST-33 | WARNING |  | 1/1 ✅ |
| After-hours zone | ST-34 | ADVISORY | Enters a closed waterfall area after hours | 1/1 ✅ |
| Lost / looping | ST-36 | ADVISORY | Walks the same loop 4 times in 30 min | 1/1 ✅ |
| Fog / low visibility | ST-38 | WARNING | Cliff edge at dusk in heavy rain | 1/1 ✅ |
| Tide trap | ST-41 | CRITICAL | Standing still on sand as the tide zone expands | 1/1 ✅ |
| Edge zone + high waves | ST-42 | CRITICAL | Onto Marine Drive tetrapods on a rough-sea day | 1/1 ✅ |
**Expectations revised after the first run (with reasons).** On the first run, 64 of 70 cases matched the design. 3 misses were bugs in the test setup (a zone radius too tight, a scenario that never reached the tetrapods, one that never got high enough to trigger a check-call), and those were fixed. For the other 3, the real weather on the date changed the right answer, so the expectation was revised:
- **FT-06**: Designed ADVISORY. 23.7 mm rain that day triggers the AI "wet & slippery" +1 on the rocks zone.
- **ST-09**: Designed ADVISORY. Rain on the replay date adds +1 weather.
- **ST-48**: Designed WARNING. Rain + rough sea (wave ≥ 1.8 m) on the date push it to CRITICAL, so the ladder continues even after "I’m okay" (CRITICAL policy).
Six simulated cases needed a condition the random dates didn't have (heavy rain at Silchar and Shillong, high waves at Kovalam and Puri in the dry season). For those the replay injects the condition, and the matrix marks them `injected`.

### 4.3 Re-run everything

```bash
npm test                                    # 87 tests (engine + 70 replays)
npm run replay -- report                    # → docs/test-results.{json,md}
npm run replay -- one FT-07                 # full evaluation for one case
REPLAY_TOKEN=… npm run replay -- live --api http://localhost:8080   # stream all 70 into a running stack
```

### 4.4 Other screens

<p><img src="docs/screenshots/ui/studio.jpg" width="620" alt="Zone Studio"><br><sub><b>Zone Studio</b>: base zones solid, AI adjustments dashed, with a "why the map looks like this" panel and a time slider (offline render: map tiles load when deployed).</sub></p>
<p><img src="docs/screenshots/ui/authority.jpg" width="620" alt="Authority Hub"><br><sub><b>Authority Hub</b>: a police control room sees only incidents in its area, with accept, dispatch and resolve.</sub></p>
<p><img src="docs/screenshots/ui/mobile-trip.jpg" width="200"> <img src="docs/screenshots/ui/mobile-contacts.jpg" width="200"> <img src="docs/screenshots/ui/guardian.jpg" width="200"><br><sub>Start a trip with a check-in time · safety circle · the guardian's live-link page</sub></p>

---

## 5. Future scope

- **No-network areas (IoT):** LoRa / BLE beacons and a wearable SOS band for treks like Laitlum and Dawki, relayed by gateways. The engine already treats a GPS gap as a signal.
- **Satellite and offline-first:** SMS fallback channel for pings, on-device risk scoring (the engine is pure TS and runs in the browser).
- **112 / ERSS integration:** push CRITICAL incidents into the national emergency response system (needs a government MoU).
- **Lifeguard and beach-patrol app:** a nearby-incident view with one-tap "on my way".
- **Multilingual voice:** Malayalam, Odia, Khasi, Marathi, Bengali check-calls.
- **Crowd forecasting for events:** Rath Yatra (Puri), Ganesh visarjan (Juhu), New Year at Kovalam.
- **Tourism-board layer:** safe-route suggestions, verified guides and homestays, anonymised heatmaps for planning.

## 6. Improvements

- Learn risk weights from real incidents (logistic / GBM on labelled outcomes) instead of hand-set points. Keep the explainable breakdown.
- Tide-aware geometry: move the waterline polygon with predicted tide rather than a fixed buffer.
- Better news agent: cluster duplicate reports, double-check place names against OSM, add a human-review queue in Studio.
- Battery-aware tracking: adaptive GPS rate (high near risk zones, low elsewhere).
- Native wrappers (Capacitor) for background location on iOS and Android, plus Android SOS on power-button press.
- Privacy: on-device anonymisation for dashboards, automatic purge of pings after 30 days, a DPDP Act consent flow.

## 7. Scalability

| Concern | Today | At state scale |
|---|---|---|
| Ping ingest | One `INSERT … VALUES` per batch, partitioned table | Monthly partitions + TimescaleDB compression; ingest via Kafka/Redpanda if > 20k pings/s |
| Scoring | `evaluate` queue, 50 concurrent per API pod, deduped per user per 15 s | Stateless consumers scale horizontally; the engine is pure, so it shards by user |
| Spatial queries | GiST indexes, `ST_DWithin` prefilter | Cache effective zones per location in Redis (they change every 15 min, not per ping) |
| Realtime | Socket.IO + Redis adapter | Multiple API pods behind a sticky LB. Authorities subscribe only to their room |
| Jobs | BullMQ, idempotent job IDs | Redis Cluster; separate worker pools for voice/SMS vs ingest |
| Tenancy | `organizations` + `jurisdictions` tables | One org per state/district. Handover = change of owner, no code change |
| Cost | Single VM + managed Postgres + Redis | Pay-per-use SMS/voice is the main variable cost. Only WARNING/CRITICAL incidents use it |

## 8. Government pitching plan

**Who to approach, in order**

1. **NIT Silchar campus security**: pilot on our own campus (night curfew, pond, back-gate road). Zero procurement friction, gives real usage data.
2. **District administrations + police** for the pilot sites: Thiruvananthapuram City Police (Kovalam), Puri district / Odisha Police (Sea Beach PS), East Khasi Hills (Meghalaya), Mumbai Police (Juhu), Cachar (Assam).
3. **State tourism departments**: Kerala Tourism, Odisha Tourism, Meghalaya Tourism. Tourist safety is a stated priority, and the dashboard doubles as visitor analytics.
4. **National level**: Ministry of Tourism, NDMA (we already consume SACHET alerts), and ERSS-112 for integration. Apply through the **Smart India Hackathon** follow-on track, **Startup India**, **MeitY Startup Hub** and **state startup missions** (Kerala Startup Mission, Startup Odisha).

**What we show (a 20-minute demo)**
1. Zone Studio: draw Kovalam's no-swim stretch live, then move the time slider and watch the AI widen it after sunset and on a rough-sea day.
2. Replay FT-07 (missed check-in at Hawa Beach): the phone alert, the Command map pulses, the Authority Hub gets it, and the evidence chain verifies.
3. The numbers: 70 replays on real conditions, plus field-test results (section 4, once replaced).

**Pilot offer**
- 90-day free pilot per district, with up to 3 locations, an authority hub for the local station(s), and weekly reports (alerts, response times, false-alarm rate).
- Success metrics agreed up front: median time to accept, % of WARNINGs closed by the check-call, incidents caught without SOS, officer feedback.
- Data stays in India (in-region hosting), DPDP-compliant consent, and the department owns its data and dashboards.

**Commercial model after the pilot**
- B2G subscription per district (covers hosting and support), plus pass-through SMS/voice cost.
- Free for tourists. Optional B2B tier for hotels, homestays and adventure operators (a guest-safety dashboard).

**Asks**
- A named nodal officer per district and a police station contact for the hub.
- Access to official beach-closure and trek-closure notices, which become admin overrides automatically.
- A letter of support so we can apply for MeitY / state innovation grants.

---

## 9. Run it

```bash
cp .env.example .env            # fill JWT_SECRET; Twilio/Google/LLM keys are optional in dev
docker compose up -d db redis
npm ci && npm run build -w @bhraman/shared -w @bhraman/engine
npm run db:migrate && npm run seed -w @bhraman/api
npm run dev:api & npm run dev:worker & npm run dev:web
```

| URL | View |
|---|---|
| `localhost:5173/#/m` | User app (`/m/trip`, `/m/contacts`, `/m/alert`) |
| `localhost:5173/#/admin` | Command dashboard |
| `localhost:5173/#/studio` | Zone Studio |
| `localhost:5173/#/authority` | Authority Hub |
| `localhost:5173/#/g/<token>` | Guardian live link |

Without Twilio keys, OTPs, SMS and calls are printed to the API/worker logs. Without `VITE_API_URL`, the web app runs in demo mode on bundled data.

Full stack in containers: `docker compose up --build`.

---

<sub>Built by Dhreety (NIT Silchar, EIE '27) and team. Data: Open-Meteo (CC BY 4.0), NDMA SACHET, OpenStreetMap contributors, Datameet India boundaries.</sub>
