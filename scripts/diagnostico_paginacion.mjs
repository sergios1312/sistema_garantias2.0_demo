// Diagnóstico de solo lectura: paginación inestable en fetchAllParallel.
// Hipótesis: orderBy sobre columnas NO únicas (codigo, nombre, fecha_pedido…)
// produce páginas .range() inconsistentes entre consultas paralelas →
// filas perdidas/duplicadas según la carga (p. ej. YC.JG.ZS003399.10
// "desaparece" del catálogo de repuestos en reportes).
// Uso: & "C:\Program Files\nodejs\node.exe" scripts/diagnostico_paginacion.mjs
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env.local");
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const CODIGO_BUG = "YC.JG.ZS003399.10";

// Réplica exacta de fetchAllParallel (src/lib/db.ts) para reproducir el bug.
async function fetchAllParallelReplica(table, select, orderBy, ascending = true, batchSize = 1000) {
  const { data: firstBatch, error, count } = await db
    .from(table)
    .select(select, { count: "exact" })
    .order(orderBy, { ascending })
    .range(0, batchSize - 1);
  if (error) throw error;
  let allData = firstBatch || [];
  if (!count || count <= batchSize) return { rows: allData, count };
  const promises = [];
  const totalBatches = Math.ceil(count / batchSize);
  for (let i = 1; i < totalBatches; i++) {
    const from = i * batchSize;
    promises.push(db.from(table).select(select).order(orderBy, { ascending }).range(from, from + batchSize - 1));
  }
  const results = await Promise.all(promises);
  for (const res of results) {
    if (res.error) throw res.error;
    if (res.data) allData = allData.concat(res.data);
  }
  return { rows: allData, count };
}

// Paginación SEGURA (orden por id único) para obtener la verdad terreno.
async function allRowsSafe(table, select) {
  let all = [], from = 0;
  const step = 1000;
  for (;;) {
    const { data, error } = await db.from(table).select(select).order("id", { ascending: true }).range(from, from + step - 1);
    if (error) throw error;
    all = all.concat(data ?? []);
    if (!data || data.length < step) return all;
    from += step;
  }
}

async function countOf(table) {
  const { count, error } = await db.from(table).select("*", { count: "exact", head: true });
  if (error) return `ERROR: ${error.message}`;
  return count;
}

function duplicados(valores) {
  const seen = new Map();
  for (const v of valores) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen.entries()].filter(([, n]) => n > 1);
}

// ── 1. El repuesto del bug existe? ──────────────────────────
const { data: rep3399 } = await db.from("repuestos").select("id, codigo, nombre_traducido, precio_venta").eq("codigo", CODIGO_BUG);
console.log(`1) ${CODIGO_BUG} en BD:`, JSON.stringify(rep3399));

// ── 2. Tamaños de tablas paginadas con fetchAllParallel ─────
console.log("\n2) Conteos (tablas >1000 filas son las afectables):");
for (const t of ["repuestos", "clientes", "equipos", "clientes_equipos", "historial_pedidos", "servicios", "sucursales", "casos", "casos_reposicion", "transferencias", "inventario"]) {
  console.log(`   ${t}: ${await countOf(t)}`);
}

// ── 3. ¿clientes_equipos tiene columna id? ──────────────────
const { data: ceSample, error: ceErr } = await db.from("clientes_equipos").select("*").limit(1);
console.log("\n3) columnas clientes_equipos:", ceErr ? ceErr.message : Object.keys(ceSample?.[0] ?? {}).join(", "));

// ── 4. Duplicados en columnas usadas como orderBy ───────────
const reps = await allRowsSafe("repuestos", "id, codigo");
const dupCodigos = duplicados(reps.map((r) => r.codigo));
console.log(`\n4) repuestos con codigo duplicado: ${dupCodigos.length}`);
console.log("   muestra:", JSON.stringify(dupCodigos.slice(0, 10)));

const clientes = await allRowsSafe("clientes", "id, nombre");
console.log(`   clientes con nombre duplicado: ${duplicados(clientes.map((c) => c.nombre)).length}`);

const equipos = await allRowsSafe("equipos", "id, serie");
console.log(`   equipos con serie duplicada: ${duplicados(equipos.map((e) => e.serie)).length}`);

const hist = await allRowsSafe("historial_pedidos", "id, fecha_pedido");
console.log(`   historial_pedidos con fecha_pedido duplicada: ${duplicados(hist.map((h) => h.fecha_pedido)).length}`);

const casos = await allRowsSafe("casos", "id, numeracion_caso");
console.log(`   casos con numeracion_caso duplicada: ${duplicados(casos.map((c) => c.numeracion_caso)).length}`);

// ── 5. Reproducción: 4 corridas del patrón actual (order by codigo) ──
console.log("\n5) Reproducción fetchAllParallel(repuestos, order=codigo) — 4 corridas:");
const totalReal = reps.length;
for (let i = 1; i <= 4; i++) {
  const { rows } = await fetchAllParallelReplica("repuestos", "id, codigo", "codigo");
  const ids = new Set(rows.map((r) => r.id));
  const tiene3399 = rows.some((r) => r.codigo === CODIGO_BUG);
  const perdidos = totalReal - ids.size;
  console.log(`   corrida ${i}: filas=${rows.length}, únicas=${ids.size}, perdidas=${perdidos}, duplicadas=${rows.length - ids.size}, contiene ${CODIGO_BUG}=${tiene3399}`);
  if (perdidos > 0 && i === 1) {
    const idsReales = new Set(reps.map((r) => r.id));
    const faltantes = [...idsReales].filter((id) => !ids.has(id)).slice(0, 8);
    const mapa = new Map(reps.map((r) => [r.id, r.codigo]));
    console.log("   ejemplos perdidos:", faltantes.map((id) => mapa.get(id)).join(", "));
  }
}
console.log("\nListo.");
