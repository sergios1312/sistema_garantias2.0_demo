import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";
import { parse } from "csv-parse/sync";

// 1. Cargar variables de entorno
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
  console.error("❌ Error: Faltan variables de entorno de Supabase en .env.local.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
});

// Comprobar modo simulación (Dry-Run)
const isDryRun = process.argv.includes("--dry-run");

// ─── NORMALIZADORES ──────────────────────────────────────────
function normalizarTexto(texto) {
  if (!texto) return "";
  let t = texto
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Eliminar acentos
    .trim();
  
  // Limpieza adicional de puntuación redundante en nombres societarios
  t = t.replace(/\s+/g, " "); // Reemplazar múltiples espacios por uno solo
  t = t.replace(/\.E\.I\.R\.L\.?$/, " E.I.R.L");
  t = t.replace(/\.S\.A\.C\.?$/, " S.A.C");
  t = t.replace(/\.EIRL$/, " EIRL");
  t = t.replace(/\.SAC$/, " SAC");
  t = t.replace(/,\s*E\.I\.R\.L$/, " E.I.R.L");
  t = t.replace(/,\s*EIRL$/, " EIRL");
  
  return t;
}

function normalizarDocumento(doc) {
  if (!doc) return "";
  let d = doc.trim().replace(/\D/g, ""); // Quedarse solo con dígitos numéricos
  if (d.length > 11) {
    return d.substring(0, 11);
  }
  if (d.length > 0 && d.length < 8) {
    return d.padStart(8, "0"); // Pad DNI con ceros
  }
  return d;
}

function clasificarTipoEquipo(modelo) {
  if (!modelo) return "ACCESORIOS";
  const m = normalizarTexto(modelo);

  const drones = ["T20P", "T25", "T25P", "T40", "T50", "T70P", "T100"];
  const generadores = ["D6000I", "D12000IE", "D12000IEP", "D14000IE"];
  const cargadores = ["C8000", "C10000", "C12000"];
  const controles = ["RC PLUS", "RC PLUS 2"];
  const baterias = ["DB800", "DB1560", "DB2160"];

  if (drones.some((d) => m.includes(d))) return "DRON";
  if (generadores.some((g) => m.includes(g))) return "GENERADOR";
  if (cargadores.some((c) => m.includes(c))) return "CARGADOR";
  if (controles.some((c) => m.includes(c))) return "CONTROL REMOTO";
  if (baterias.some((b) => m.includes(b))) return "BATERIA";

  return "ACCESORIOS";
}

async function run() {
  console.log("=======================================================");
  console.log(`🚀 INICIANDO MIGRACIÓN SEGURA DE CLIENTES Y EQUIPOS`);
  console.log(`🛡️  MODO: ${isDryRun ? "SIMULACIÓN (DRY-RUN) - Sin cambios en BD" : "PRODUCCIÓN (ESCRITURA REAL)"}`);
  console.log("=======================================================");

  const csvPath = path.resolve(process.cwd(), "Datos lark(datos).csv");
  if (!fs.existsSync(csvPath)) {
    console.error(`❌ No se encontró el archivo: ${csvPath}`);
    process.exit(1);
  }

  console.log("📖 Leyendo archivo CSV...");
  const rawData = fs.readFileSync(csvPath, "latin1");
  const records = parse(rawData, {
    delimiter: ";",
    columns: true,
    skip_empty_lines: true,
  });

  console.log(`📊 Total registros leídos del CSV: ${records.length}`);

  // ─── FASE 1: PREPROCESAMIENTO Y RESOLUCIÓN DE DISCREPANCIAS ───
  console.log("\n🔍 Analizando discrepancias de datos...");
  
  const clientNamesMap = new Map(); // documento -> { name -> count }
  const clientPhonesMap = new Map(); // documento -> Set(phones)
  const equipmentModelsMap = new Map(); // serie -> { model -> count }

  for (const row of records) {
    const nombre = normalizarTexto(row["nombre"]);
    const documento = normalizarDocumento(row["documento"]);
    const telefono = (row["telefono"] || "").trim();
    const modelo = normalizarTexto(row["modelo"]);
    const serie = normalizarTexto(row["serie"]);

    if (documento) {
      if (!clientNamesMap.has(documento)) {
        clientNamesMap.set(documento, {});
        clientPhonesMap.set(documento, new Set());
      }
      const names = clientNamesMap.get(documento);
      if (nombre) {
        names[nombre] = (names[nombre] || 0) + 1;
      }
      if (telefono) {
        clientPhonesMap.get(documento).add(telefono);
      }
    }

    if (serie) {
      if (!equipmentModelsMap.has(serie)) {
        equipmentModelsMap.set(serie, {});
      }
      const models = equipmentModelsMap.get(serie);
      if (modelo) {
        models[modelo] = (models[modelo] || 0) + 1;
      }
    }
  }

  // Resolver nombres canónicos (por mayoría de votos + longitud en caso de empate)
  const canonicalClients = new Map(); // documento -> { nombre, telefono }
  for (const [doc, namesObj] of clientNamesMap.entries()) {
    let bestName = "";
    let maxVotes = 0;
    
    for (const [name, votes] of Object.entries(namesObj)) {
      if (votes > maxVotes || (votes === maxVotes && name.length > bestName.length)) {
        bestName = name;
        maxVotes = votes;
      }
    }
    
    // Si no tiene nombre asignado en el CSV
    if (!bestName) bestName = "SIN NOMBRE";

    // Tomar el primer teléfono válido
    const phones = Array.from(clientPhonesMap.get(doc));
    const phone = phones.length > 0 ? phones[0] : null;

    canonicalClients.set(doc, { nombre: bestName, telefono: phone });
  }

  // Resolver modelos canónicos (por mayoría de votos)
  const canonicalEquipments = new Map(); // serie -> modelo
  const seriesConflictivas = [];

  for (const [serie, modelsObj] of equipmentModelsMap.entries()) {
    let bestModel = "";
    let maxVotes = 0;
    const allModels = Object.keys(modelsObj);

    if (allModels.length > 1) {
      seriesConflictivas.push({ serie, models: modelsObj });
    }

    for (const [model, votes] of Object.entries(modelsObj)) {
      if (votes > maxVotes || (votes === maxVotes && model.length > bestModel.length)) {
        bestModel = model;
        maxVotes = votes;
      }
    }

    if (!bestModel) bestModel = "DESCONOCIDO";
    canonicalEquipments.set(serie, bestModel);
  }

  // Mostrar advertencias de discrepancias
  if (seriesConflictivas.length > 0) {
    console.log(`⚠️ Se detectaron ${seriesConflictivas.length} series con múltiples modelos en el CSV. Se resolverán por mayoría de votos:`);
    seriesConflictivas.forEach((c) => {
      const canonical = canonicalEquipments.get(c.serie);
      console.log(`   - Serie ${c.serie}: Asignado a [${Object.entries(c.models).map(([m, v]) => `${m} (${v}x)`).join(", ")}]. Resolviendo a: ${canonical}`);
    });
  }

  console.log(`\n✅ Resumen canónico preprocesado:`);
  console.log(`   - Clientes únicos canónicos: ${canonicalClients.size}`);
  console.log(`   - Equipos únicos canónicos: ${canonicalEquipments.size}`);

  // ─── FASE 2: CARGA EN BASE DE DATOS (CLIENTES) ────────────────
  console.log("\n👥 Procesando tabla 'clientes'...");
  const dbClientsMap = new Map(); // documento -> id en BD
  let clientsCreated = 0;
  let clientsUpdated = 0;

  // Cargar clientes existentes en la base de datos
  const { data: existingClients, error: errClients } = await supabase
    .from("clientes")
    .select("id, documento, nombre, telefono, email");

  if (errClients) {
    console.error("❌ Error al obtener clientes existentes:", errClients.message);
    process.exit(1);
  }

  const existingClientsByDoc = new Map(existingClients.map((c) => [c.documento, c]));
  console.log(`   - Clientes registrados actualmente en la base de datos: ${existingClients.length}`);

  for (const [doc, data] of canonicalClients.entries()) {
    const existing = existingClientsByDoc.get(doc);
    
    if (existing) {
      dbClientsMap.set(doc, existing.id);
      
      // Actualizar si los datos difieren
      const nameDiffers = existing.nombre !== data.nombre;
      const phoneDiffers = data.telefono && existing.telefono !== data.telefono;
      
      if (nameDiffers || phoneDiffers) {
        if (!isDryRun) {
          await supabase
            .from("clientes")
            .update({
              nombre: data.nombre,
              telefono: data.telefono || existing.telefono,
            })
            .eq("id", existing.id);
        }
        clientsUpdated++;
      }
    } else {
      // Crear nuevo cliente
      let newId = null;
      if (!isDryRun) {
        const { data: inserted, error: errIns } = await supabase
          .from("clientes")
          .insert({
            documento: doc,
            nombre: data.nombre,
            telefono: data.telefono,
          })
          .select("id")
          .single();

        if (errIns) {
          console.error(`❌ Error insertando cliente ${doc}:`, errIns.message);
        } else if (inserted) {
          newId = inserted.id;
        }
      } else {
        newId = `temp_client_${doc}`;
      }

      if (newId) {
        dbClientsMap.set(doc, newId);
        clientsCreated++;
      }
    }
  }

  console.log(`   - Clientes nuevos creados: ${clientsCreated}`);
  console.log(`   - Clientes actualizados: ${clientsUpdated}`);

  // ─── FASE 3: CARGA EN BASE DE DATOS (EQUIPOS) ─────────────────
  console.log("\n📦 Procesando tabla 'equipos'...");
  const dbEquipmentsMap = new Map(); // serie -> id en BD
  let equipmentsCreated = 0;
  let equipmentsUpdated = 0;

  // Cargar equipos existentes en la base de datos
  const { data: existingEquipments, error: errEquipments } = await supabase
    .from("equipos")
    .select("id, serie, modelo, tipo");

  if (errEquipments) {
    console.error("❌ Error al obtener equipos existentes:", errEquipments.message);
    process.exit(1);
  }

  const existingEquipmentsBySerie = new Map(existingEquipments.map((e) => [e.serie, e]));
  console.log(`   - Equipos registrados actualmente en la base de datos: ${existingEquipments.length}`);

  for (const [serie, modelo] of canonicalEquipments.entries()) {
    const existing = existingEquipmentsBySerie.get(serie);
    const tipo = clasificarTipoEquipo(modelo);

    if (existing) {
      dbEquipmentsMap.set(serie, existing.id);
      
      // Actualizar si el modelo o el tipo difieren
      if (existing.modelo !== modelo || existing.tipo !== tipo) {
        if (!isDryRun) {
          await supabase
            .from("equipos")
            .update({ modelo, tipo })
            .eq("id", existing.id);
        }
        equipmentsUpdated++;
      }
    } else {
      // Crear nuevo equipo
      let newId = null;
      if (!isDryRun) {
        const { data: inserted, error: errIns } = await supabase
          .from("equipos")
          .insert({
            serie,
            modelo,
            tipo,
          })
          .select("id")
          .single();

        if (errIns) {
          console.error(`❌ Error insertando equipo ${serie}:`, errIns.message);
        } else if (inserted) {
          newId = inserted.id;
        }
      } else {
        newId = `temp_equipment_${serie}`;
      }

      if (newId) {
        dbEquipmentsMap.set(serie, newId);
        equipmentsCreated++;
      }
    }
  }

  console.log(`   - Equipos nuevos creados: ${equipmentsCreated}`);
  console.log(`   - Equipos actualizados: ${equipmentsUpdated}`);

  // ─── FASE 4: POBLAR LA TABLA DE UNIÓN (CLIENTES_EQUIPOS) ──────
  console.log("\n🔗 Vinculando clientes con equipos en la tabla 'clientes_equipos'...");
  let linksProcessed = 0;
  let linksCreated = 0;

  // Cargar vínculos existentes para evitar duplicados
  const { data: existingLinks, error: errLinks } = await supabase
    .from("clientes_equipos")
    .select("cliente_id, equipo_id");

  if (errLinks) {
    console.error("❌ Error al obtener vínculos existentes:", errLinks.message);
    process.exit(1);
  }

  const existingLinksSet = new Set(existingLinks.map((l) => `${l.cliente_id}::${l.equipo_id}`));
  console.log(`   - Vínculos registrados actualmente en la base de datos: ${existingLinks.length}`);

  // Recolectar pares únicos cliente-equipo del CSV
  const uniqueLinksToCreate = new Set();
  for (const row of records) {
    const documento = normalizarDocumento(row["documento"]);
    const serie = normalizarTexto(row["serie"]);

    if (documento && serie) {
      const clienteId = dbClientsMap.get(documento);
      const equipoId = dbEquipmentsMap.get(serie);

      if (clienteId && equipoId) {
        uniqueLinksToCreate.add(`${clienteId}::${equipoId}`);
      }
    }
  }

  for (const linkKey of uniqueLinksToCreate) {
    const [cId, eId] = linkKey.split("::");
    
    // Si ya existe en la BD o tiene IDs temporales de Dry-Run
    if (existingLinksSet.has(linkKey) || cId.toString().startsWith("temp_") || eId.toString().startsWith("temp_")) {
      linksProcessed++;
      continue;
    }

    if (!isDryRun) {
      const { error: errIns } = await supabase
        .from("clientes_equipos")
        .insert({
          cliente_id: parseInt(cId, 10),
          equipo_id: parseInt(eId, 10),
        });

      if (errIns) {
        console.error(`❌ Error creando vínculo ${cId}-${eId}:`, errIns.message);
      } else {
        linksCreated++;
      }
    } else {
      linksCreated++;
    }
    linksProcessed++;
  }

  console.log(`   - Vínculos analizados: ${linksProcessed}`);
  console.log(`   - Vínculos nuevos creados en la junction table: ${linksCreated}`);

  // ─── FASE 5: ASOCIAR CLIENTE/EQUIPO EN CASOS EXISTENTES (DEL CSV) ───
  console.log("\n📋 Asociando claves foráneas cliente_id/equipo_id en la tabla 'casos'...");
  let casesUpdated = 0;

  for (const row of records) {
    const casoRaw = row["caso"] || Object.values(row)[0];
    const documento = normalizarDocumento(row["documento"]);
    const serie = normalizarTexto(row["serie"]);

    if (!casoRaw) continue;

    const numeracionCaso = casoRaw.trim().padStart(4, "0");
    const clienteId = documento ? dbClientsMap.get(documento) : null;
    const equipoId = serie ? dbEquipmentsMap.get(serie) : null;

    if (clienteId || equipoId) {
      const updateData = {};
      
      // Si son IDs numéricos reales (no temporales de Dry-Run)
      if (clienteId && !clienteId.toString().startsWith("temp_")) {
        updateData.cliente_id = clienteId;
      }
      if (equipoId && !equipoId.toString().startsWith("temp_")) {
        updateData.equipo_id = equipoId;
      }

      // También sincronizamos la data de texto legada para mantener consistencia
      if (documento) updateData.dni = documento;
      if (serie) updateData.serie = serie;
      
      if (documento && canonicalClients.has(documento)) {
        updateData.cliente = canonicalClients.get(documento).nombre;
      }
      if (serie && canonicalEquipments.has(serie)) {
        updateData.modelo = canonicalEquipments.get(serie);
      }

      if (Object.keys(updateData).length > 0) {
        if (!isDryRun) {
          const { error: errUpd } = await supabase
            .from("casos")
            .update(updateData)
            .eq("numeracion_caso", numeracionCaso);

          if (errUpd) {
            console.error(`❌ Error actualizando caso ${numeracionCaso}:`, errUpd.message);
          } else {
            casesUpdated++;
          }
        } else {
          casesUpdated++;
        }
      }
    }
  }

  console.log(`   - Casos asociados del CSV: ${casesUpdated}`);

  // ─── FASE 6: REPARAR CASOS HUÉRFANOS HISTÓRICOS EN LA BD ──────
  console.log("\n🛠️  Reparando casos huérfanos e inconexos de la base de datos...");
  let orphanEquipmentsLinked = 0;
  let orphanClientsLinked = 0;

  // Cargar todos los casos que no tengan cliente_id o equipo_id vinculados
  const { data: databaseCasos, error: errCasosDB } = await supabase
    .from("casos")
    .select("id, numeracion_caso, cliente_id, equipo_id, dni, serie");

  if (errCasosDB) {
    console.error("❌ Error cargando casos de la BD:", errCasosDB.message);
  } else if (databaseCasos) {
    console.log(`   - Casos totales en BD a inspeccionar para reparación: ${databaseCasos.length}`);
    
    // Obtener mapas consolidados de todos los clientes y equipos de la BD
    const allClientsDB = new Map(existingClients.map((c) => [c.documento, c.id]));
    const allEquipmentsDB = new Map(existingEquipments.map((e) => [e.serie, e.id]));

    // Añadir los recién creados (si no es Dry-Run)
    if (!isDryRun && clientsCreated > 0) {
      const { data: updatedClients } = await supabase.from("clientes").select("id, documento");
      if (updatedClients) updatedClients.forEach((c) => allClientsDB.set(c.documento, c.id));
    }
    if (!isDryRun && equipmentsCreated > 0) {
      const { data: updatedEquips } = await supabase.from("equipos").select("id, serie");
      if (updatedEquips) updatedEquips.forEach((e) => allEquipmentsDB.set(e.serie, e.id));
    }

    for (const c of databaseCasos) {
      const updates = {};

      // 1. Si no tiene cliente_id pero tiene dni escrito
      if (!c.cliente_id && c.dni) {
        const docNorm = normalizarDocumento(c.dni);
        const matchId = allClientsDB.get(docNorm);
        if (matchId) {
          updates.cliente_id = matchId;
          orphanClientsLinked++;
        }
      }

      // 2. Si no tiene equipo_id pero tiene serie escrita
      if (!c.equipo_id && c.serie) {
        const serieNorm = normalizarTexto(c.serie);
        const matchId = allEquipmentsDB.get(serieNorm);
        if (matchId) {
          updates.equipo_id = matchId;
          orphanEquipmentsLinked++;
        }
      }

      if (Object.keys(updates).length > 0) {
        if (!isDryRun) {
          await supabase
            .from("casos")
            .update(updates)
            .eq("id", c.id);
        }
      }
    }
  }

  console.log(`   - Casos huérfanos vinculados a un Cliente: ${orphanClientsLinked}`);
  console.log(`   - Casos huérfanos vinculados a un Equipo: ${orphanEquipmentsLinked}`);

  console.log("\n=======================================================");
  console.log(`🎉 PROCESO COMPLETADO SATISFACTORIAMENTE`);
  console.log(`   - Clientes creados/actualizados: ${clientsCreated}/${clientsUpdated}`);
  console.log(`   - Equipos creados/actualizados: ${equipmentsCreated}/${equipmentsUpdated}`);
  console.log(`   - Relaciones creadas en 'clientes_equipos': ${linksCreated}`);
  console.log(`   - Casos actualizados desde el CSV: ${casesUpdated}`);
  console.log(`   - Casos huérfanos en BD reparados: ${orphanClientsLinked + orphanEquipmentsLinked}`);
  console.log("=======================================================\n");
}

run().catch((err) => {
  console.error("❌ Ocurrió un error inesperado durante la ejecución:", err);
});
