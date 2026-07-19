// Test de lógica pura: contarDiasHabiles (lun-vie, excluye sáb y dom).
// Ejecutar: & "C:\Program Files\nodejs\node.exe" --experimental-strip-types scripts/test_dias_habiles.mts
import { contarDiasHabiles } from "../src/lib/rtat.ts";

// Anclas (2026): 06-22=Lun, 06-26=Vie, 06-27=Sáb, 06-28=Dom, 06-29=Lun,
//                06-19=Vie, 06-20=Sáb, 07-03=Vie.
const casos: Array<[string, string, number, string]> = [
  ["2026-06-22", "2026-06-22", 1, "Lun→mismo Lun = 1"],
  ["2026-06-22", "2026-06-26", 5, "Lun→Vie misma semana = 5"],
  ["2026-06-22", "2026-06-28", 5, "Lun→Dom (sáb+dom no cuentan) = 5"],
  ["2026-06-22", "2026-06-29", 6, "Lun→Lun siguiente = 6"],
  ["2026-06-27", "2026-06-27", 0, "Sáb→mismo Sáb = 0"],
  ["2026-06-28", "2026-06-28", 0, "Dom→mismo Dom = 0"],
  ["2026-06-26", "2026-06-29", 2, "Vie→Lun (solo Vie+Lun) = 2"],
  ["2026-06-20", "2026-06-22", 1, "Sáb→Lun (solo Lun) = 1"],
  ["2026-06-22", "2026-07-03", 10, "dos semanas lun-vie = 10"],
  ["2026-06-26", "2026-06-22", 0, "inicio>fin = 0"],
];

let fallos = 0;
for (const [ini, fin, esperado, desc] of casos) {
  const got = contarDiasHabiles(ini, fin);
  const ok = got === esperado;
  if (!ok) fallos++;
  console.log(`${ok ? "✅" : "❌"} ${desc}  →  got=${got} esperado=${esperado}`);
}
console.log(fallos === 0 ? "\nTODO OK" : `\n${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
