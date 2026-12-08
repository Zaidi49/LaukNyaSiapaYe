# LaukSiapa

**Split any Malaysian restaurant or mamak receipt by what you actually ate — zero login, exact 10% service charge, 6% SST, and 5-sen Bank Negara rounding, settled via DuitNow QR or bank transfer in under 60 seconds.**

- **Live App (Zero Login):** https://lauk-nya-siapa-ye.vercel.app
- **Event:** ILMUcode: Jom Bina (December 2026)

---

## Try It in 30 Seconds (Judge Guide)

1. Open **https://lauk-nya-siapa-ye.vercel.app** on mobile or desktop (no sign-up required).
2. Tap **"Cuba Bil Demo"** (or upload/snap any receipt photo to auto-extract items, prices, 10% Service Charge, and 6% SST).
3. In the split room, pick or add your name in the avatar strip and **tap any dish card** you ate (or tap **Kongsi** on shared dishes like *Teh Tarik* or *Ayam Goreng*).
4. Switch to **Status Bayar** or tap **Bayar Sekarang** to view your exact share (down to Bank Negara 5-sen rounding), scan the host's **DuitNow QR** / copy bank details, and mark **Saya Dah Bayar**.

---

## Key Features

- **Scan-First Receipt Parsing:** Upload or snap a Malaysian receipt to automatically extract line items, quantities, prices, Service Charge (10%), and SST (6%) — or type/edit manually.
- **Tap-the-Dish Claiming & Kongsi Splitting:** Guests tap dishes to claim them with zero friction, adjust multi-qty steppers, or split shared dishes (*kongsi*) proportionally.
- **Exact Malaysian Tax & 5-Sen Rounding Math:** Proportional tax allocation and Bank Negara Malaysia 5-sen rounding with zero-drift reconciliation so individual shares always sum to the exact receipt total.
- **Live Sync & Host-Protected Controls:** Real-time room updates, signed host-token protection (`403` guard on destructive actions), and duplicate-name safeguards.
- **One-Tap Settlement:** Built-in Malaysian bank selector, DuitNow QR display, WhatsApp share link, and live `Status Bayar` ledger.

---

## Tech Stack

- **Framework:** Next.js (App Router), React, TypeScript, Tailwind CSS
- **Database & Realtime:** Supabase (PostgreSQL + Realtime)
- **Receipt OCR / AI Extraction:** Gemini API
- **Testing & QA:** Vitest (`npm test`), TypeScript (`tsc --noEmit`), ESLint (`npm run lint`)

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

## Real-User Proof

Tested live at a Malaysian dinner on **8 December 2026** using the production deployment (**https://lauk-nya-siapa-ye.vercel.app**):

![Friends using LaukSiapa live at dinner](docs/real-user-proof.jpg)

- Multiple friends opened the shared room link directly in their mobile browsers with **zero sign-up or app install**, tapped their own dishes, and settled exact shares via **DuitNow QR** on the spot.
