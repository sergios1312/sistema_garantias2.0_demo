// scripts/leer_excel_sucursales.mjs (SOLO LECTURA — diagnóstico)
// Vuelca el contenido de docs/sucursales.xlsx para analizarlo.
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/leer_excel_sucursales.mjs
import ExcelJS from "exceljs";

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile("docs/sucursales.xlsx");

wb.eachSheet((sheet) => {
  console.log(`\n===== HOJA: "${sheet.name}"  (filas: ${sheet.rowCount}, cols: ${sheet.columnCount}) =====`);
  sheet.eachRow({ includeEmpty: false }, (row, n) => {
    const vals = (row.values || []).map((v) => {
      if (v && typeof v === "object" && "text" in v) return v.text;       // hipervínculos
      if (v && typeof v === "object" && "result" in v) return v.result;   // fórmulas
      return v;
    });
    console.log(`Fila ${String(n).padStart(2)}: ${JSON.stringify(vals)}`);
  });
});
