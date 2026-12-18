"""HarvestMesh FastAPI Backend — Spoilage Risk, Voice Intent, DBSCAN Geo-Pooling & Digital Receipts."""

from datetime import datetime, timezone
import hashlib
import json
import math
import re
from typing import List, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

app = FastAPI(
    title="HarvestMesh API",
    description="AI Spoilage Telemetry & Micro-Lot Pooling API for Rural Agricultural Supply Chains",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

CROPS = {
    "Tomato": {"base_hours": 48, "q10": 2.2, "price_per_kg": 26, "spot_per_kg": 19, "opt_temp": 12},
    "Spinach": {"base_hours": 24, "q10": 2.6, "price_per_kg": 34, "spot_per_kg": 23, "opt_temp": 4},
    "Okra": {"base_hours": 40, "q10": 2.1, "price_per_kg": 38, "spot_per_kg": 28, "opt_temp": 10},
    "Banana": {"base_hours": 96, "q10": 1.8, "price_per_kg": 32, "spot_per_kg": 24, "opt_temp": 14},
    "Mango": {"base_hours": 84, "q10": 1.9, "price_per_kg": 75, "spot_per_kg": 54, "opt_temp": 13},
    "Onion": {"base_hours": 240, "q10": 1.35, "price_per_kg": 24, "spot_per_kg": 18, "opt_temp": 18},
}


class VoiceParseRequest(BaseModel):
    transcript: str
    default_village: str = "Baramati"


class SpoilageRequest(BaseModel):
    crop: str = "Tomato"
    temp_c: float = 31.0
    humidity_pct: float = 58.0


class FarmLot(BaseModel):
    id: int
    farmer: str
    village: str
    crop: str
    qty_kg: float = Field(gt=0)
    lat: float
    lng: float


class ClusterRequest(BaseModel):
    farms: List[FarmLot]
    eps_km: float = 35.0
    min_pts: int = 2


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "HarvestMesh API", "timestamp": datetime.now(timezone.utc).isoformat()}


@app.post("/api/parse-voice")
def parse_voice(req: VoiceParseRequest):
    text = req.transcript.lower()
    qty_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:kg|kilo|kilos|kilogram|quintal|किलो|क्विंटल)?", text)
    qty = round(float(qty_match.group(1))) if qty_match else 120
    if ("quintal" in text or "क्विंटल" in text) and qty < 30:
        qty *= 100

    crop = "Tomato"
    crop_patterns = [
        ("Spinach", r"spinach|palak|पालक"),
        ("Onion", r"onion|pyaz|kanda|प्याज|कांदा"),
        ("Okra", r"okra|bhindi|bhendi|भिंडी"),
        ("Banana", r"banana|kela|केला|केळी"),
        ("Mango", r"mango|aam|amba|आम|आंबा"),
        ("Tomato", r"tomato|tamatar|टमाटर|टोमॅटो"),
    ]
    for name, pat in crop_patterns:
        if re.search(pat, text):
            crop = name
            break

    village = req.default_village
    for v in ["Baramati", "Indapur", "Saswad", "Daund", "Jejuri", "Phaltan"]:
        if v.lower() in text:
            village = v
            break

    return {"crop": crop, "qty_kg": qty, "village": village}


@app.post("/api/spoilage-risk")
def spoilage_risk(req: SpoilageRequest):
    meta = CROPS.get(req.crop, CROPS["Tomato"])
    temp_diff = max(0.0, req.temp_c - meta["opt_temp"])
    decay_factor = meta["q10"] ** (temp_diff / 10.0)
    humidity_penalty = 1.18 if req.humidity_pct > 72 else 1.0
    safe_hours = max(6, round(meta["base_hours"] / (decay_factor * humidity_penalty)))
    risk_score = min(98, max(14, round(100 - (safe_hours / 120.0) * 85)))
    level = "high" if risk_score >= 70 else ("med" if risk_score >= 45 else "low")
    return {
        "crop": req.crop,
        "safe_uncooled_hours": safe_hours,
        "risk_score": risk_score,
        "risk_level": level,
    }


@app.post("/api/cluster")
def cluster_farms(req: ClusterRequest):
    farms = req.farms
    n = len(farms)
    visited = set()
    assigned = set()
    clusters: List[List[FarmLot]] = []
    noise: List[FarmLot] = []

    def region_query(idx: int) -> List[int]:
        return [
            j
            for j in range(n)
            if haversine_km(farms[idx].lat, farms[idx].lng, farms[j].lat, farms[j].lng) <= req.eps_km
        ]

    for i in range(n):
        if i in visited:
            continue
        visited.add(i)
        neighbors = region_query(i)
        if len(neighbors) < req.min_pts:
            noise.append(farms[i])
            continue
        cluster: List[FarmLot] = []
        queue = list(neighbors)
        while queue:
            curr = queue.pop(0)
            if curr not in visited:
                visited.add(curr)
                cn = region_query(curr)
                if len(cn) >= req.min_pts:
                    for x in cn:
                        if x not in queue:
                            queue.append(x)
            if curr not in assigned:
                assigned.add(curr)
                cluster.append(farms[curr])
        clusters.append(cluster)

    if noise:
        clusters.append(noise)

    result = []
    for idx, grp in enumerate(clusters):
        total_kg = sum(f.qty_kg for f in grp)
        payload = {
            "lot_id": f"LOT-HM-{101 + idx}",
            "total_kg": total_kg,
            "farmers": [f.model_dump() for f in grp],
        }
        digest = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        payload["integrity_hash"] = digest
        result.append(payload)

    return {"clusters": result, "cluster_count": len(result)}
