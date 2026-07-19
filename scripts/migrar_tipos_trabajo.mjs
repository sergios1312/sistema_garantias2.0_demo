// Migración de datos (DML, service role): normaliza tipo_trabajo en `casos`.
//   1) "MANTENIMIENTO GENERADOR"  -> "MANTENIMIENTO DE GENERADOR"  (unificar grafía)
//   2) NULL / ""                  -> "SIN TIPO"
//   3) "VENTA"                    -> "SIN TIPO"
// Idempotente: re-ejecutarla afecta 0 filas.
// Ejecutar: & "C:\Program Files\nodejs\node.exe" scripts/migrar_tipos_trabajo.mjs
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env.local");
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

async function actualizar(desc, aplicarFiltro, nuevoValor) {
  let q = db.from("casos").update({ tipo_trabajo: nuevoValor }).select("id");
  q = aplicarFiltro(q);
  const { data, error } = await q;
  if (error) {
    console.error(`❌ ${desc}:`, error.message);
    return 0;
  }
  const n = data?.length ?? 0;
  console.log(`✅ ${desc}: ${n} fila(s)`);
  return n;
}

console.log("Migrando tipo_trabajo en casos...\n");

let total = 0;
total += await actualizar(
  '"MANTENIMIENTO GENERADOR" → "MANTENIMIENTO DE GENERADOR"',
  (q) => q.eq("tipo_trabajo", "MANTENIMIENTO GENERADOR"),
  "MANTENIMIENTO DE GENERADOR"
);
total += await actualizar(
  'NULL → "SIN TIPO"',
  (q) => q.is("tipo_trabajo", null),
  "SIN TIPO"
);
total += await actualizar(
  '"" (cadena vacía) → "SIN TIPO"',
  (q) => q.eq("tipo_trabajo", ""),
  "SIN TIPO"
);
total += await actualizar(
  '"VENTA" → "SIN TIPO"',
  (q) => q.eq("tipo_trabajo", "VENTA"),
  "SIN TIPO"
);

console.log(`\nTotal de filas modificadas: ${total}`);
