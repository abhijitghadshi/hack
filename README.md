# HarvestMesh — Full-Stack Rural Agri-Supply Prototype

> **AI-Driven Spoilage Telemetry & Micro-Lot Pooling for Resilient Rural Agricultural Supply Chains**  
> Built for **Adaptics — Open Innovation Hackathon (Round 2 Prototype)**

## Problem
Smallholder farmers lose **20–30% of perishable produce** post-harvest and **30–40% of potential margin** due to fragmented 50–150 kg lots, zero pre-harvest shelf-life visibility, uncoordinated transport, and cash-only trades without credit history.

## Full-Stack Architecture
- **Frontend (`index.html`, `styles.css`, `app.js`)**:
  - Vernacular Voice-First Intake (`English`, `हिन्दी`, `मराठी` via Web Speech API + NLP intent parser)
  - Live `Open-Meteo` Weather + Biological $Q_{10}$ Decay Telemetry & `Chart.js` Cold-Hub Curve
  - Interactive `Leaflet.js` Cluster Map with live `OSRM` road polylines & click-to-drop farm pins
  - Auto-connects to the FastAPI + SQLite REST API when hosted full-stack, with seamless client-side fallback for static hosts
- **Backend (`backend/main.py`, `backend/db.py`)**:
  - Python **FastAPI** + **SQLite** persistent database (`farms` & `ledger` tables)
  - REST endpoints: `GET /api/health`, `GET/POST/DELETE /api/farms`, `POST /api/optimize` (DBSCAN + OSRM), `POST /api/dispatch` (`SHA-256` receipt generation), `GET /api/ledger`, `POST /api/parse-voice`, `POST /api/spoilage-risk`, `POST /api/reset`
  - Auto-generated OpenAPI / Swagger docs at `/docs`

## Repository Structure
```text
├── index.html               # Interactive HarvestMesh Web UI
├── styles.css               # Responsive Agri-Tech styling
├── app.js                   # Frontend controller (FastAPI client + static fallback)
├── backend/
│   ├── main.py              # FastAPI server, DBSCAN + OSRM engine, static file host
│   ├── db.py                # SQLite persistence & demo seeding
│   └── requirements.txt     # Python backend dependencies
├── requirements.txt         # Root requirements wrapper for Render/Railway
├── render.yaml              # One-click Render full-stack deployment blueprint
└── README.md
```

## Run Full-Stack Locally
```bash
pip install -r requirements.txt
uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```
- **App URL:** `http://127.0.0.1:8000`
- **API Docs (Swagger):** `http://127.0.0.1:8000/docs`

## Deploy Publicly
- **Full-Stack (Render):** Connect `https://github.com/abhijitghadshi/hack` on [Render](https://dashboard.render.com) — `render.yaml` & `requirements.txt` are preconfigured.
- **Static Frontend (Netlify Drop / Vercel):** Drag `C:\Users\Lenovo\Desktop\prototype` to `https://app.netlify.com/drop` or import the repo on Vercel.
