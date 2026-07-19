// scripts/test_mapbox.mjs — valida MAPBOX_TOKEN y la Matrix API (ruta real).
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/test_mapbox.mjs
try { process.loadEnvFile(".env.local"); } catch {}

const token = process.env.MAPBOX_TOKEN;
if (!token) { console.error("❌ Falta MAPBOX_TOKEN en .env.local"); process.exit(1); }
console.log(`Token: ${token.slice(0, 6)}…(${token.length} chars)  ¿empieza con pk.? ${token.startsWith("pk.")}`);

// Mapbox usa orden lng,lat. Origen: Lima centro. Destinos: sede Lima y sede Ica.
const puntos = [
  [-77.0428, -12.0464],     // origen (cliente ficticio en Lima)
  [-77.0189426, -12.1003997], // sede Lima
  [-75.7553187, -14.04311],   // sede Ica
];
const coords = puntos.map((c) => `${c[0]},${c[1]}`).join(";");
const url = `https://api.mapbox.com/directions-matrix/v1/mapbox/driving/${coords}?sources=0&annotations=duration,distance&access_token=${token}`;

const res = await fetch(url);
console.log("HTTP:", res.status);
const json = await res.json();
console.log("code:", json.code);
if (json.code !== "Ok") {
  console.error("❌ Respuesta no OK:", JSON.stringify(json).slice(0, 300));
  process.exit(1);
}
// durations[0] = [origen→origen, origen→Lima, origen→Ica] en segundos
const dur = json.durations?.[0] ?? [];
const dist = json.distances?.[0] ?? [];
const fmtH = (s) => `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}min`;
console.log(`Origen → sede Lima: ${fmtH(dur[1])} · ${(dist[1] / 1000).toFixed(1)} km`);
console.log(`Origen → sede Ica:  ${fmtH(dur[2])} · ${(dist[2] / 1000).toFixed(1)} km`);
console.log("\n✅ Mapbox Matrix responde correctamente.");
