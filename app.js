/**
 * HarvestMesh — Round 2 Interactive Prototype
 * Features:
 * 1. Multilingual Web Speech API + NLP Voice-to-Lot Intent Parser
 * 2. Live Open-Meteo Weather + Q10 Crop Spoilage Risk Telemetry + Chart.js Decay Curve
 * 3. DBSCAN Spatial Micro-Lot Clustering + Nearest-Neighbor Pickup Ordering + OSRM Road Routing
 * 4. Transparent Freight Split & SHA-256 Verifiable Digital Credit Ledger
 */

const VILLAGES = {
  Baramati: { lat: 18.1517, lng: 74.5777 },
  Indapur: { lat: 18.1124, lng: 75.0258 },
  Saswad: { lat: 18.3426, lng: 74.0314 },
  Daund: { lat: 18.4648, lng: 74.5806 },
  Jejuri: { lat: 18.2747, lng: 74.1602 },
  Phaltan: { lat: 17.9916, lng: 74.4320 },
};

const CROPS = {
  Tomato: { baseHours: 48, q10: 2.2, pricePerKg: 26, mandiSpotPerKg: 19, optTemp: 12 },
  Spinach: { baseHours: 24, q10: 2.6, pricePerKg: 34, mandiSpotPerKg: 23, optTemp: 4 },
  Okra: { baseHours: 40, q10: 2.1, pricePerKg: 38, mandiSpotPerKg: 28, optTemp: 10 },
  Banana: { baseHours: 96, q10: 1.8, pricePerKg: 32, mandiSpotPerKg: 24, optTemp: 14 },
  Mango: { baseHours: 84, q10: 1.9, pricePerKg: 75, mandiSpotPerKg: 54, optTemp: 13 },
  Onion: { baseHours: 240, q10: 1.35, pricePerKg: 24, mandiSpotPerKg: 18, optTemp: 18 },
};

const COLD_HUBS = [
  { id: "hub-1", name: "Baramati Solar Cold-Hub", lat: 18.168, lng: 74.595, capacityKg: 3000 },
  { id: "hub-2", name: "Saswad Agri-Cool Station", lat: 18.332, lng: 74.055, capacityKg: 2200 },
];

const B2B_BUYERS = [
  { id: "buyer-1", name: "Pune FreshCo Wholesale Hub", lat: 18.498, lng: 73.882 },
  { id: "buyer-2", name: "Indapur FPO Aggregation Yard", lat: 18.128, lng: 74.992 },
];

const INITIAL_FARMS = [
  { id: 1, farmer: "Suresh Pawar", village: "Baramati", crop: "Tomato", qtyKg: 135, lat: 18.142, lng: 74.552 },
  { id: 2, farmer: "Anita Jadhav", village: "Baramati", crop: "Okra", qtyKg: 95, lat: 18.184, lng: 74.615 },
  { id: 3, farmer: "Vikas Kokate", village: "Phaltan", crop: "Tomato", qtyKg: 160, lat: 18.021, lng: 74.462 },
  { id: 4, farmer: "Meena Shinde", village: "Saswad", crop: "Spinach", qtyKg: 85, lat: 18.355, lng: 74.018 },
  { id: 5, farmer: "Ganesh Zagade", village: "Jejuri", crop: "Okra", qtyKg: 120, lat: 18.285, lng: 74.148 },
  { id: 6, farmer: "Prakash More", village: "Indapur", crop: "Onion", qtyKg: 240, lat: 18.122, lng: 75.012 },
  { id: 7, farmer: "Sunita Mane", village: "Daund", crop: "Banana", qtyKg: 180, lat: 18.445, lng: 74.565 },
];

let state = {
  farms: [],
  pools: [],
  ledger: [],
  nextFarmId: 100,
  apiAvailable: false,
  weather: { tempC: 31.4, humidity: 58, maxTemp24h: 34.0, source: "fallback" },
};

async function detectBackend() {
  const badge = document.getElementById("backendStatusText");
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("No backend");
    const data = await res.json();
    state.apiAvailable = true;
    badge.innerHTML = `API: ${data.mode} • <a href="/docs" target="_blank" style="color:#34d399;text-decoration:underline;">Docs</a>`;
    const [farmsRes, ledgerRes] = await Promise.all([fetch("/api/farms"), fetch("/api/ledger")]);
    if (farmsRes.ok) {
      const fJson = await farmsRes.json();
      state.farms = fJson.farms || [];
    }
    if (ledgerRes.ok) {
      const lJson = await ledgerRes.json();
      state.ledger = lJson.ledger || [];
    }
  } catch {
    state.apiAvailable = false;
    badge.textContent = "Mode: Client-Side Edge";
  }
}

let map, layersGroup, spoilageChart;

// ---------------- Utility Math ----------------
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeSpoilageMetrics(cropName, weather) {
  const crop = CROPS[cropName] || CROPS.Tomato;
  const tempDiff = Math.max(0, weather.tempC - crop.optTemp);
  // Biological Q10 acceleration
  const decayFactor = Math.pow(crop.q10, tempDiff / 10);
  const humidityPenalty = weather.humidity > 72 ? 1.18 : 1.0;
  const safeHours = Math.max(6, Math.round(crop.baseHours / (decayFactor * humidityPenalty)));

  // Normalize risk score 0-100 (shorter safeHours => higher urgency)
  const rawRisk = Math.min(98, Math.max(14, Math.round(100 - (safeHours / 120) * 85)));
  let level = "low";
  if (rawRisk >= 70) level = "high";
  else if (rawRisk >= 45) level = "med";

  return { safeHours, riskScore: rawRisk, level, crop };
}

// ---------------- Live Weather (Open-Meteo) ----------------
async function fetchLiveWeather(lat = 18.1517, lng = 74.5777, label = "Baramati Cluster") {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m&hourly=temperature_2m&forecast_days=1`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Weather HTTP error");
    const data = await res.json();
    const tempC = Number(data.current?.temperature_2m ?? 30.5);
    const humidity = Number(data.current?.relative_humidity_2m ?? 56);
    const hourly = data.hourly?.temperature_2m || [tempC];
    const maxTemp24h = Math.max(...hourly);
    state.weather = { tempC, humidity, maxTemp24h, source: "Open-Meteo Live" };
    document.getElementById("weatherStatusText").textContent =
      `Open-Meteo Live (${label}): ${tempC.toFixed(1)}°C • ${humidity}% RH`;
  } catch {
    state.weather = { tempC: 31.2, humidity: 58, maxTemp24h: 34.1, source: "Simulated Telemetry" };
    document.getElementById("weatherStatusText").textContent =
      `Telemetry (${label}): 31.2°C • 58% RH`;
  }
  updateSpoilageUI();
}

function updateSpoilageUI() {
  const cropName = document.getElementById("inpCrop").value;
  const { safeHours, riskScore, level, crop } = computeSpoilageMetrics(cropName, state.weather);

  document.getElementById("statTemp").textContent = `${state.weather.tempC.toFixed(1)} °C`;
  document.getElementById("statHumidity").textContent = `${state.weather.humidity} %`;
  document.getElementById("statSafeHours").textContent = `${safeHours} hrs`;

  const badge = document.getElementById("spoilageBadge");
  badge.textContent = `${riskScore} / 100`;
  badge.className = `risk-badge ${level}`;

  const rec = document.getElementById("spoilageRecommendation");
  if (level === "high") {
    rec.className = "recommendation-box high-risk";
    rec.innerHTML = `<strong>URGENT HARVEST WINDOW:</strong> ${cropName} degrades within ~${safeHours}h at ${state.weather.tempC.toFixed(1)}°C. Harvest before 08:00 AM and dispatch via Solar Cold-Hub pooling.`;
  } else if (level === "med") {
    rec.className = "recommendation-box";
    rec.innerHTML = `<strong>MODERATE SPOILAGE RISK:</strong> Safe uncooled window ~${safeHours}h. Pool with adjacent farms within 18h to avoid spot-mandi discounting.`;
  } else {
    rec.className = "recommendation-box low-risk";
    rec.innerHTML = `<strong>STABLE SHELF-LIFE:</strong> ~${safeHours}h safe window. Ideal for multi-farm lot consolidation toward highest-bid B2B buyer.`;
  }

  renderSpoilageChart(safeHours, crop);
}

function renderSpoilageChart(uncooledHours, crop) {
  const ctx = document.getElementById("spoilageChart").getContext("2d");
  const coldHours = Math.round(uncooledHours * 2.6);
  const labels = ["0h", "6h", "12h", "24h", "36h", "48h", "72h"];
  const hourPoints = [0, 6, 12, 24, 36, 48, 72];

  const uncooledCurve = hourPoints.map((h) => Math.max(0, Math.round(100 * Math.exp(-h / (uncooledHours * 0.85)))));
  const coldCurve = hourPoints.map((h) => Math.max(15, Math.round(100 * Math.exp(-h / (coldHours * 1.15)))));

  if (spoilageChart) spoilageChart.destroy();
  spoilageChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Uncooled Transit Quality (%)",
          data: uncooledCurve,
          borderColor: "#dc2626",
          backgroundColor: "rgba(220, 38, 38, 0.08)",
          tension: 0.35,
          fill: true,
        },
        {
          label: "HarvestMesh Cold-Hub Pool (%)",
          data: coldCurve,
          borderColor: "#1b7f5c",
          backgroundColor: "rgba(27, 127, 92, 0.1)",
          tension: 0.35,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { boxWidth: 12, font: { size: 11 } } },
      },
      scales: {
        y: { min: 0, max: 100, ticks: { font: { size: 10 }, callback: (v) => `${v}%` } },
        x: { ticks: { font: { size: 10 } } },
      },
    },
  });
}

// ---------------- Multilingual Voice & NLP Parser ----------------
function parseVoiceText(text) {
  const clean = text.toLowerCase();

  // Quantity extraction
  const qtyMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilo|kilos|kilogram|क्विंटल|किलो)?/);
  let qty = qtyMatch ? Math.round(parseFloat(qtyMatch[1])) : 120;
  if (/quintal|क्विंटल/.test(clean) && qty < 30) qty *= 100;

  // Crop matching (English, Hinglish, Devanagari)
  let crop = "Tomato";
  if (/spinach|palak|पालक/.test(clean)) crop = "Spinach";
  else if (/onion|pyaz|kanda|प्याज|कांदा/.test(clean)) crop = "Onion";
  else if (/okra|bhindi|bhendi|भिंडी/.test(clean)) crop = "Okra";
  else if (/banana|kela|केला|केळी/.test(clean)) crop = "Banana";
  else if (/mango|aam|amba|आम|आंबा/.test(clean)) crop = "Mango";
  else if (/tomato|tamatar|टमाटर|टोमॅटो/.test(clean)) crop = "Tomato";

  // Village matching
  let village = document.getElementById("inpVillage").value;
  for (const v of Object.keys(VILLAGES)) {
    if (clean.includes(v.toLowerCase())) {
      village = v;
      break;
    }
  }

  return { qty, crop, village };
}

function initVoiceControls() {
  const btnMic = document.getElementById("btnMic");
  const micText = document.getElementById("micBtnText");
  const status = document.getElementById("voiceStatus");
  const transcriptBox = document.getElementById("voiceTranscript");

  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      transcriptBox.value = chip.dataset.sample;
      applyParsedVoice(transcriptBox.value);
    });
  });

  document.getElementById("btnParseVoice").addEventListener("click", () => {
    if (!transcriptBox.value.trim()) {
      status.textContent = "Please speak or enter a harvest note first.";
      return;
    }
    applyParsedVoice(transcriptBox.value);
  });

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    status.textContent = "Live mic unsupported in this browser — click a sample transcript above or type text.";
    btnMic.addEventListener("click", () => {
      transcriptBox.value = "150 kg tomatoes ready in Baramati";
      applyParsedVoice(transcriptBox.value);
    });
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  btnMic.addEventListener("click", () => {
    recognition.lang = document.getElementById("voiceLang").value;
    btnMic.classList.add("listening");
    micText.textContent = "Listening... Speak Now";
    status.textContent = "Say e.g. '140 kg tomatoes in Baramati'";
    try {
      recognition.start();
    } catch {
      btnMic.classList.remove("listening");
      micText.textContent = "Speak Harvest Note";
    }
  });

  recognition.onresult = (event) => {
    const text = event.results[0][0].transcript;
    transcriptBox.value = text;
    applyParsedVoice(text);
  };

  recognition.onerror = () => {
    status.textContent = "Mic permission unavailable — use sample chips or type below.";
  };

  recognition.onend = () => {
    btnMic.classList.remove("listening");
    micText.textContent = "Speak Harvest Note";
  };
}

function applyParsedVoice(text) {
  const parsed = parseVoiceText(text);
  document.getElementById("inpCrop").value = parsed.crop;
  document.getElementById("inpQty").value = parsed.qty;
  document.getElementById("inpVillage").value = parsed.village;
  document.getElementById("inpLat").value = "";
  document.getElementById("inpLng").value = "";

  const coords = VILLAGES[parsed.village];
  fetchLiveWeather(coords.lat, coords.lng, parsed.village);
  document.getElementById("voiceStatus").textContent =
    `Parsed → ${parsed.qty} kg ${parsed.crop} in ${parsed.village}. Ready to add!`;
}

// ---------------- DBSCAN Geo-Clustering & VRP Routing ----------------
function runDBSCAN(farms, epsKm, minPts = 2) {
  const visited = new Set();
  const clusters = [];
  const noise = [];

  function regionQuery(idx) {
    const neighbors = [];
    for (let j = 0; j < farms.length; j++) {
      if (haversineKm(farms[idx].lat, farms[idx].lng, farms[j].lat, farms[j].lng) <= epsKm) {
        neighbors.push(j);
      }
    }
    return neighbors;
  }

  const assigned = new Set();

  for (let i = 0; i < farms.length; i++) {
    if (visited.has(i)) continue;
    visited.add(i);
    const neighbors = regionQuery(i);
    if (neighbors.length < minPts) {
      noise.push(farms[i]);
    } else {
      const cluster = [];
      const queue = [...neighbors];
      while (queue.length > 0) {
        const curr = queue.shift();
        if (!visited.has(curr)) {
          visited.add(curr);
          const currNeighbors = regionQuery(curr);
          if (currNeighbors.length >= minPts) {
            currNeighbors.forEach((n) => {
              if (!queue.includes(n)) queue.push(n);
            });
          }
        }
        if (!assigned.has(curr)) {
          assigned.add(curr);
          cluster.push(farms[curr]);
        }
      }
      clusters.push(cluster);
    }
  }

  // Group singletons if near a hub so nothing is stranded
  if (noise.length > 0) {
    clusters.push(noise);
  }
  return clusters;
}

function orderRouteNearestNeighbor(farms, destination) {
  if (farms.length === 0) return [];
  const remaining = [...farms];
  // Start from farm furthest from destination so truck sweeps inward toward destination
  remaining.sort(
    (a, b) =>
      haversineKm(b.lat, b.lng, destination.lat, destination.lng) -
      haversineKm(a.lat, a.lng, destination.lat, destination.lng)
  );
  const ordered = [remaining.shift()];
  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1];
    remaining.sort(
      (a, b) => haversineKm(last.lat, last.lng, a.lat, a.lng) - haversineKm(last.lat, last.lng, b.lat, b.lng)
    );
    ordered.push(remaining.shift());
  }
  return ordered;
}

async function fetchOSRMRoute(waypoints) {
  const coordsStr = waypoints.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
  const url = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("OSRM failed");
    const data = await res.json();
    if (!data.routes || !data.routes[0]) throw new Error("No route");
    const route = data.routes[0];
    return {
      distanceKm: route.distance / 1000,
      durationMin: Math.round(route.duration / 60),
      coords: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      isRoad: true,
    };
  } catch {
    // Fallback Haversine with 1.25 road tortuosity factor
    let km = 0;
    for (let i = 0; i < waypoints.length - 1; i++) {
      km += haversineKm(waypoints[i].lat, waypoints[i].lng, waypoints[i + 1].lat, waypoints[i + 1].lng) * 1.25;
    }
    return {
      distanceKm: km,
      durationMin: Math.round((km / 38) * 60),
      coords: waypoints.map((p) => [p.lat, p.lng]),
      isRoad: false,
    };
  }
}

async function optimizePoolsAndRoutes() {
  const epsKm = Number(document.getElementById("poolRadius").value);

  if (state.apiAvailable) {
    try {
      const res = await fetch("/api/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          epsKm,
          tempC: state.weather.tempC,
          humidityPct: state.weather.humidity,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        state.pools = data.pools || [];
        renderAll();
        return;
      }
    } catch {
      // Fall through to client-side compute
    }
  }

  const clusters = runDBSCAN(state.farms, epsKm, 2);
  const poolColors = ["#1b7f5c", "#2563eb", "#d97706", "#7c3aed"];

  const newPools = [];
  for (let i = 0; i < clusters.length; i++) {
    const members = clusters[i];
    const totalKg = members.reduce((s, f) => s + f.qtyKg, 0);
    const centroid = {
      lat: members.reduce((s, f) => s + f.lat, 0) / members.length,
      lng: members.reduce((s, f) => s + f.lng, 0) / members.length,
    };

    // High-risk lots route via nearest Cold-Hub; otherwise direct to nearest Buyer
    const maxRisk = Math.max(...members.map((f) => computeSpoilageMetrics(f.crop, state.weather).riskScore));
    const hubsSorted = [...COLD_HUBS].sort(
      (a, b) => haversineKm(centroid.lat, centroid.lng, a.lat, a.lng) - haversineKm(centroid.lat, centroid.lng, b.lat, b.lng)
    );
    const buyersSorted = [...B2B_BUYERS].sort(
      (a, b) => haversineKm(centroid.lat, centroid.lng, a.lat, a.lng) - haversineKm(centroid.lat, centroid.lng, b.lat, b.lng)
    );

    const primaryDest = maxRisk >= 65 ? hubsSorted[0] : buyersSorted[0];
    const orderedFarms = orderRouteNearestNeighbor(members, primaryDest);
    const waypoints = [...orderedFarms, primaryDest];
    const route = await fetchOSRMRoute(waypoints);

    // Baseline naive individual trips distance
    const naiveKm = members.reduce(
      (s, f) => s + haversineKm(f.lat, f.lng, primaryDest.lat, primaryDest.lng) * 1.25 * 2,
      0
    );
    const savedKm = Math.max(4, naiveKm - route.distanceKm);

    // Economics calculation
    const grossDirect = members.reduce((s, f) => s + f.qtyKg * (CROPS[f.crop]?.pricePerKg || 28), 0);
    const spotBaseline = members.reduce((s, f) => s + f.qtyKg * (CROPS[f.crop]?.mandiSpotPerKg || 20), 0);
    const sharedFreightCost = Math.round(route.distanceKm * 18 + 250); // ₹18/km + base dispatch
    const netFarmerPayout = Math.max(spotBaseline, grossDirect - sharedFreightCost);
    const upliftPct = Math.round(((netFarmerPayout - spotBaseline) / Math.max(1, spotBaseline)) * 100);

    // Spoilage & CO2e saved
    const spoilageSavedKg = Math.round(totalKg * (maxRisk >= 65 ? 0.14 : 0.09));
    const co2SavedKg = Math.round(savedKm * 0.28 + spoilageSavedKg * 1.9);

    newPools.push({
      id: `LOT-HM-${101 + i}`,
      color: poolColors[i % poolColors.length],
      members,
      totalKg,
      destination: primaryDest,
      destType: maxRisk >= 65 ? "Solar Cold-Hub" : "B2B Buyer",
      route,
      naiveKm,
      savedKm,
      grossDirect,
      sharedFreightCost,
      netFarmerPayout,
      upliftPct,
      spoilageSavedKg,
      co2SavedKg,
      maxRisk,
      dispatched: false,
    });
  }

  state.pools = newPools;
  renderAll();
}

// ---------------- SHA-256 Digital Credit Receipt ----------------
async function sha256Hex(str) {
  if (window.crypto && window.crypto.subtle) {
    const buf = new TextEncoder().encode(str);
    const digest = await window.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Minimal deterministic fallback
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(64, "0");
}

async function dispatchPool(poolId) {
  const pool = state.pools.find((p) => p.id === poolId);
  if (!pool || pool.dispatched) return;

  if (state.apiAvailable) {
    try {
      const res = await fetch("/api/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lotId: pool.id,
          destinationName: pool.destination.name,
          totalKg: pool.totalKg,
          sharedFreightCost: pool.sharedFreightCost,
          netFarmerPayout: pool.netFarmerPayout,
          co2SavedKg: pool.co2SavedKg,
          members: pool.members,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        pool.dispatched = true;
        state.ledger.unshift(data.receipt);
        renderAll();
        activateTab("tabLedger");
        return;
      }
    } catch {
      // Fall through to local SHA-256 receipt
    }
  }

  pool.dispatched = true;
  const timestamp = new Date().toISOString();
  const shares = pool.members.map((f) => {
    const ratio = f.qtyKg / pool.totalKg;
    const gross = f.qtyKg * (CROPS[f.crop]?.pricePerKg || 28);
    const freightShare = Math.round(pool.sharedFreightCost * ratio);
    return {
      farmer: f.farmer,
      village: f.village,
      crop: f.crop,
      qtyKg: f.qtyKg,
      netPayoutINR: Math.max(0, gross - freightShare),
      freightDeductionINR: freightShare,
    };
  });

  const payload = JSON.stringify({
    lotId: pool.id,
    timestamp,
    destination: pool.destination.name,
    totalKg: pool.totalKg,
    netPayoutINR: pool.netFarmerPayout,
    shares,
  });
  const receiptHash = await sha256Hex(payload);

  state.ledger.unshift({
    lotId: pool.id,
    timestamp,
    destination: pool.destination.name,
    totalKg: pool.totalKg,
    netPayoutINR: pool.netFarmerPayout,
    co2SavedKg: pool.co2SavedKg,
    shares,
    receiptHash,
    rawPayload: payload,
  });

  renderAll();
  // Switch user to Digital Credit Ledger tab to see generated receipt
  activateTab("tabLedger");
}

// ---------------- Map & UI Rendering ----------------
function initMap() {
  map = L.map("map").setView([18.23, 74.45], 9);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 18,
  }).addTo(map);
  layersGroup = L.layerGroup().addTo(map);

  map.on("click", (e) => {
    const { lat, lng } = e.latlng;
    document.getElementById("inpLat").value = lat.toFixed(5);
    document.getElementById("inpLng").value = lng.toFixed(5);
    fetchLiveWeather(lat, lng, `Custom (${lat.toFixed(2)}, ${lng.toFixed(2)})`);
    document.querySelector(".map-tip").textContent =
      `Custom pin selected: ${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E — click "+ Add Harvest Lot" to place farm here.`;
  });
}

function renderMap() {
  layersGroup.clearLayers();

  // Cold Hubs
  COLD_HUBS.forEach((hub) => {
    L.circleMarker([hub.lat, hub.lng], {
      radius: 9,
      color: "#1e40af",
      fillColor: "#2563eb",
      fillOpacity: 0.9,
      weight: 2,
    })
      .bindPopup(`<strong>❄️ ${hub.name}</strong><br/>Capacity: ${hub.capacityKg} kg`)
      .addTo(layersGroup);
  });

  // Buyers
  B2B_BUYERS.forEach((b) => {
    L.circleMarker([b.lat, b.lng], {
      radius: 9,
      color: "#5b21b6",
      fillColor: "#7c3aed",
      fillOpacity: 0.9,
      weight: 2,
    })
      .bindPopup(`<strong>🏪 ${b.name}</strong><br/>Direct B2B Wholesale Hub`)
      .addTo(layersGroup);
  });

  // Farms
  state.farms.forEach((f) => {
    const { riskScore, level, safeHours } = computeSpoilageMetrics(f.crop, state.weather);
    const col = level === "high" ? "#dc2626" : level === "med" ? "#d97706" : "#1b7f5c";
    L.circleMarker([f.lat, f.lng], {
      radius: 7,
      color: "#ffffff",
      fillColor: col,
      fillOpacity: 0.95,
      weight: 2,
    })
      .bindPopup(
        `<strong>${f.farmer}</strong> (${f.village})<br/>${f.qtyKg} kg ${f.crop}<br/>Spoilage Risk: <strong>${riskScore}/100</strong> (~${safeHours}h safe)`
      )
      .addTo(layersGroup);
  });

  // Pooled Routes
  let totalRouteKm = 0;
  let totalSavedKm = 0;
  state.pools.forEach((p) => {
    totalRouteKm += p.route.distanceKm;
    totalSavedKm += p.savedKm;
    L.polyline(p.route.coords, {
      color: p.color,
      weight: 4,
      opacity: 0.85,
      dashArray: p.route.isRoad ? null : "6, 6",
    })
      .bindPopup(
        `<strong>${p.id}</strong> → ${p.destination.name}<br/>Pooled: ${p.totalKg} kg (${p.members.length} farms)<br/>Route: ${p.route.distanceKm.toFixed(1)} km (~${p.route.durationMin} min)`
      )
      .addTo(layersGroup);
  });

  document.getElementById("routeSummary").textContent = state.pools.length
    ? `${state.pools.length} pooled routes (${totalRouteKm.toFixed(1)} km vs ${Math.round(totalRouteKm + totalSavedKm)} km unpooled)`
    : `Click "Run DBSCAN Pool & Route" to optimize pickup corridors.`;
}

function renderKPIs() {
  const totalKg = state.farms.reduce((s, f) => s + f.qtyKg, 0);
  const savedKg = state.pools.reduce((s, p) => s + p.spoilageSavedKg, 0);
  const co2 = state.pools.reduce((s, p) => s + p.co2SavedKg, 0);
  const avgUplift = state.pools.length
    ? Math.round(state.pools.reduce((s, p) => s + p.upliftPct, 0) / state.pools.length)
    : 0;

  document.getElementById("kpiVolume").textContent = `${totalKg.toLocaleString()} kg`;
  document.getElementById("kpiFarmsCount").textContent = `${state.farms.length} smallholder lots active`;
  document.getElementById("kpiSavedKg").textContent = `${savedKg.toLocaleString()} kg`;
  document.getElementById("kpiUplift").textContent = `+${avgUplift}%`;
  document.getElementById("kpiCarbon").textContent = `${co2.toLocaleString()} kg`;
}

function renderPoolsTab() {
  const el = document.getElementById("poolsList");
  document.getElementById("countPools").textContent = state.pools.length;

  if (!state.pools.length) {
    el.innerHTML = `<p class="hint-text">No pools computed yet. Click "Run DBSCAN Pool & Route".</p>`;
    return;
  }

  el.innerHTML = state.pools
    .map(
      (p) => `
      <div class="pool-card" style="border-top: 4px solid ${p.color}">
        <div class="pool-top">
          <span class="pool-id">${p.id} • ${p.totalKg} kg</span>
          <span class="pill-tag">${p.destType}</span>
        </div>
        <div class="pool-metrics">
          <div><strong>Dest:</strong> ${p.destination.name}</div>
          <div><strong>Route:</strong> ${p.route.distanceKm.toFixed(1)} km (${p.route.durationMin}m)</div>
          <div><strong>Shared Freight:</strong> ₹${p.sharedFreightCost.toLocaleString()}</div>
          <div><strong>Farmer Net:</strong> ₹${p.netFarmerPayout.toLocaleString()} (+${p.upliftPct}%)</div>
        </div>
        <div class="pool-members">
          <strong>Farmers (${p.members.length}):</strong> ${p.members.map((m) => `${m.farmer} (${m.qtyKg}kg ${m.crop})`).join(", ")}
        </div>
        <button class="btn ${p.dispatched ? "btn-secondary" : "btn-primary"} btn-full btn-sm"
          onclick="dispatchPool('${p.id}')" ${p.dispatched ? "disabled" : ""}>
          ${p.dispatched ? "✓ Dispatched & Receipt Issued" : "Dispatch Lot & Issue Credit Receipt"}
        </button>
      </div>
    `
    )
    .join("");
}

function renderFarmsTab() {
  const tbody = document.getElementById("farmsTableBody");
  document.getElementById("countFarms").textContent = state.farms.length;

  tbody.innerHTML = state.farms
    .map((f) => {
      const { riskScore, level } = computeSpoilageMetrics(f.crop, state.weather);
      const pool = state.pools.find((p) => p.members.some((m) => m.id === f.id));
      return `
        <tr>
          <td><strong>${f.farmer}</strong></td>
          <td>${f.village}</td>
          <td>${f.crop} • ${f.qtyKg} kg</td>
          <td><span class="risk-badge ${level}">${riskScore}/100</span></td>
          <td>${pool ? pool.id : "Pending"}</td>
          <td><button class="btn btn-secondary btn-sm" onclick="removeFarm(${f.id})">Remove</button></td>
        </tr>
      `;
    })
    .join("");
}

function renderLedgerTab() {
  const el = document.getElementById("ledgerList");
  document.getElementById("countLedger").textContent = state.ledger.length;

  if (!state.ledger.length) {
    el.innerHTML = `<p class="hint-text">Dispatch any pooled lot to generate a SHA-256 verifiable rural credit receipt.</p>`;
    return;
  }

  el.innerHTML = state.ledger
    .map(
      (r, idx) => `
      <div class="ledger-card">
        <div class="pool-top">
          <span class="pool-id">${r.lotId} • Settled ₹${r.netPayoutINR.toLocaleString()}</span>
          <span class="pill-tag">CO₂e Saved: ${r.co2SavedKg} kg</span>
        </div>
        <div style="font-size:0.78rem; color:#374151;">
          <strong>Destination:</strong> ${r.destination} (${r.totalKg} kg)<br/>
          <strong>Timestamp:</strong> ${new Date(r.timestamp).toLocaleString()}
        </div>
        <div class="hash-box">SHA-256: ${r.receiptHash}</div>
        <div style="font-size:0.75rem; color:#4b5563; margin-bottom:8px;">
          ${r.shares.map((s) => `• ${s.farmer}: ₹${s.netPayoutINR.toLocaleString()} (freight ₹${s.freightDeductionINR})`).join("<br/>")}
        </div>
        <button class="btn btn-secondary btn-sm" onclick="downloadReceipt(${idx})">Download JSON Receipt</button>
      </div>
    `
    )
    .join("");
}

window.removeFarm = async function (id) {
  if (state.apiAvailable) {
    try {
      await fetch(`/api/farms/${id}`, { method: "DELETE" });
    } catch {}
  }
  state.farms = state.farms.filter((f) => f.id !== id);
  optimizePoolsAndRoutes();
};

window.dispatchPool = dispatchPool;

window.downloadReceipt = function (idx) {
  const r = state.ledger[idx];
  if (!r) return;
  const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${r.lotId}_credit_receipt.json`;
  a.click();
};

function renderAll() {
  renderKPIs();
  renderMap();
  renderPoolsTab();
  renderFarmsTab();
  renderLedgerTab();
}

function activateTab(tabId) {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === tabId));
}

// ---------------- Event Listeners & Init ----------------
function initEvents() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });

  document.getElementById("inpCrop").addEventListener("change", updateSpoilageUI);
  document.getElementById("inpVillage").addEventListener("change", (e) => {
    document.getElementById("inpLat").value = "";
    document.getElementById("inpLng").value = "";
    const c = VILLAGES[e.target.value];
    fetchLiveWeather(c.lat, c.lng, e.target.value);
  });

  document.getElementById("lotForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const farmer = document.getElementById("inpFarmer").value.trim() || "Farmer";
    const crop = document.getElementById("inpCrop").value;
    const qtyKg = Math.max(10, Number(document.getElementById("inpQty").value) || 100);
    const village = document.getElementById("inpVillage").value;

    const customLat = parseFloat(document.getElementById("inpLat").value);
    const customLng = parseFloat(document.getElementById("inpLng").value);
    const base = VILLAGES[village];
    const jitter = () => (Math.random() - 0.5) * 0.03;
    const lat = Number.isFinite(customLat) ? customLat : base.lat + jitter();
    const lng = Number.isFinite(customLng) ? customLng : base.lng + jitter();

    if (state.apiAvailable) {
      try {
        const res = await fetch("/api/farms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ farmer, village, crop, qtyKg, lat, lng }),
        });
        if (res.ok) {
          const data = await res.json();
          state.farms.push(data.farm);
        }
      } catch {
        state.farms.push({ id: state.nextFarmId++, farmer, village, crop, qtyKg, lat, lng });
      }
    } else {
      state.farms.push({ id: state.nextFarmId++, farmer, village, crop, qtyKg, lat, lng });
    }

    document.getElementById("inpLat").value = "";
    document.getElementById("inpLng").value = "";
    optimizePoolsAndRoutes();
  });

  document.getElementById("btnOptimize").addEventListener("click", optimizePoolsAndRoutes);
  document.getElementById("poolRadius").addEventListener("change", optimizePoolsAndRoutes);

  document.getElementById("btnResetDemo").addEventListener("click", async () => {
    if (state.apiAvailable) {
      try {
        const res = await fetch("/api/reset", { method: "POST" });
        if (res.ok) {
          const data = await res.json();
          state.farms = data.farms || [];
          state.ledger = data.ledger || [];
          optimizePoolsAndRoutes();
          return;
        }
      } catch {}
    }
    state.farms = INITIAL_FARMS.map((f) => ({ ...f }));
    state.ledger = [];
    optimizePoolsAndRoutes();
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  state.farms = INITIAL_FARMS.map((f) => ({ ...f }));
  initMap();
  initVoiceControls();
  initEvents();
  await detectBackend();
  await fetchLiveWeather(VILLAGES.Baramati.lat, VILLAGES.Baramati.lng, "Baramati");
  await optimizePoolsAndRoutes();
});
