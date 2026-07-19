const fs = require('fs');
const path = require('path');

// Leer variables de entorno desde .env.local
const envPath = path.join(__dirname, '..', '.env.local');
const envContent = fs.readFileSync(envPath, 'utf8');

const getEnvVar = (key) => {
  const match = envContent.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return match ? match[1].trim() : null;
};

const supabaseUrl = getEnvVar('NEXT_PUBLIC_SUPABASE_URL');
const supabaseKey = getEnvVar('SUPABASE_SERVICE_ROLE_KEY');

if (!supabaseUrl || !supabaseKey) {
  console.error("No se encontraron las variables de Supabase en .env.local");
  process.exit(1);
}

const headers = {
  'apikey': supabaseKey,
  'Authorization': `Bearer ${supabaseKey}`,
  'Content-Type': 'application/json'
};

async function fetchAll(endpoint) {
  let allData = [];
  let offset = 0;
  const limit = 1000;
  let hasMore = true;

  while (hasMore) {
    const url = `${supabaseUrl}/rest/v1/${endpoint}&limit=${limit}&offset=${offset}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error en API (${res.status}): ${errText}`);
    }
    const data = await res.json();
    allData = allData.concat(data);
    if (data.length < limit) {
      hasMore = false;
    } else {
      offset += limit;
    }
  }
  return allData;
}

async function run() {
  try {
    console.log("Conectando a Supabase...");
    
    // Obtener sucursales
    const sucursales = await fetchAll('sucursales?select=id,nombre_ciudad,nombre_tecnico');
    console.log(`Cargadas ${sucursales.length} sucursales.`);

    // Obtener todo el inventario
    const inventario = await fetchAll('inventario?select=sucursal_id,repuesto_id,cantidad');
    console.log(`Cargados ${inventario.length} registros de inventario.`);

    // Agrupar
    const sucursalStats = {};
    
    // Inicializar stats para cada sucursal
    sucursales.forEach(s => {
      sucursalStats[s.id] = {
        id: s.id,
        nombre: s.nombre_ciudad || s.nombre_tecnico || `Sucursal ${s.id}`,
        itemsUnicosConStock: 0,
        itemsTotalesRegistrados: 0,
        stockTotal: 0
      };
    });

    // Procesar inventario
    inventario.forEach(inv => {
      const stat = sucursalStats[inv.sucursal_id];
      if (stat) {
        stat.itemsTotalesRegistrados++;
        if (inv.cantidad > 0) {
          stat.itemsUnicosConStock++;
          stat.stockTotal += inv.cantidad;
        }
      }
    });

    // Generar reporte
    const rows = [
      ['ID Sucursal', 'Sucursal (Ciudad)', 'Items Unicos en Catalogo', 'Items con Stock > 0', 'Cantidad Total de Repuestos (Suma)']
    ];

    Object.values(sucursalStats).forEach(s => {
      rows.push([
        s.id,
        s.nombre,
        s.itemsTotalesRegistrados,
        s.itemsUnicosConStock,
        s.stockTotal
      ]);
    });

    const csvContent = rows.map(r => r.join(',')).join('\n');
    const outputPath = path.join(__dirname, '..', 'reporte_repuestos_sucursal.csv');
    fs.writeFileSync(outputPath, csvContent, 'utf8');

    console.log(`\nReporte generado con éxito en: ${outputPath}\n`);
    
    // Mostrar resumen en consola
    console.table(Object.values(sucursalStats).map(s => ({
      'Sucursal': s.nombre,
      'Items Registrados': s.itemsTotalesRegistrados,
      'Items con Stock': s.itemsUnicosConStock,
      'Stock Total (Cantidad)': s.stockTotal
    })));

  } catch (error) {
    console.error("Error ejecutando el query:", error);
  }
}

run();
