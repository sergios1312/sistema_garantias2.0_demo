// ============================================================
// scripts/detallar_repuestos_numericos.mjs  (SOLO LECTURA)
// Muestra el detalle de los repuestos con código numérico y de TODAS sus
// referencias (stock, pedidos, líneas en casos) para revisar antes de borrar.
// ============================================================

import { createClient } from "@supabase/supabase-js";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan credenciales en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const esSoloNumerico = (c) => { const s = (c ?? "").trim(); return s.length > 0 && /^\d+$/.test(s); };

// ── 1. Repuestos numéricos ──
let all = [], from = 0; const step = 1000;
while (true) {
  const { data } = await supabase.from("repuestos").select("id, codigo, nombre").order("id").range(from, from + step - 1);
  all = all.concat(data || []);
  if (!data || data.length < step) break;
  from += step;
}
const numericos = all.filter((r) => esSoloNumerico(r.codigo));
const ids = numericos.map((r) => r.id);
const label = new Map(numericos.map((r) => [r.id, `${r.codigo} — ${r.nombre}`]));

console.log(`===== ${numericos.length} REPUESTOS CON CÓDIGO NUMÉRICO =====`);
numericos.forEach((r, i) => console.log(`  ${String(i + 1).padStart(2)}. [id ${r.id}] ${r.codigo} — ${r.nombre}`));
if (!ids.length) process.exit(0);

// ── 2. Stock (inventario), agrupado por repuesto ──
const { data: sucs } = await supabase.from("sucursales").select("id, nombre_ciudad");
const sucName = new Map((sucs || []).map((s) => [s.id, s.nombre_ciudad]));
const { data: inv } = await supabase.from("inventario").select("repuesto_id, sucursal_id, cantidad").in("repuesto_id", ids);
console.log(`\n===== STOCK (inventario): ${inv?.length || 0} filas =====`);
const porRep = new Map();
for (const f of (inv || [])) {
  if (!porRep.has(f.repuesto_id)) porRep.set(f.repuesto_id, []);
  porRep.get(f.repuesto_id).push(`${sucName.get(f.sucursal_id) || ("suc " + f.sucursal_id)}=${f.cantidad}`);
}
for (const [rid, filas] of porRep) console.log(`  ${label.get(rid)}\n      ${filas.join("  ·  ")}`);

// ── 3. Historial de pedidos ──
const { data: hist } = await supabase
  .from("historial_pedidos")
  .select("id, repuesto_id, numero_caso, sucursal_origen, tecnico_destino, estado, tipo_reporte, cantidad, fecha_pedido")
  .in("repuesto_id", ids);
console.log(`\n===== HISTORIAL DE PEDIDOS: ${hist?.length || 0} =====`);
for (const p of (hist || [])) {
  console.log(`  Pedido #${p.id} · ${label.get(p.repuesto_id)}`);
  console.log(`     caso ${p.numero_caso} · ${p.sucursal_origen} → ${p.tecnico_destino} · ${p.tipo_reporte} · estado ${p.estado} · cant ${p.cantidad} · ${String(p.fecha_pedido).slice(0, 10)}`);
}

// ── 4. Líneas de repuesto en casos (caso_repuestos) ──
let cr = null;
try {
  const res = await supabase.from("caso_repuestos").select("id, repuesto_id, caso_id, cantidad, casos(numeracion_caso)").in("repuesto_id", ids);
  cr = res.data;
} catch { /* fallback abajo */ }
if (!cr) {
  const res = await supabase.from("caso_repuestos").select("id, repuesto_id, caso_id, cantidad").in("repuesto_id", ids);
  cr = res.data;
}
console.log(`\n===== LÍNEAS EN CASOS (caso_repuestos): ${cr?.length || 0} =====`);
for (const x of (cr || [])) {
  const caso = x.casos?.numeracion_caso ?? `caso_id ${x.caso_id}`;
  console.log(`  #${x.id} · ${label.get(x.repuesto_id)} · caso ${caso} · cant ${x.cantidad}`);
}
