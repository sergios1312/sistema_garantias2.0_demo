// ============================================================
// scripts/check_rls.mjs  (SOLO LECTURA — no modifica nada)
// Comprueba, usando la ANON KEY pública, qué tablas puede LEER un
// usuario anónimo desde internet. Si una tabla es legible con la anon
// key, está EXPUESTA (RLS desactivado o policy permisiva).
//
// Ejecutar:
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/check_rls.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* ya en el entorno */
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anon) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY");
  process.exit(1);
}

// Cliente con la ANON key (la que va en el bundle del navegador = pública).
const supabase = createClient(url, anon, { auth: { persistSession: false } });

const TABLAS = [
  "casos",
  "clientes",
  "equipos",
  "clientes_equipos",
  "respuestas_cuestionario",
  "inventario",
  "repuestos",
  "historial_pedidos",
  "transferencias",
  "casos_reposicion",
  "sucursales",
  "configuracion_sistema",
  "servicios",
  "caso_servicios",
  "caso_repuestos",
  "casos_historial",
  "usuarios",
  "rate_limit_log",
];

console.log("Estado de exposición vía ANON KEY (lectura):\n");
const expuestas = [];
for (const t of TABLAS) {
  const { data, error, count } = await supabase
    .from(t)
    .select("*", { count: "exact" })
    .limit(1);

  const filas = data?.length ?? 0;
  const total = count ?? 0;
  if (error) {
    console.log(`  🔒 ${t.padEnd(26)} protegida  (${error.message})`);
  } else if (filas === 0 && total === 0) {
    // RLS activo sin policies → la consulta no da error pero devuelve vacío.
    console.log(`  🔒 ${t.padEnd(26)} cerrada    (anon no ve datos)`);
  } else {
    expuestas.push(t);
    console.log(`  ⚠️  ${t.padEnd(26)} EXPUESTA   (count=${total}, devolvió ${filas} fila/s)`);
  }
}

console.log(`\nResumen: ${expuestas.length}/${TABLAS.length} tablas leíbles por la anon key.`);
if (expuestas.length) console.log("Expuestas:", expuestas.join(", "));
