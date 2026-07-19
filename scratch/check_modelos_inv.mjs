// scratch/check_modelos_inv.mjs — strings completos de modelos_compatibles con paréntesis. Solo lectura.
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
let all = [], from = 0; const step = 1000;
while (true) {
  const { data } = await supabase.from("repuestos").select("modelos_compatibles").order("id").range(from, from + step - 1);
  all = all.concat(data || []);
  if (!data || data.length < step) break;
}
const m = new Map();
for (const r of all) { const s = (r.modelos_compatibles || "").trim(); if (s) m.set(s, (m.get(s) || 0) + 1); }
const conParen = [...m.entries()].filter(([s]) => s.includes("(")).sort((a, b) => b[1] - a[1]);
console.log(`Combinaciones DISTINTAS totales: ${m.size}`);
console.log(`Combinaciones que contienen "(": ${conParen.length}\n`);
conParen.forEach(([s, n]) => console.log(`${String(n).padStart(5)} | ${s}`));
