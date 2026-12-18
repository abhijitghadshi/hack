"""SQLite persistence layer for HarvestMesh farms and SHA-256 digital credit ledger."""

import json
from pathlib import Path
import sqlite3
from typing import Any, Dict, List

DB_PATH = Path(__file__).parent / "harvestmesh.db"

INITIAL_FARMS = [
    {"farmer": "Suresh Pawar", "village": "Baramati", "crop": "Tomato", "qty_kg": 135, "lat": 18.142, "lng": 74.552},
    {"farmer": "Anita Jadhav", "village": "Baramati", "crop": "Okra", "qty_kg": 95, "lat": 18.184, "lng": 74.615},
    {"farmer": "Vikas Kokate", "village": "Phaltan", "crop": "Tomato", "qty_kg": 160, "lat": 18.021, "lng": 74.462},
    {"farmer": "Meena Shinde", "village": "Saswad", "crop": "Spinach", "qty_kg": 85, "lat": 18.355, "lng": 74.018},
    {"farmer": "Ganesh Zagade", "village": "Jejuri", "crop": "Okra", "qty_kg": 120, "lat": 18.285, "lng": 74.148},
    {"farmer": "Prakash More", "village": "Indapur", "crop": "Onion", "qty_kg": 240, "lat": 18.122, "lng": 75.012},
    {"farmer": "Sunita Mane", "village": "Daund", "crop": "Banana", "qty_kg": 180, "lat": 18.445, "lng": 74.565},
]


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS farms (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                farmer TEXT NOT NULL,
                village TEXT NOT NULL,
                crop TEXT NOT NULL,
                qty_kg REAL NOT NULL,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS ledger (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                lot_id TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                destination TEXT NOT NULL,
                total_kg REAL NOT NULL,
                net_payout_inr INTEGER NOT NULL,
                co2_saved_kg INTEGER NOT NULL,
                shares_json TEXT NOT NULL,
                receipt_hash TEXT NOT NULL
            )
            """
        )
        count = conn.execute("SELECT COUNT(*) FROM farms").fetchone()[0]
        if count == 0:
            seed_farms(conn)


def seed_farms(conn: sqlite3.Connection) -> None:
    conn.executemany(
        "INSERT INTO farms (farmer, village, crop, qty_kg, lat, lng) VALUES (?, ?, ?, ?, ?, ?)",
        [(f["farmer"], f["village"], f["crop"], f["qty_kg"], f["lat"], f["lng"]) for f in INITIAL_FARMS],
    )


def list_farms() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT id, farmer, village, crop, qty_kg, lat, lng FROM farms ORDER BY id ASC").fetchall()
        return [
            {
                "id": r["id"],
                "farmer": r["farmer"],
                "village": r["village"],
                "crop": r["crop"],
                "qtyKg": r["qty_kg"],
                "lat": r["lat"],
                "lng": r["lng"],
            }
            for r in rows
        ]


def add_farm(farmer: str, village: str, crop: str, qty_kg: float, lat: float, lng: float) -> Dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO farms (farmer, village, crop, qty_kg, lat, lng) VALUES (?, ?, ?, ?, ?, ?)",
            (farmer, village, crop, qty_kg, lat, lng),
        )
        new_id = cur.lastrowid
        return {"id": new_id, "farmer": farmer, "village": village, "crop": crop, "qtyKg": qty_kg, "lat": lat, "lng": lng}


def delete_farm(farm_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM farms WHERE id = ?", (farm_id,))
        return cur.rowcount > 0


def reset_demo() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        conn.execute("DELETE FROM farms")
        conn.execute("DELETE FROM ledger")
        seed_farms(conn)
    return list_farms()


def list_ledger() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM ledger ORDER BY id DESC").fetchall()
        return [
            {
                "id": r["id"],
                "lotId": r["lot_id"],
                "timestamp": r["timestamp"],
                "destination": r["destination"],
                "totalKg": r["total_kg"],
                "netPayoutINR": r["net_payout_inr"],
                "co2SavedKg": r["co2_saved_kg"],
                "shares": json.loads(r["shares_json"]),
                "receiptHash": r["receipt_hash"],
            }
            for r in rows
        ]


def add_ledger_entry(entry: Dict[str, Any]) -> Dict[str, Any]:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO ledger (lot_id, timestamp, destination, total_kg, net_payout_inr, co2_saved_kg, shares_json, receipt_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                entry["lotId"],
                entry["timestamp"],
                entry["destination"],
                entry["totalKg"],
                entry["netPayoutINR"],
                entry["co2SavedKg"],
                json.dumps(entry["shares"]),
                entry["receiptHash"],
            ),
        )
    return entry
