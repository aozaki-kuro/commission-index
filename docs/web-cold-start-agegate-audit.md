# Web Cold-Start Blank Pause & AgeGate Audit (`https://crystallize.cc`)

- **Date:** 2026-12-28
- **Target:** `https://crystallize.cc/` (`builtAt: 2026-12-27T13:38:35.578Z`, `dataRevision: 647508aab82ed0e8b9034026c68214205ff69c84b322e32b23af7d316a5dfcf1`)
- **Edge & Transfer:** Cloudflare (`cf-cache-status: HIT`, `content-encoding: br`, `Cache-Control: no-cache`, HTTP/2; `alt-svc: h3=":443"`)
- **Review:** Cross-checked with Astra (`gpt-6.3-astra`, medium reasoning) on both compliance and live trace findings.
- **Resolution & Follow-Up:** Implemented across PRs `#571`–`#574`; see [`docs/web-agegate-redesign-postmortem.md`](./web-agegate-redesign-postmortem.md) for the architectural selection, rejected detours, real-device mobile fixes, and 3-round desktop nudge postmortem.

## Executive Summary

1. **Do not reorder AgeGate after page content.** Rendering 18+ NSFW illustration previews before displaying the age gate violates the core premise of an age gate (zero pre-confirmation exposure of restricted content, consistent with regulatory guidance such as Ofcom's age-check principles) and degrades UX by interrupting active reading/clicking with a late modal.
2. **AgeGate is not causing the verified cold-start blank pause.** Across 21 live-production runs on `https://crystallize.cc/` (Chromium & WebKit, desktop & mobile, unthrottled fiber, 10 Mbps Wi-Fi, and 1.6 Mbps Fast 4G), the **verified** path (`hasConfirmedAge` set) had a **10–50 ms faster `FCP - TTFB`** than the unverified path and loaded **9–10 fewer resources** (zero React / Base UI hydration).
3. **Why cold-cache loads still exhibit a "full blank white pause, then everything pops in at once":**
   - **Baseline network wait before byte 1 (70–85% of desktop white time):** Cold TCP + TLS handshake (`156–209 ms`, with observed tail spikes up to `460 ms` and `2,290 ms`) plus Cloudflare edge response wait (`+80–150 ms`) produce `237–333 ms` (tail `558–2,455 ms`) of blank screen before the first HTML byte arrives.
   - **Render-blocking 72.4 KB inline `<style>` in `<head>` stops the first parseable chunk before `</head>`:** Live HTML is `452,578 B` raw and `59,917 B` on the wire (`br`, +28.6% larger than local Brotli q11's `46,596 B`). `<head>` is `84,339 B` raw (`15,555 B` at Brotli q4 vs `12,972 B` at q11). CDP `ParseHTML` traces directly show the first received HTML batch stalling at **line 171** inside the minified Tailwind `<style>` block (`13.3–24.1 KB` decoded), keeping the screen completely blank until the follow-up burst closes `</style></head>` and delivers the entire above-the-fold markup up to **line 485** (`165 KB` raw). After a `16–28 ms` initial `Layout`, Chrome commits the whole viewport in a single frame (`FP === FCP === FMP`).
   - **Perceived speed asymmetry vs. AgeGate:** Testing AgeGate often occurs on a warm H2 reload (`connectEnd = 0.1 ms`, `FCP = 138–140 ms`), and even on a cold start the AgeGate card paints immediately from inline SVG/CSS while the user's 1–3 s confirmation pause masks background font and LCP WebP loading.
   - **Secondary amplifiers:**
     - On scrolled reloads (including discarded-tab reloads), `<link rel="expect" href="#home-scroll-restore-ready" blocking="render">` + `body { opacity: 0 }` holds first paint until line 817 (`437 KB` raw), which adds only `~40 ms` on warm fiber (`FCP 116 ms`) but scales to nearly the entire HTML download time (`~960 ms`) on slow networks.
     - On Fast 4G mobile (`07_verified_cold_4g_mobile`), 3 `VeryHigh`-priority WOFF2 fonts (`69 KB`) and 4 below-the-fold `loading="lazy"` WebP images (`265 KB`, triggered early by Chromium's slow-network lazy-load margin) contend with the `fetchpriority="high"` priority WebP (`86.9 KB` at `768w`; `186 KB` on 2x Retina), stretching its download finish to `2,961 ms`. In addition, font swap at `1,723–1,787 ms` re-wrapped the mobile intro paragraph by one line and pushed the top commission image out of the `844 px` viewport.

---

## 1. Compliance & UX Assessment of AgeGate Ordering

- **Minimum bar for an 18+ NSFW site:** Restricted artwork must not be visible before or during age confirmation—not even for a single frame. UK [Ofcom age-check guidance](https://www.ofcom.org.uk/online-safety/protecting-children/age-checks-to-protect-children-online?language=en) explicitly requires restricted content to remain unseen prior to and during checks (noting also that self-attestation alone is not classified as "highly effective" age assurance where statutory obligations apply; legal applicability depends on content, audience, and jurisdiction).
- **Existing backdrop nuance:** `[data-age-gate-shield="true"]` ([AgeGateScript.astro](../apps/web/src/features/home/warning/AgeGateScript.astro)) currently uses `bg-black/25 backdrop-blur-xl`, which can still hint at silhouettes behind the modal and incurs full-viewport backdrop-blur compositing cost. If hardened, prefer an **opaque solid backdrop** (or blurred safe placeholder) across both the static shield and the adopted Base UI `AlertDialog`, rather than delaying the gate.
- **UX impact:** Showing content first and popping a blocking alert dialog mid-read or mid-click steals focus abruptly and feels broken compared with a frame-0 shield.

---

## 2. Live Production Measurement Methodology

- **Tooling:** Headless Playwright Chromium (`1.66.1`) with CDP `Tracing.start` (`devtools.timeline`, `loading`, `disabled-by-default-devtools.screenshot`) and `Network.setCacheDisabled(true)`, plus Playwright WebKit (Safari engine).
- **Cold-connection isolation:** Every scenario launched a fresh browser process (`chromium.launch` / `webkit.launch`) so DNS, TCP, TLS, H2 connection pools, and HTTP disk cache started completely cold.
- **Verified state without warming the connection:** Injected `localStorage.hasConfirmedAge = String(Date.now())` via Playwright `storageState` before navigation so no pre-flight request warmed TCP/TLS or HTTP cache.

---

## 3. Empirical Production Results (`https://crystallize.cc/`)

### 3.1 Unverified vs. Verified Comparison (Cold Cache)

| Scenario                                       | Engine   | Verified |                     TCP+TLS |                        TTFB |    `respEnd` |                         FCP |                     `FCP - TTFB` |                     Image LCP / Finish |       `load` | Resources |
| ---------------------------------------------- | -------- | -------- | --------------------------: | --------------------------: | -----------: | --------------------------: | -------------------------------: | -------------------------------------: | -----------: | --------: |
| Desktop Fiber (3 runs)                         | Chromium | `false`  |                  164–209 ms |                  259–311 ms |   296–355 ms |                  364–404 ms |     **+65–105 ms** (median +101) |                       412–512 ms (LCP) |   475–732 ms |     19–22 |
| Desktop Fiber (3 runs + 1 spike)               | Chromium | `true`   | 156–460 ms (spike 2,290 ms) | 237–558 ms (spike 2,455 ms) |   284–603 ms | 328–608 ms (spike 2,536 ms) |       **+40–91 ms** (median +50) |                       392–676 ms (LCP) | 523–1,136 ms |     11–13 |
| Wi-Fi (10 Mbps / 80 ms RTT)                    | Chromium | `false`  |                      175 ms |                      298 ms |       347 ms |                      404 ms |                    **+105.7 ms** |                           624 ms (LCP) |       873 ms |        21 |
| Wi-Fi (10 Mbps / 80 ms RTT)                    | Chromium | `true`   |                      174 ms |                      274 ms |       351 ms |                      368 ms |                     **+93.9 ms** |                           624 ms (LCP) |       889 ms |        11 |
| Fast 4G Mobile (1.6 Mbps / 150 ms)             | Chromium | `false`  |                      163 ms |                      314 ms |     1,157 ms |                      524 ms |                    **+210.3 ms** | 3,496 ms (img finish; text LCP 523 ms) |     3,894 ms |        24 |
| Fast 4G Mobile (1.6 Mbps / 150 ms)             | Chromium | `true`   |                      175 ms |                      325 ms |       958 ms |                      528 ms |                    **+202.8 ms** | 2,961 ms (img finish; text LCP 525 ms) |     2,961 ms |        14 |
| Desktop Fiber (2 runs)                         | WebKit   | `false`  |                           — |                228 / 281 ms | 281 / 350 ms |                328 / 393 ms |               **+100 / +112 ms** |                                    n/a |   767–941 ms |        21 |
| Desktop Fiber (2 runs)                         | WebKit   | `true`   |                           — |                110 / 131 ms | 156 / 183 ms |                190 / 215 ms |                 **+80 / +84 ms** |                                    n/a |   498–573 ms |        12 |
| Mobile Fiber                                   | WebKit   | `false`  |                           — |                      284 ms |       306 ms |                      346 ms |                       **+62 ms** |                                    n/a |       740 ms |        21 |
| Mobile Fiber                                   | WebKit   | `true`   |                           — |                      179 ms |       223 ms |                      221 ms |                       **+42 ms** |                                    n/a |       665 ms |        12 |
| Reload at `scrollY = 0` (warm H2, no cache)    | Chromium | `true`   |                      0.1 ms |                      104 ms |       106 ms |                      140 ms |                       **+36 ms** |                           240 ms (LCP) |       222 ms |        15 |
| Reload at `scrollY = 1410` (warm H2, no cache) | Chromium | `true`   |                      2.4 ms |                       76 ms |        80 ms |                      116 ms | **+40 ms** (blocked to line 817) |                           196 ms (LCP) |       215 ms |        36 |

### 3.2 HTML & CSS Stream Anatomy (Live `https://crystallize.cc/`)

| Segment                                                          |                     Raw Bytes | Compressed / Notes                                                                                  |
| ---------------------------------------------------------------- | ----------------------------: | --------------------------------------------------------------------------------------------------- |
| Full HTML (`/`)                                                  | 450,286 B (decoded 452,578 B) | **59,917 B** on wire (`br` via Cloudflare) vs. `46,596 B` local Brotli q11 (+28.6%)                 |
| `</head>` offset                                                 |                      84,339 B | ~`15,555 B` at Brotli q4 (vs. `12,972 B` at q11); **exceeds first parseable chunk**                 |
| Largest inline `<style>` (line 171)                              |                      72,382 B | `@layer utilities` = `60,922 B` (**666 utility classes, 287 / 43% absent from initial SSR body**)   |
| `<AgeGateScript>` + Astro island bootstrap (`<main>` -> `<h1>`)  |                      15,316 B | ~2.8 KB static shield + ~11.6 KB inline `homeClientDirective` + `<astro-island>` runtime            |
| Pre-listing islands (`Search` + `MobileTabs` + `DesktopSidebar`) |                     ~52,508 B | `SearchSpotlight` 16.7 KB, `MobileTabs` 4.2 KB, `DesktopSidebar` 31.5 KB (serialized `props` + SSR) |
| `#--------Commissions--------` start / 1st `<img>`               |         165,250 B / 166,619 B | Arrives on line 485                                                                                 |

### 3.3 Trace Evidence of the "Blank Pause -> Single-Frame Pop-In"

In `07_verified_cold_4g_mobile` (and mirrored on desktop/Wi-Fi):

1. `0.0 -> 174.8 ms`: Cold TCP + TLS handshake (blank white).
2. `174.8 -> 325.2 ms`: Request to Cloudflare edge TTFB (blank white).
3. `325.2 -> 400.9 ms`: First parseable HTML batch arrives (`ParseHTML` lines `0 -> 171`, `13,340 B` decoded) and **stops mid-`<style>`**; `<head>` is still open so Blink cannot paint.
4. `400.9 -> 499.3 ms`: Blank white wait (`+98 ms` on 4G; `+21–37 ms` on Wi-Fi) until the next data arrival closes `</style></head>` and streams lines `171 -> 485` (`151.8 KB` raw) in one burst.
5. `499.3 -> 525.0 ms`: `ParseHTML` (`2.9 ms`) + initial `Layout` (`16.0 ms`; `23–28 ms` on desktop) + paint/composite -> **entire above-the-fold viewport appears in one frame at `525 ms`**.

### 3.4 Important Analytical Caveats (Verified with Astra)

- **Zero-cache first visits vs. `Cache-Control: no-cache`:** On a truly empty browser cache, HTML must always be fetched regardless of `no-cache`. `no-cache` specifically penalizes _returning visits with a cached copy_ by forcing a revalidation round-trip.
- **CDP chunks vs. transport-level IW10:** CDP `Network.dataReceived` and `ParseHTML` prove that the initial parseable data batch fails to close `<style>` in `<head>`, and local Brotli q4 vs. q11 explains why the live edge payload is 28.6% larger than assumed. However, without packet-level `tcpdump`/qlog capture, we do not claim a strict "exact 1 RTT IW10 overflow" (Brotli flush boundaries, TLS records, H2 framing, and CDP throttling all contribute to chunk timing).
- **Budget must reach visible content, not just `</head>`:** Shrinking `</head>` alone is insufficient if `15.3 KB` raw of hidden AgeGate + Astro island bootstrap scripts still sit ahead of `<h1>`.
- **4G image finish (`2,961 ms`) vs. LCP:** Because the `1,723–1,787 ms` font swap pushed the first commission image out of the `844 px` mobile viewport, the recorded LCP candidate in `07_verified_cold_4g_mobile` remained the intro text (`525 ms`). The `2,961 ms` figure is the priority WebP's download completion time under H2 contention, not a confirmed image LCP timestamp.

---

## 4. Prioritized Optimization Plan

### P0 — Directly Shorten the Blank-Screen Pause

1. **Cut critical inline CSS and enforce a Cloudflare-realistic first-paint byte budget:**
   - Current live `<head>` is `~15.6 KB` at Brotli q4 (`72.4 KB` raw `<style>`), largely because `build.inlineStylesheets: 'always'` + `source('../')` inline all utility classes for closed modals/popovers/islands (`287 / 666` utility classes are not even present in initial SSR HTML).
   - **Target budget (approximate Cloudflare Brotli q4):**
     - Critical inline CSS: **6–8 KB**
     - Complete `</head>`: **≤ 10 KB**
     - Prefix through first visible content (`<h1>` / intro, or static AgeGate shield): **≤ 12 KB**
   - Audit with Chrome CSS Coverage + build output; keep critical layout, metric-adjusted font fallbacks, AgeGate shield, and responsive first-screen rules inline, while moving closed-modal / interactive-island CSS (Spotlight, mobile menu sheet, lightbox/notice, inactive UI states) into lazy/async stylesheets. **Do not convert the entire CSS bundle into a render-blocking external `<link rel="stylesheet">`** (that adds a cold-start blocking RTT).
2. **Stream visible static hero markup ahead of the first `<astro-island>`:**
   - Keep the `<head>` inline check and the tiny static `[data-age-gate-shield="true"]` at the top of `<main>` (preserving strict frame-0 gating).
   - Move `<AgeGateDialog client:home="age-gate" />` below `<CommissionDescription>` (or to the bottom of `<main>`) while keeping the pre-hydration shield buttons wired immediately via `mountAgeGatePreHydrationShield`. This keeps Astro's `~11.6 KB` inline island bootstrap out of the path to `<h1>` (note: public bootstrap scripts will still emit ahead of the next island unless deferred further, so pair this with CSS slimming).
3. **Add a hard JS timeout to `<link rel="expect" blocking="render">` scroll restoration:**
   - Currently, `HomePage.astro`'s `1.5 s` CSS animation (`home-scroll-restore-failsafe`) only restores `body { opacity: 1 }` and **does not remove the render-blocking `rel="expect"` link**.
   - Start a bounded `150–250 ms` timer when inserting `rel="expect"`; on timeout, remove the `<link>`, clear `data-home-scroll-restoring`, and cancel any late forced scroll so slow-network / discarded-tab reloads never stall behind byte 437 KB or jump after the user starts interacting.

### P1 — Improve Slow-Network Completion, Mobile Stability, and Returning Visits

4. **Eliminate bandwidth contention and mobile font-swap shift:**
   - Verify why 4 below-the-fold `loading="lazy"` WebP images (`265 KB`) start at `521 ms` on 4G and contend with the `fetchpriority="high"` priority WebP (`86.9 KB` / `186 KB` on 2x Retina); run an A/B trace with tighter IntersectionObserver gating for deeper cards (preserving top cards, fast scroll, and no-JS fallback).
   - Re-tune mobile fallback font metrics (or `font-display: optional` for secondary faces / reduce initial weights) to eliminate the `1,723–1,787 ms` line-wrap shift that pushed the top image below the mobile fold.
   - Audit mobile `sizes` vs. rendered width to avoid oversized Retina candidates when unnecessary.
5. **Re-evaluate HTML caching policy for returning visits (`_headers`):**
   - For returning users (who already have a cached HTML copy), moving `/` from `Cache-Control: no-cache` to a short freshness window (e.g., `max-age=60, stale-while-revalidate=300` or `max-age=0, stale-while-revalidate=...`) is the only lever that can skip the HTML network RTT entirely.
   - **Precondition:** Confirm acceptable staleness window for hiding/removing artworks, since browser-cached HTML cannot be purged via Cloudflare.

### P2 — Transport & Compression Follow-Ups

6. **HTTP/3 (QUIC) / 0-RTT / Early Hints (103):**
   - Confirm real-world H3 hit rate and DNS `HTTPS` record advertisement (`alt-svc: h3` is already present, though brand-new clients without prior connection state cannot benefit from 0-RTT).
   - Treat `103 Early Hints` cautiously: Cloudflare often skips 103 when main response headers are already cached (`CF HIT`), and responsive `imagesrcset` preloading risks fetching the wrong candidate.
7. **Pre-compressed Brotli (q11) experiment:**
   - Reducing wire HTML from `59.9 KB` to `46.6 KB` (`-22%`) is attractive, but must be validated end-to-end on Cloudflare static asset / Worker delivery (`Content-Encoding`, `Vary`, cache key, no edge re-compression, and zero added Worker TTFB).
8. **AgeGate backdrop hardening:**
   - Replace `bg-black/25 backdrop-blur-xl` on `[data-age-gate-shield]` and `AgeGateDialog` backdrop with an opaque surface to improve both compliance and GPU compositing cost on unverified loads.

---

## 5. Recommended Validation Matrix (Next Step)

Run a controlled 4-build A/B benchmark in the same cold-connection test harness (recording median and p95 across Chromium + WebKit, Fiber + 4G + scrolled reload):

1. **Baseline** (current production build).
2. **Critical CSS slimmed** (`<head>` ≤ 10 KB at Brotli q4).
3. **Critical CSS + `<AgeGateDialog>` moved after hero** (prefix to `<h1>` ≤ 12 KB).
4. **Build 3 + deferred offscreen image contention & mobile font-swap fix**.

> **Realistic expectation:** Eliminating post-TTFB render-blocking overhead can make `FCP - TTFB` nearly instantaneous (`~20–40 ms` on desktop, cutting `~100 ms` off 4G blank screen). However, on a true zero-cache cold start, the `240–330 ms` TCP/TLS + edge TTFB floor before byte 1 arrives cannot be removed by CSS or AgeGate changes alone; breaking below that floor requires transport/edge improvements (H3/QUIC) for first visits and a short browser cache / SWR policy for returning visits.
