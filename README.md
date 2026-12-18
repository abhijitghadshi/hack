# HarvestMesh

> **AI-Driven Spoilage Telemetry & Micro-Lot Pooling for Resilient Rural Agricultural Supply Chains**  
> Built for **Adaptics — Open Innovation Hackathon (Round 2 Prototype)**

## Problem
Smallholder farmers lose **20–30% of perishable yield** post-harvest and **30–40% of potential margin** due to:
1. **Blind harvest timing** with zero hyperlocal shelf-life or weather decay visibility.
2. **Fragmented 50–150 kg micro-lots** that cannot afford cold-chain transport independently.
3. **Avoidable carbon emissions & credit exclusion** from unpooled trips, food rot, and cash-only middleman trades.

## Working Prototype Features
1. **Vernacular Voice-First Intake (`Farmer Voice PWA`)**
   - Live browser speech recognition (`English`, `हिन्दी`, `मराठी`) + instant sample vernacular voice transcripts.
   - Multilingual NLP intent parser automatically extracts `{crop, quantity_kg, village}` from natural speech.
2. **Live AI Spoilage Telemetry (`Open-Meteo` + $Q_{10}$ Decay Model)**
   - Pulls real-time ambient temperature & humidity from the Open-Meteo API for each rural cluster.
   - Computes **Perishability Risk Score (0–100)**, safe uncooled hours, harvest-window guidance, and a live **Uncooled vs. Solar Cold-Hub** shelf-life curve (`Chart.js`).
3. **DBSCAN Micro-Lot Geo-Pooling & OSRM Smart Routing (`Leaflet.js`)**
   - Groups nearby smallholders into virtual co-op dispatch lots within a configurable radius (`20–55 km`).
   - Orders farm pickups and fetches real rural road polylines via **OSRM (`router.project-osrm.org`)**, routing urgent high-risk lots to **Solar Cold-Hubs** and stable lots to **B2B Wholesale Buyers**.
4. **Verifiable Digital Credit Ledger (`Web Crypto SHA-256`)**
   - Calculates transparent pro-rata farmer payouts minus shared freight.
   - Issues tamper-evident SHA-256 digital receipts (downloadable as JSON) to build formal micro-credit history.

## Repository Structure
```text
├── index.html               # Interactive HarvestMesh Web App (GitHub Pages ready)
├── styles.css               # Responsive Agri-Tech UI styling
├── app.js                   # Voice NLP, Open-Meteo, DBSCAN, OSRM routing, SHA-256 ledger
├── backend/
│   ├── main.py              # Companion Python FastAPI REST service
│   └── requirements.txt     # Backend dependencies
└── render.yaml              # Render deployment blueprint for FastAPI API
```

## Quick Start

### 1. Run Frontend Locally
Open `index.html` directly or serve via Python:
```bash
python -m http.server 8080
```
Then visit `http://localhost:8080`.

### 2. Run Optional FastAPI Backend
```bash
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

## Deploy Live URL (Zero-Cost via GitHub Pages)
1. Push this repository to `https://github.com/abhijitghadshi/hack`.
2. In GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / `/ (root)`)**.
3. Your live URL will be published at: **`https://abhijitghadshi.github.io/hack/`**.
