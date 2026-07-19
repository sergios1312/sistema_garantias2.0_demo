import fs from "fs";
import path from "path";
import { parse } from "csv-parse/sync";

// Helper normalization functions to match the migration logic
function normalizarTexto(texto) {
  if (!texto) return "";
  return texto
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function normalizarDocumento(doc) {
  if (!doc) return "";
  let d = doc.trim();
  if (d.length > 11) {
    return d.substring(0, 11);
  }
  if (d.length > 0 && d.length < 8) {
    return d.padStart(8, "0");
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

function runAnalysis() {
  const csvPath = path.resolve(process.cwd(), "Datos lark(datos).csv");
  if (!fs.existsSync(csvPath)) {
    console.error(`❌ No se encontró el archivo: ${csvPath}`);
    process.exit(1);
  }

  console.log("📖 Leyendo CSV...");
  const rawData = fs.readFileSync(csvPath, "latin1");
  const records = parse(rawData, {
    delimiter: ";",
    columns: true,
    skip_empty_lines: true,
  });

  console.log(`📊 Total registros leídos: ${records.length}`);

  let validClients = 0;
  let validEquipments = 0;
  let bothValid = 0;
  let emptyRows = 0;

  const docToName = new Map();
  const serieToModel = new Map();
  const duplicateDocs = new Map();
  const duplicateSeries = new Map();

  const uniqueClients = new Set();
  const uniqueEquipments = new Set();
  const uniqueLinks = new Set();

  for (let i = 0; i < records.length; i++) {
    const row = records[i];
    
    // Some lines might not have the correct headers, let's normalize keys
    const casoRaw = row["caso"] || Object.values(row)[0];
    const nombre = normalizarTexto(row["nombre"]);
    const documento = normalizarDocumento(row["documento"]);
    const telefono = (row["telefono"] || "").trim();
    const modelo = normalizarTexto(row["modelo"]);
    const serie = normalizarTexto(row["serie"]);

    const hasClient = !!documento;
    const hasEquipment = !!serie;

    if (!hasClient && !hasEquipment) {
      emptyRows++;
      continue;
    }

    if (hasClient) {
      validClients++;
      uniqueClients.add(documento);
      
      if (docToName.has(documento)) {
        const prevName = docToName.get(documento);
        if (prevName !== nombre && nombre !== "") {
          if (!duplicateDocs.has(documento)) {
            duplicateDocs.set(documento, new Set([prevName]));
          }
          duplicateDocs.get(documento).add(nombre);
        }
      } else {
        docToName.set(documento, nombre);
      }
    }

    if (hasEquipment) {
      validEquipments++;
      uniqueEquipments.add(serie);

      if (serieToModel.has(serie)) {
        const prevModel = serieToModel.get(serie);
        if (prevModel !== modelo && modelo !== "") {
          if (!duplicateSeries.has(serie)) {
            duplicateSeries.set(serie, new Set([prevModel]));
          }
          duplicateSeries.get(serie).add(modelo);
        }
      } else {
        serieToModel.set(serie, modelo);
      }
    }

    if (hasClient && hasEquipment) {
      bothValid++;
      uniqueLinks.add(`${documento}::${serie}`);
    }
  }

  console.log("\n=================== RESUMEN GENERAL ===================");
  console.log(`- Registros vacíos/incompletos (sin DNI ni Serie): ${emptyRows}`);
  console.log(`- Registros con Cliente (DNI/RUC válido): ${validClients}`);
  console.log(`- Registros con Equipo (Serie válida): ${validEquipments}`);
  console.log(`- Registros con Ambos (Vínculo potencial): ${bothValid}`);
  console.log("-------------------------------------------------------");
  console.log(`- Clientes ÚNICOS por Documento: ${uniqueClients.size}`);
  console.log(`- Equipos ÚNICOS por Serie: ${uniqueEquipments.size}`);
  console.log(`- Vínculos Cliente-Equipo ÚNICOS: ${uniqueLinks.size}`);
  console.log("=======================================================\n");

  if (duplicateDocs.size > 0) {
    console.log("⚠️ ALERTA: Documentos repetidos con diferentes nombres:");
    let limit = 5;
    for (const [doc, names] of duplicateDocs.entries()) {
      if (limit-- <= 0) {
        console.log(`  ... y ${duplicateDocs.size - 5} documentos más.`);
        break;
      }
      console.log(`  - Documento ${doc}: [${Array.from(names).join(" | ")}]`);
    }
    console.log("");
  }

  if (duplicateSeries.size > 0) {
    console.log("⚠️ ALERTA: Series repetidas con diferentes modelos:");
    let limit = 5;
    for (const [serie, models] of duplicateSeries.entries()) {
      if (limit-- <= 0) {
        console.log(`  ... y ${duplicateSeries.size - 5} series más.`);
        break;
      }
      console.log(`  - Serie ${serie}: [${Array.from(models).join(" | ")}]`);
    }
    console.log("");
  }
}

runAnalysis();
