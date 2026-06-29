# Handoff: PortaSplit Monitor AT

## Project

- Directory: `/home/ahamboeck/local_git/dev/availability-checker-probe`
- Run dashboard: `pixi run serve`
- Alternate port: `PORT=8081 pixi run serve`
- One-shot CLI check: `pixi run check-once`
- Main files:
  - `check_availability.js`
  - `server.js`
  - `probe_market_traffic.js`

## Current behavior

- Tracks Midea PortaSplit at Bauhaus AT and OBI AT.
- Dashboard has separate sections for:
  - PortaSplit products
  - PortaSplit markets
  - validation products
  - validation markets
- Bauhaus uses Playwright because direct HTTP frequently hits `Sicherheitsprüfung`.
- OBI uses HTTP fetch against JSON-LD plus the availability API.

## Important Findings

### OBI

- Product URL does not encode selected market. Market identity comes from store APIs and pickup IDs.
- OBI product availability endpoint:
  - `/api/pdp/v1/availability/<articleNumber>?postalCode=<zip>&quantity=1&lang=de-AT`
- Required request header:
  - `obi-shop-selector: vtex`
- Also useful due flaky/cached responses:
  - `Cache-Control: no-cache`
  - `Pragma: no-cache`
  - cache-buster query param `_=${Date.now()}`
- OBI pickup stores use `pickupId`, e.g.:
  - Vösendorf: `040`
  - Wien Triester Straße: `034`
  - Wien Sankt Marx: `049`
  - Wien Hadikgasse: `038`
- The OBI API can be inconsistent if queried repeatedly without cache busting; sometimes it returns empty arrays.
- For the validation item `8598096`, direct checks currently return pickup entries for the listed markets, but `availableQuantity` is `0` even when pickup is available. So exact unit counts are not currently reliable from this API.

### Bauhaus

- Fachcentrum selection endpoint:
  - `/fachcentren/meinfachcentrum?fc=<fachcentrumId>&backUrl=/fachcentren/fachcentrensuche`
- This sets cookies like:
  - `favoriteFachcentrum=<id>`
  - `favoriteFachcentrumAnalytics=<id>|<city>|...`
- Relevant Bauhaus flags from `window.dataLayer.product`:
  - Online status: `deliverable`
  - Market/reservation status: `reservable`
- Important distinction:
  - Online availability and market availability must be shown separately.
  - Example validation item Bosch fan can be online deliverable while unavailable in Oberlaa and reservable in Brigittenau.
- Validation observed:
  - Bosch fan online: `deliverable=1`, `InStock`
  - Wien Oberlaa: `reservable=0`, unavailable for pickup/reservation
  - Wien Brigittenau: `reservable=1`, available for pickup/reservation

## Current TODOs

- TODO: Fix dashboard display inconsistency where validation markets for OBI Einhell battery may still show unavailable even though direct API probes return pickup entries for:
  - OBI Wien St. Marx, Store `049`, `1030 Wien`
  - OBI Wien Triester Straße, Store `034`, `1100 Wien`
  - OBI Wien Hadikgasse, Store `038`, `1140 Wien`
  - OBI Wien 17. Bezirk, Store `066`, `1170 Wien`
  - OBI Wien 21. Bezirk, Store `068`, `1210 Wien`
  - OBI Wien 22. Bezirk, Store `069`, `1220 Wien`
  - OBI Wien Nord, Store `048`, `1220 Wien`
  - OBI Schwechat, Store `058`, `2320 Schwechat`
  - OBI Vösendorf, Store `040`, `2334 Vösendorf`
- TODO: Re-check if the website is running old code on port `8080`; restart the dashboard before judging current behavior.
- TODO: Decide how to display OBI `availableQuantity=0` when pickup is available. Suggested display: `reservierbar, Stückzahl nicht gemeldet` instead of `0` or `-`.
- TODO: Find a more precise OBI source for exact per-market units, if one exists. Current API exposes pickup availability but not reliable unit count.
- TODO: Find a Bauhaus endpoint or browser state that exposes exact unit counts like `Wien Brigittenau (12 Stück)`. Current Playwright/HTML/dataLayer checks expose `reservable`, but not the exact count.
- TODO: Reduce Bauhaus refresh time. Current per-Fachcentrum Playwright checks are slow because every monitored market loads the product page separately.

## Validation Commands

Run syntax checks:

```bash
pixi run node --check check_availability.js
pixi run node --check server.js
```

Run one monitor check:

```bash
pixi run check-once
```

Run dashboard:

```bash
pixi run serve
```

## Latest Manual OBI Validation

Direct API probe for article `8598096` with `obi-shop-selector: vtex` and cache-buster returned pickup entries for the listed Vienna-area markets. Example Vösendorf response:

```json
{
  "pickupId": "040",
  "pickupName": "OBI Markt Vösendorf",
  "availableQuantity": 0,
  "fulfillmentOption": "Reservieren und Abholen (40)",
  "shippingMethod": "Pickup",
  "shippingEstimateDate": "2026-06-30T10:00:00+02:00"
}
```

Interpretation: pickup/reservation is available, but exact unit count is not reported by this API.
