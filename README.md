<div align="center">

<img src="docs/banner-16x9.jpg" alt="LaukSiapa — Split any Malaysian bill, exact to the sen" width="100%" />

<br />

# LaukSiapa

**Split any Malaysian mamak or restaurant receipt by what you actually ate — zero login, exact 10% Service Charge, 6% SST, and Bank Negara 5-sen rounding, settled via DuitNow QR in under 60 seconds.**

<p>
  <a href="https://lauk-nya-siapa-ye.vercel.app/"><img src="https://img.shields.io/badge/Live%20Demo-lauk--nya--siapa--ye.vercel.app-0F766E?style=for-the-badge" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Next.js-App%20Router-111111?style=for-the-badge&logo=nextdotjs" alt="Next.js" />
  <img src="https://img.shields.io/badge/TypeScript-98%25-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Supabase-Realtime-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/ILMUcode-Jom%20Bina%202026-0F766E?style=for-the-badge" alt="ILMUcode Jom Bina" />
</p>

<p>
  <a href="https://lauk-nya-siapa-ye.vercel.app/">Live App</a>
  &nbsp;&middot;&nbsp;
  <a href="#-try-it-in-30-seconds-judge-guide">Judge Guide</a>
  &nbsp;&middot;&nbsp;
  <a href="#-why-lauksiapa">Why LaukSiapa</a>
  &nbsp;&middot;&nbsp;
  <a href="#-architecture">Architecture</a>
  &nbsp;&middot;&nbsp;
  <a href="#-real-user-proof">Real-User Proof</a>
  &nbsp;&middot;&nbsp;
  <a href="#-local-development">Local Setup</a>
</p>

</div>

---

## Try It in 30 Seconds (Judge Guide)

1. Open **[https://lauk-nya-siapa-ye.vercel.app/](https://lauk-nya-siapa-ye.vercel.app/)** on mobile or desktop — **zero login or app install**.
2. Tap **"Cuba Bil Demo"** (or upload/snap any Malaysian receipt photo to auto-extract dishes, prices, 10% Service Charge, and 6% SST).
3. Pick or add your name in the room and **tap the dishes** you ate (or tap **Kongsi** on shared items like *Teh Tarik* or *Ayam Goreng*).
4. Switch to **Status Bayar** or tap **Bayar Sekarang** to view your exact share (with Bank Negara 5-sen rounding), scan the host's **DuitNow QR** / copy bank details, and tap **Saya Dah Bayar**.

---

## Why LaukSiapa?

| Pain Point | Calculator / WhatsApp | LaukSiapa |
| :--- | :--- | :--- |
| **Account Friction** | Requires app install or sign-up | **Zero login** — opens straight from a link |
| **Long Mamak Receipts** | Manual line-by-line typing | **Multi-photo receipt extraction** |
| **10% SC + 6% SST** | Rough guesses or uneven splits | **Proportional tax allocation per dish** |
| **BNM 5-Sen Rounding** | Totals drift by a few sen | **Largest-Remainder math — zero drift** |
| **Shared *Kongsi* Dishes** | Messy mental division | **One-tap Kongsi & multi-qty steppers** |
| **Settlement** | Chasing amounts in group chat | **DuitNow QR + live `Status Bayar` ledger** |

---

## Key Features

- **Scan-First Receipt Parsing:** Upload one or multiple photos of a Malaysian receipt to extract line items, quantities, prices, Service Charge (10%), and SST (6%) — or edit manually.
- **Tap-the-Dish Claiming & Kongsi Splitting:** Guests claim their own items in seconds with multi-qty steppers and proportional shared-dish (*kongsi*) splitting.
- **Exact Malaysian Tax & 5-Sen Rounding Math:** Proportional tax allocation and Bank Negara Malaysia 5-sen rounding with zero-drift reconciliation so individual shares always sum to the exact receipt total.
- **Live Sync & Host-Protected Controls:** Real-time Supabase room updates, signed host-token protection (`403` guard on destructive actions), and duplicate-name safeguards.
- **One-Tap Settlement:** Built-in Malaysian bank selector, DuitNow QR display, WhatsApp share link, EN/BM bilingual UI, and live `Status Bayar` tracking.

---

## Architecture

```mermaid
flowchart LR
    A["Receipt Photo(s)"] --> B["AI Extraction (Items + 10% SC + 6% SST)"]
    B --> C["Supabase Realtime Split Room"]
    C --> D["Guests Tap Dishes & Kongsi Items"]
    D --> E["Largest-Remainder 5-Sen Rounding"]
    E --> F["DuitNow QR & Status Bayar Ledger"]
```

### Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js (App Router), React, TypeScript, Tailwind CSS |
| **Database & Realtime** | Supabase (PostgreSQL + Realtime) |
| **Receipt Extraction** | Gemini API (`ILMU Vision` / AI receipt parsing) |
| **QA & Tooling** | Vitest (`npm test`), TypeScript (`tsc --noEmit`), ESLint (`npm run lint`) |

---

## Real-User Proof

Tested live at a Malaysian dinner on **8 December 2026** using the production deployment (**[lauk-nya-siapa-ye.vercel.app](https://lauk-nya-siapa-ye.vercel.app/)**):

<p align="center">
  <img src="docs/real-user-proof.jpg" alt="Friends using LaukSiapa live at dinner" width="760" />
</p>

- Friends opened the shared room link directly in their mobile browsers with **0 sign-ups or app installs**, tapped their own dishes, and settled exact shares via **DuitNow QR** on the spot.

---

## Local Development

```bash
npm install
npm run dev
```

Run checks:

```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
```

---

<div align="center">
  Built for <strong>ILMUcode: Jom Bina (December 2026)</strong> by <strong>Team Vibe Final Boss</strong>.
</div>
