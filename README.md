# FixCall – Voice-First Maintenance Assistant

Maintenance assistant for PG / hostel / rental villa owners in India who manage 60+ rooms across multiple buildings. Speak a repair request → FixCall understands it, confirms it, simulates a phone call to the right tradesman, and books the job.

## Quick Start

```bash
docker compose up --build
```

Open **http://localhost:3000** in Chrome.

> **Voice works best in Chrome** (desktop or Android). Safari and Firefox have limited Web Speech API support.

## Without Docker

```bash
npm install
node server.js
```

Then open http://localhost:3000.

## Optional AI key

The app uses a built-in rule-based parser by default and works with zero config. To enable smarter (AI-powered) parsing, copy `.env.example` → `.env` and add your key.

## Features

- **Voice input** — speak in English, Tamil, or Tanglish; language toggle (EN / TA)
- **Smart parser** — extracts building, room, trade, time, and urgency from natural speech, including Tamil/Hindi keywords (`naalaiku`, `thanni`, `aagala`, `udane`, …)
- **Fuzzy building match** — recognises "Thorai", "Velacheri", "Adaya", etc.
- **Confirm screen** — spoken summary + tappable chips if something is missing
- **Voice confirmation** — say "yes / aamam / haan" or "no / cancel" to respond
- **Simulated call** — FixCall speaks the job brief to the tradesman (Tamil or English based on their language preference); listens for their reply
- **Auto-fallback** — if declined or no reply in 20 s, tries the next available tradesman with the same trade
- **WhatsApp-style booking card** — shows confirmed time and estimated cost
- **Jobs list** — filter by building & status; "Mark Done" button
- **Text fallback** — after 2 mic failures, shows a text input; non-Chrome browsers always see text input

## Demo buildings & team

| Name | Trade | Language | Buildings |
|------|-------|----------|-----------|
| Ravi | AC mechanic | Tamil | All |
| Kumar | Electrician | Tamil | All |
| Selvam | Plumber | Tamil | Adyar, Velachery |
| Lakshmi | Housekeeping | Tamil | Adyar, Thoraipakkam |
| Murugan | Carpenter | Tamil | Velachery, Thoraipakkam |
| Arjun | Security / CCTV / Wi-Fi | Hindi | All |
