"""HarvestMesh Full-Stack FastAPI Backend + Static Frontend Host."""

from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import re
from typing import Any, Dict, List
import urllib.request

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

try:
    from backend import db
except ImportError:
    import db

ROOT_DIR = Path(__file__).resolve().parent.parent

app = FastAPI(
    title="HarvestMesh Full-Stack API",
    description="AI Spoilage Telemetry, DBSCAN Micro-Lot Pooling & Verifiable Rural Credit Ledger",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

db.init_db()

CROPS = {
    "Tomato": {"base_hours": 48, "q10": 2.2, "price_per_kg": 26, "spot_per_kg": 19, "opt_temp": 12},
    "Spinach": {"base_hours": 24, "q10": 2.6, "price_per_kg": 34, "spot_per_kg": 23, "opt_temp": 4},
    "Okra": {"base_hours": 40, "q10": 2.1, "price_per_kg": 38, "spot_per_kg": 28, "opt_temp": 10},
    "Banana": {"base_hours": 96, "q10": 1.8, "price_per_kg": 32, "spot_per_kg": 24, "opt_temp": 14},
    "Mango": {"base_hours": 84, "q10": 1.9, "price_per_kg": 75, "spot_per_kg": 54, "opt_temp": 13},
    "Onion": {"base_hours": 240, "q10": 1.35, "price_per_kg": 24, "spot_per_kg": 18, "opt_temp": 18},
}

COLD_HUBS = [
    {"id": "hub-1", "name": "Baramati Solar Cold-Hub", "lat": 18.168, "lng": 74.595, "capacityKg": 3000},
    {"id": "hub-2", "name": "Saswad Agri-Cool Station", "lat": 18.332, "lng": 74.055, "capacityKg": 2200},
]

B2B_BUYERS = [
    {"id": "buyer-1", "name": "Pune FreshCo Wholesale Hub", "lat": 18.498, "lng": 73.882},
    {"id": "buyer-2", "name": "Indapur FPO Aggregation Yard", "lat": 18.128, "lng": 74.992},
]


class VoiceParseRequest(BaseModel):
    transcript: str
    default_village: str = "Baramati"


class SpoilageRequest(BaseModel):
    crop: str = "Tomato"
    temp_c: float = 31.0
    humidity_pct: float = 58.0


class FarmCreateRequest(BaseModel):
    farmer: str = Field(min_length=1, max_length=120)
    village: str = Field(min_length=1, max_length=120)
    crop: str = "Tomato"
    qtyKg: float = Field(gt=0, le=50000)
    lat: float
    lng: float


class OptimizeRequest(BaseModel):
    epsKm: float = Field(default=35.0, ge=5.0, le=200.0)
    tempC: float = 31.0
    humidityPct: float = 58.0


class DispatchRequest(BaseModel):
    lotId: str
    destinationName: str
    totalKg: float
    sharedFreightCost: int
    netFarmerPayout: int
    co2SavedKg: int
    members: List[Dict[str, Any]]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def compute_spoilage(crop_name: str, temp_c: float, humidity_pct: float) -> Dict[str, Any]:
    meta = CROPS.get(crop_name, CROPS["Tomato"])
    temp_diff = max(0.0, temp_c - meta["opt_temp"])
    decay_factor = meta["q10"] ** (temp_diff / 10.0)
    humidity_penalty = 1.18 if humidity_pct > 72 else 1.0
    safe_hours = max(6, round(meta["base_hours"] / (decay_factor * humidity_penalty)))
    risk_score = min(98, max(14, round(100 - (safe_hours / 120.0) * 85)))
    level = "high" if risk_score >= 70 else ("med" if risk_score >= 45 else "low")
    return {"safeHours": safe_hours, "riskScore": risk_score, "level": level}


def fetch_osrm_route(waypoints: List[Dict[str, Any]]) -> Dict[str, Any]:
    coords_str = ";".join(f"{p['lng']:.5f},{p['lat']:.5f}" for p in waypoints)
    url = f"https://router.project-osrm.org/route/v1/driving/{coords_str}?overview=full&geometries=geojson"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "HarvestMesh/2.0"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        route = data["routes"][0]
        return {
            "distanceKm": route["distance"] / 1000.0,
            "durationMin": round(route["duration"] / 60.0),
            "coords": [[lat, lng] for lng, lat in route["geometry"]["coordinates"]],
            "isRoad": True,
        }
    except Exception:
        km = 0.0
        for i in range(len(waypoints) - 1):
            km += haversine_km(waypoints[i]["lat"], waypoints[i]["lng"], waypoints[i + 1]["lat"], waypoints[i + 1]["lng"]) * 1.25
        return {
            "distanceKm": km,
            "durationMin": round((km / 38.0) * 60.0),
            "coords": [[p["lat"], p["lng"]] for p in waypoints],
            "isRoad": False,
        }


def run_dbscan(farms: List[Dict[str, Any]], eps_km: float, min_pts: int = 2) -> List[List[Dict[str, Any]]]:
    n = len(farms)
    visited = set()
    assigned = set()
    clusters: List[List[Dict[str, Any]]] = []
    noise: List[Dict[str, Any]] = []

    def region_query(idx: int) -> List[int]:
        return [
            j
            for j in range(n)
            if haversine_km(farms[idx]["lat"], farms[idx]["lng"], farms[j]["lat"], farms[j]["lng"]) <= eps_km
        ]

    for i in range(n):
        if i in visited:
            continue
        visited.add(i)
        neighbors = region_query(i)
        if len(neighbors) < min_pts:
            noise.append(farms[i])
            continue
        cluster: List[Dict[str, Any]] = []
        queue = list(neighbors)
        while queue:
            curr = queue.pop(0)
            if curr not in visited:
                visited.add(curr)
                cn = region_query(curr)
                if len(cn) >= min_pts:
                    for x in cn:
                        if x not in queue:
                            queue.append(x)
            if curr not in assigned:
                assigned.add(curr)
                cluster.append(farms[curr])
        clusters.append(cluster)

    if noise:
        clusters.append(noise)
    return clusters


def order_route_nn(farms: List[Dict[str, Any]], dest: Dict[str, Any]) -> List[Dict[str, Any]]:
    if not farms:
        return []
    remaining = sorted(
        farms,
        key=lambda f: haversine_km(f["lat"], f["lng"], dest["lat"], dest["lng"]),
        reverse=True,
    )
    ordered = [remaining.pop(0)]
    while remaining:
        last = ordered[-1]
        remaining.sort(key=lambda f: haversine_km(last["lat"], last["lng"], f["lat"], f["lng"]))
        ordered.append(remaining.pop(0))
    return ordered


# ---------------- API Routes ----------------
@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "mode": "FastAPI + SQLite",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/farms")
def get_farms():
    return {"farms": db.list_farms()}


@app.post("/api/farms")
def create_farm(req: FarmCreateRequest):
    farm = db.add_farm(req.farmer, req.village, req.crop, req.qtyKg, req.lat, req.lng)
    return {"farm": farm}


@app.delete("/api/farms/{farm_id}")
def remove_farm(farm_id: int):
    if not db.delete_farm(farm_id):
        raise HTTPException(status_code=404, detail="Farm not found")
    return {"deleted": farm_id}


@app.post("/api/reset")
def reset_data():
    farms = db.reset_demo()
    return {"farms": farms, "ledger": []}


@app.post("/api/parse-voice")
def parse_voice(req: VoiceParseRequest):
    text = req.transcript.lower()
    qty_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:kg|kilo|kilos|kilogram|quintal|किलो|क्विंटल)?", text)
    qty = round(float(qty_match.group(1))) if qty_match else 120
    if ("quintal" in text or "क्विंटल" in text) and qty < 30:
        qty *= 100

    crop = "Tomato"
    for name, pat in [
        ("Spinach", r"spinach|palak|पालक"),
        ("Onion", r"onion|pyaz|kanda|प्याज|कांदा"),
        ("Okra", r"okra|bhindi|bhendi|भिंडी"),
        ("Banana", r"banana|kela|केला|केळी"),
        ("Mango", r"mango|aam|amba|आम|आंबा"),
        ("Tomato", r"tomato|tamatar|टमाटर|टोमॅटो"),
    ]:
        if re.search(pat, text):
            crop = name
            break

    village = req.default_village
    for v in ["Baramati", "Indapur", "Saswad", "Daund", "Jejuri", "Phaltan"]:
        if v.lower() in text:
            village = v
            break

    return {"crop": crop, "qty": qty, "village": village}


@app.post("/api/spoilage-risk")
def spoilage_risk(req: SpoilageRequest):
    return compute_spoilage(req.crop, req.temp_c, req.humidity_pct)


@app.post("/api/optimize")
def optimize(req: OptimizeRequest):
    farms = db.list_farms()
    clusters = run_dbscan(farms, req.epsKm, min_pts=2)
    pool_colors = ["#1b7f5c", "#2563eb", "#d97706", "#7c3aed"]
    ledger_ids = {entry["lotId"] for entry in db.list_ledger()}

    pools = []
    for idx, members in enumerate(clusters):
        total_kg = sum(f["qtyKg"] for f in members)
        clat = sum(f["lat"] for f in members) / len(members)
        clng = sum(f["lng"] for f in members) / len(members)
        max_risk = max(compute_spoilage(f["crop"], req.tempC, req.humidityPct)["riskScore"] for f in members)

        hubs_sorted = sorted(COLD_HUBS, key=lambda h: haversine_km(clat, clng, h["lat"], h["lng"]))
        buyers_sorted = sorted(B2B_BUYERS, key=lambda b: haversine_km(clat, clng, b["lat"], b["lng"]))
        dest = hubs_sorted[0] if max_risk >= 65 else buyers_sorted[0]

        ordered_farms = order_route_nn(members, dest)
        route = fetch_osrm_route([*ordered_farms, dest])

        naive_km = sum(haversine_km(f["lat"], f["lng"], dest["lat"], dest["lng"]) * 1.25 * 2 for f in members)
        saved_km = max(4.0, naive_km - route["distanceKm"])

        gross_direct = sum(f["qtyKg"] * CROPS.get(f["crop"], CROPS["Tomato"])["price_per_kg"] for f in members)
        spot_base = sum(f["qtyKg"] * CROPS.get(f["crop"], CROPS["Tomato"])["spot_per_kg"] for f in members)
        shared_freight = round(route["distanceKm"] * 18 + 250)
        net_payout = round(max(spot_base, gross_direct - shared_freight))
        uplift_pct = round(((net_payout - spot_base) / max(1.0, spot_base)) * 100)
        spoilage_saved = round(total_kg * (0.14 if max_risk >= 65 else 0.09))
        co2_saved = round(saved_km * 0.28 + spoilage_saved * 1.9)
        lot_id = f"LOT-HM-{101 + idx}"

        pools.append(
            {
                "id": lot_id,
                "color": pool_colors[idx % len(pool_colors)],
                "members": members,
                "totalKg": total_kg,
                "destination": dest,
                "destType": "Solar Cold-Hub" if max_risk >= 65 else "B2B Buyer",
                "route": route,
                "naiveKm": naive_km,
                "savedKm": saved_km,
                "grossDirect": gross_direct,
                "sharedFreightCost": shared_freight,
                "netFarmerPayout": net_payout,
                "upliftPct": uplift_pct,
                "spoilageSavedKg": spoilage_saved,
                "co2SavedKg": co2_saved,
                "maxRisk": max_risk,
                "dispatched": lot_id in ledger_ids,
            }
        )

    return {"pools": pools}


@app.get("/api/ledger")
def get_ledger():
    return {"ledger": db.list_ledger()}


@app.post("/api/dispatch")
def dispatch_lot(req: DispatchRequest):
    timestamp = datetime.now(timezone.utc).isoformat()
    shares = []
    for m in req.members:
        ratio = m["qtyKg"] / max(1.0, req.totalKg)
        gross = m["qtyKg"] * CROPS.get(m["crop"], CROPS["Tomato"])["price_per_kg"]
        freight_share = round(req.sharedFreightCost * ratio)
        shares.append(
            {
                "farmer": m["farmer"],
                "village": m["village"],
                "crop": m["crop"],
                "qtyKg": m["qtyKg"],
                "netPayoutINR": max(0, round(gross - freight_share)),
                "freightDeductionINR": freight_share,
            }
        )

    payload = {
        "lotId": req.lotId,
        "timestamp": timestamp,
        "destination": req.destinationName,
        "totalKg": req.totalKg,
        "netPayoutINR": req.netFarmerPayout,
        "shares": shares,
    }
    receipt_hash = hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()
    entry = {
        "lotId": req.lotId,
        "timestamp": timestamp,
        "destination": req.destinationName,
        "totalKg": req.totalKg,
        "netPayoutINR": req.netFarmerPayout,
        "co2SavedKg": req.co2SavedKg,
        "shares": shares,
        "receiptHash": receipt_hash,
    }
    db.add_ledger_entry(entry)
    return {"receipt": entry}


# ---------------- Static Frontend Serving ----------------
@app.get("/")
def serve_index():
    return FileResponse(ROOT_DIR / "index.html")


@app.get("/styles.css")
def serve_css():
    return FileResponse(ROOT_DIR / "styles.css", media_type="text/css")


@app.get("/app.js")
def serve_js():
    return FileResponse(ROOT_DIR / "app.js", media_type="application/javascript")
