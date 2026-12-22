# Dropkey — Full UI/UX & Frontend Architecture Spec
*Prepared by Uxui for Stellar Hacks: Full Orbit (joint design package with Graphic Design, for funkchan's approval before engineering starts).*

## 1. Product Vision & UX Principles
- **What it is:** Permissionless, zero-wallet payment-claims & payout app on Stellar (consumer & SMB counterpart to Stellar's enterprise SDP). Send USDC / EURC / XLM by link or QR; recipients claim in 1 tap with a WebAuthn Passkey (zero wallet install, zero gas via relayer). Creators get optional **Blend v2.1** yield while unclaimed and **Protocol 30 ML-DSA-65 post-quantum** vault/clawback protection.
- **Core UX bar (9/10–10/10):**
  1. **Zero-jargon consumer claim path:** Recipients never see "Soroban", "XDR", "trustline", or "gas" on the primary CTA. They see a tactile sealed Drop Card, exact amount, sender note, and one unmistakable button: **`Claim $50.00 with Passkey`**.
  2. **Progressive technical trust:** Blend v2.1 live yield, Protocol 30 ML-DSA-65 post-quantum protection, gasless relayer, and Stellar Expert tx receipts are surfaced cleanly as verifiable badges and expandable on-chain proofs — unmistakable to hackathon judges and SMB users without cluttering the consumer moment.
  3. **Minimal text, zero fine-print clutter:** Plain language, specific verb+object buttons, generous spacing, tabular numerals (`font-variant-numeric: tabular-nums`) on all money, counts, and timers.
  4. **Surface & theme rule:** Never bright `#FFFFFF` backgrounds in light mode (warm tactile stone/ivory/linen canvas in light mode, or rich elevated slate/obsidian in dark mode — exact palette & typography owned by Graphic Design). Full 3-tier W3C Design Tokens (`primitive → semantic → component`) with WCAG 2.2 AA/AAA contrast (≥4.5:1 text, ≥3:1 UI/focus).
  5. **Security & crypto hygiene:** Browse and configure without connecting a wallet; connect only at `Fund & Create Drop`. Plain-language confirmation previews for every on-chain action. BigInt math only (never floats). WebAuthn, ML-DSA-65 signing, relayer endpoints, CSP, and wallet packages go through **Sciath** (security) and **Loop** (dependency check).

---

## 2. Information Architecture & Routes
Clean, focused navigation with **at most 3 top-level creator items** and **zero nav clutter on the Claim Page**:

| Route | Purpose | Header Chrome |
|---|---|---|
| `/` | **Create Drop** (starts directly in the 2×2 Occasion Picker — no marketing wall) | Dropkey logo · `Create` · `Dashboard` · `Your Claims` · Wallet pill (connect on demand) |
| `/claim/[id]` | **Claim Page (The Showstopper)** | Minimal: Dropkey logo (left) + `Your Claims` pill if returning user (right). Nothing competes with the sealed card. |
| `/vault` | **Mini Passkey Vault ("Your Claims")** | Dropkey logo · `Create` · `Dashboard` · `Your Claims` (active) · Truncated Passkey account pill |
| `/dashboard` | **Creator Dashboard** | Dropkey logo · `Create` · `Dashboard` (active) · `Your Claims` · Connected creator wallet pill |

---

## 3. Screen-by-Screen Specification

### Screen 1: Create Drop (`/`)
**Layout:** Above-the-fold compact hero (*"Send money by link. Claimed in one tap."*) → **2×2 Occasion Picker** → **Split 2-Column Config + Live Claim Card Preview** (single-column with collapsible preview strip on `<768px`).

#### A. 2×2 Occasion Picker (Pre-filled Defaults + Distinct Claim Themes)
Each card shows: custom occasion icon (Graphic Design), title, 1-line use case, and subtle pre-filled chips (e.g., `7d expiry`, `Blend + PQ ON`). Selecting a card smoothly opens/updates the config form with its defaults:

| Occasion | Mode & Recipients | Default Expiry | Blend v2.1 Yield | ML-DSA-65 PQ | Extra Fields |
|---|---|---|---|---|---|
| **1. Cash Link** *(P2P & Remittance)* | 1-to-1 instant send | 7 days | Optional (OFF by default for speed, 1-click toggle) | Optional (OFF by default, 1-click toggle) | Short personal note |
| **2. Payouts & Refunds** *(Batch / Business)* | 1-to-many (CSV upload or multi-row table) | 30 days | **ON by default** | **ON by default** | Reference IDs + recipient labels + CSV template download |
| **3. Giveaway / Drop** *(Multi-Winner / First-Come)* | First `N` to claim (equal split or fixed per-winner) | 48 hours | Optional (ON when >24h) | Optional | Winner cap (`N`) + X/Discord OG share card preview |
| **4. Bounty / Reward** *(Code-Gated)* | 1-to-1 or `N` winners behind secret passcode | 14 days | **ON by default** | **ON by default** (clawback) | Passcode/secret gate (hashed client-side, never in URL) |

#### B. Streamlined Config Form (Left Column, 1-column form)
- **Asset & Amount:** Segmented asset pill (`USDC` · `EURC` · `XLM`) + oversized `tabular-nums` amount input (`inputmode="decimal"`) + quick chips (`$10`, `$25`, `$50`, `$100`). For Batch/Giveaway: shows per-claim amount and computed **Total to Fund** live.
- **Occasion-specific block:**
  - *Payouts & Refunds:* Drag-and-drop CSV zone (with instant client-side row validation, row count, total sum, and error-row highlighting) OR inline `+ Add recipient` rows (`Label / Email optional`, `Amount`, `Reference ID`).
  - *Giveaway:* Number of winners (`N`) + toggle `Equal split` vs `Fixed per winner`.
  - *Bounty:* Passcode input with show/hide toggle + strength/hint field (optional hint shown on claim card).
- **Note & Expiry:** Short note (140 chars max) + expiry preset pills (`24h` · `7d` · `14d` · `30d` · `Custom`).
- **Protection & Yield (Independent Checkboxes/Switches — never bundled):**
  - **Earn Blend v2.1 Yield while unclaimed** — shows live pool APY (e.g., `~5.2% APY`) + estimated yield over expiry window + who receives accrued yield (`Creator` default, or `Recipient` bonus for Giveaways).
  - **Protocol 30 ML-DSA-65 Post-Quantum Lock** — 1-line plain explanation (*"Quantum-resistant signature required to claw back expired funds"*).
- **Primary CTA:** Enabled button **`Fund & Create Drop — $50.00 USDC`** (if wallet not connected, opens wallet picker first, then shows plain-language tx preview: exact balance leaving, `0%` Dropkey fee, network fee, verified contract link).

#### C. Live Preview (Right Column)
- Real-time interactive preview of the **Claim Card** in the selected occasion's theme as the user types.
- For **Giveaway / Drop**, includes a 2-tab switch above the preview: `Claim Card` | `X / Discord Share Card` (1200×630 OG preview).

#### D. Share & Distribute Sheet (Post-Fund State)
- Verified Stellar Expert creation tx link.
- 1-click **Copy Claim Link**, downloadable **QR Code** (PNG/SVG with Dropkey center mark), **Share to X** / **Copy Discord Text** (Giveaway), **Download All Links CSV** (Batch Payouts), and **`View in Dashboard`** CTA.

---

### Screen 2: Claim Page (`/claim/[id]` — The Showstopper)
**Layout:** Centered single-card stage (`max-width: 440px`, fits completely above the fold on `390×844` mobile and `1280×800` desktop). No sidebar, no marketing clutter.

#### A. Sealed Card Anatomy (Top → Bottom)
1. **Top Strip:** Occasion badge (themed icon + label) on left · **Expiry Countdown** (`tabular-nums`, e.g. `6d 14h left`) on right.
2. **Hero Amount Block:**
   - Oversized `tabular-nums` amount (`$50.00`) + asset badge (`USDC`).
   - If Blend v2.1 enabled: subtle live yield pill beneath (`+$0.14 Blend yield earned` — calm tabular update, no jarring tick, static under `prefers-reduced-motion`).
3. **Context Block:**
   - Sender identity (name/handle or truncated verified Stellar address with hover full address) + personal note (or Reference ID for Payouts).
   - *Giveaway variant:* Clean slot progress bar (`12 of 25 claimed · 13 left`).
   - *Bounty variant:* Inline passcode input (`Enter claim code`, show/hide toggle, optional hint text, inline error on wrong code keeping input).
4. **Trust Micro-Badges:** Compact row: `Zero gas` · `WebAuthn Passkey` · (if enabled) `ML-DSA-65 PQ Protected`.
5. **Primary CTA:** Full-width `≥48px` height button: **`Claim $50.00 with Passkey`** (Passkey/biometric icon + exact amount).
   - Directly below CTA (1 line, muted): *"No wallet app needed · Instant on Stellar"*.

#### B. Signature Animated Unseal Sequence
- **Trigger:** User taps `Claim with Passkey` → native WebAuthn biometric sheet.
- **Motion budget:** Compositor-only (`transform`, `opacity`, `clip-path`). Full `prefers-reduced-motion: reduce` fallback (clean 150ms crossfade, zero bounce/confetti).
  1. **Authenticating (<1s):** Button shows *"Confirm with Passkey…"* + subtle seal glow.
  2. **Unsealing & Confirming (2–5s):** Card seal breaks/slides open (`350ms ease-out`), revealing the inner receipt surface with calm status *"Confirming on Stellar…"*. (Giveaway theme adds a restrained, tasteful particle burst — disabled on reduced motion.)
  3. **Claimed Receipt (Final State):**
     - Clear checkmark + **`$50.00 USDC Claimed`** + timestamp.
     - **Verified on Stellar** row: truncated tx hash (`4a8f…91c2`) + 1-click Copy + **`View on Stellar Expert ↗`**.
     - Next actions: Primary **`Open Your Claims Vault`** · Secondary **`Re-Drop a Link`**.

#### C. Complete Edge-State Inventory (Claim Page)
- **Passkey cancelled by user:** Neutral inline note (*"Passkey prompt cancelled — tap Claim whenever you're ready"*), never red error.
- **Wrong bounty code:** Inline field error (*"That code didn't match. Check with the sender and try again."*), input preserved.
- **Already claimed by this Passkey:** Shows verified receipt directly + `Open Your Claims Vault`.
- **All slots claimed (Giveaway) / Claimed by someone else:** Calm neutral card (*"All 25 spots have been claimed"*) + tx link + `Create your own Drop`.
- **Expired:** Clearly badged `Expired` with expiry timestamp; CTA disabled/replaced with *"This drop expired on Dec 28"*. (If creator connects, offers 1-click jump to Dashboard Clawback.)
- **Relayer / network failure:** Plain-language message + `Try again` button; never loses state.

---

### Screen 3: Mini Passkey Vault (`/vault` — "Your Claims")
**Audience:** Non-crypto recipients who just claimed via Passkey.
- **Unauthenticated / returning prompt:** Clean 1-tap **`Sign in with Passkey`** card explaining *"Your claims live in a Passkey-protected Stellar account on this device."*
- **Balance Header Card:**
  - Total balance in fiat (`≈ $125.14`, price source + timestamp tooltip) + per-asset chips (`USDC`, `EURC`, `XLM`, `tabular-nums`).
  - Truncated Stellar smart-account address (`GABC…7XYZ`) with **Copy** + **Stellar Expert ↗** + `Gasless` pill.
- **2 Primary Action Buttons (`48px` touch targets):**
  1. **`Send to Stellar Address`:** Slide-over/modal with Stellar `G...` address input (checksum validation, look-alike warning, optional Memo), asset + amount (`Max`), plain-language preview (*"Transactions can't be reversed. Double-check the address."*), 1-tap Passkey confirm, gasless relayer submit, verified receipt.
  2. **`Re-Drop as Link`:** Opens Create Drop pre-funded from Vault balance (still gasless via Passkey).
- **Activity Feed:** Chronological rows (Icon · Type `Claimed / Sent / Re-Dropped` · Note · Amount `tabular-nums` · Relative time with absolute hover · Stellar Expert link).
- **Empty State:** *"No claims yet. Open a Dropkey link to claim your first payment in one tap."* + `Create a Drop`.

---

### Screen 4: Creator Dashboard (`/dashboard`)
**Question Inventory:** *How much is unclaimed? How much Blend yield have I earned? Which drops are expiring or ready for ML-DSA-65 clawback? How do I share/export links?*
- **Top KPI Row (4 equal-height cards, 2×2 on mobile):**
  1. **Total Funded** (total value + active drop count)
  2. **Claim Rate** (`%` claimed + progress bar + `claimed / total` slots)
  3. **Blend v2.1 Yield Earned** (live accrued yield + weighted APY)
  4. **Ready for Clawback** (action-accented KPI when expired drops have remaining funds; clicking filters table to `Clawback Ready`)
- **Controls:** Status filter pills (`All` · `Active` · `Completed` · `Clawback Ready`) + Occasion filter + Search by note/reference ID + `+ New Drop` button.
- **Drops Table (Desktop) / Cards (Mobile):**
  - Semantic `<table>`, sticky header, sortable `aria-sort` columns, right-aligned `tabular-nums` amounts:
  - `Drop (Occasion + Note/Ref)` · `Amount` · `Progress (bar + slots)` · `Blend Yield` · `Security (ML-DSA-65 badge)` · `Status / Expiry` · `Actions (Copy Link, QR, Details, or Clawback)`.
- **Drop Detail Drawer + 1-Click ML-DSA-65 Post-Quantum Clawback:**
  - Click any row → right-hand detail drawer with full claim log (claimant address, time, Stellar Expert link), batch CSV export (for Payouts), and QR/share controls.
  - When expired with unclaimed balance: prominent **`Clawback Unclaimed Funds`** section badged **`Protocol 30 · ML-DSA-65 Post-Quantum`**.
  - **Confirmation Dialog:** Specific verb title (*"Claw back $142.38 USDC?"*), exact breakdown (`$140.00 principal + $2.38 Blend v2.1 yield → GXYZ…4ABC`), ML-DSA-65 signature step, buttons **`Claw back $142.38 USDC`** / `Cancel`, and verified Stellar Expert receipt.

---

## 4. Design System & Accessibility Requirements (For Graphic Design + Engineering)
- **3-Tier Design Tokens (`tokens.json`):** `primitive` → `semantic` (light/dark) → `component` + 4 occasion theme token maps (`theme.cash`, `theme.payout`, `theme.giveaway`, `theme.bounty`).
- **Typography:** ≤ 2 families (display/UI + crisp monospace for amounts/hashes/timers), `rem` sizing, base `16px` body (never `<14px` UI copy), `tabular-nums` everywhere numeric.
- **Touch & Responsive:** 375px mobile-first; `44px–48px` primary touch targets; `24px` minimum; `@container` queries on cards; zero horizontal scroll at `320px`.
- **Accessibility:** WCAG 2.2 AA (AAA on primary CTAs), `:focus-visible` 2px ring with ≥3:1 contrast, `prefers-reduced-motion: reduce`, `forced-colors: active` safe borders, semantic landmarks, `aria-live="polite"` for status updates (never reading every yield tick).
- **Performance:** LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1; no heavy animation libs on the critical Claim path.
