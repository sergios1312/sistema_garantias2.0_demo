import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";

// Load .env.local
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  const envFile = fs.readFileSync(envPath, "utf8");
  envFile.split("\n").forEach((line) => {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (match) {
      const key = match[1];
      let value = match[2] || "";
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  });
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("❌ Error: Faltan variables de entorno");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function analyzeCasos() {
  console.log("🔍 Analizando relaciones de la tabla 'casos'...");
  
  // Traer todos los casos
  const { data: casos, error } = await supabase
    .from("casos")
    .select("id, numeracion_caso, cliente_id, equipo_id, cliente, dni, modelo, serie");
    
  if (error) {
    console.error("❌ Error al obtener casos:", error.message);
    process.exit(1);
  }
  
  console.log(`📊 Total casos: ${casos.length}`);
  
  let conClienteId = 0;
  let conEquipoId = 0;
  let conAmbosId = 0;
  let conNingunoId = 0;
  
  let conDniTexto = 0;
  let conSerieTexto = 0;
  
  // Casos sin ID relacional pero que sí tienen el dato en texto
  let clienteVinculable = 0;
  let equipoVinculable = 0;
  
  for (const c of casos) {
    const hasClientId = !!c.cliente_id;
    const hasEquipoId = !!c.equipo_id;
    const hasDniTexto = !!c.dni && c.dni.trim().length > 0;
    const hasSerieTexto = !!c.serie && c.serie.trim().length > 0;
    
    if (hasClientId) conClienteId++;
    if (hasEquipoId) conEquipoId++;
    if (hasClientId && hasEquipoId) conAmbosId++;
    if (!hasClientId && !hasEquipoId) conNingunoId++;
    
    if (hasDniTexto) conDniTexto++;
    if (hasSerieTexto) conSerieTexto++;
    
    if (!hasClientId && hasDniTexto) clienteVinculable++;
    if (!hasEquipoId && hasSerieTexto) equipoVinculable++;
  }
  
  console.log("=================== RELACIONES EN CASOS ===================");
  console.log(`- Casos con 'cliente_id' (relacional): ${conClienteId} (${((conClienteId/casos.length)*100).toFixed(1)}%)`);
  console.log(`- Casos con 'equipo_id' (relacional): ${conEquipoId} (${((conEquipoId/casos.length)*100).toFixed(1)}%)`);
  console.log(`- Casos con AMBOS IDs asignados: ${conAmbosId} (${((conAmbosId/casos.length)*100).toFixed(1)}%)`);
  console.log(`- Casos con NINGÚN ID asignado: ${conNingunoId} (${((conNingunoId/casos.length)*100).toFixed(1)}%)`);
  console.log("-----------------------------------------------------------");
  console.log(`- Casos con DNI/RUC en texto ('dni'): ${conDniTexto}`);
  console.log(`- Casos con Serie en texto ('serie'): ${conSerieTexto}`);
  console.log("-----------------------------------------------------------");
  console.log(`- Casos SIN 'cliente_id' pero CON 'dni' (Vinculables): ${clienteVinculable}`);
  console.log(`- Casos SIN 'equipo_id' pero CON 'serie' (Vinculables): ${equipoVinculable}`);
  console.log("===========================================================");
}

analyzeCasos();
