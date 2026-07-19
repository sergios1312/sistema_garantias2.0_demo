// ============================================================
// GET /api/cron/notify-casos
//
// Disparado automáticamente por Vercel Cron Jobs cada lunes a las
// 8:00 am hora Lima (= 13:00 UTC, definido en vercel.json).
//
// También puede llamarse manualmente con:
//   curl -H "Authorization: Bearer <CRON_SECRET>" \
//        https://tudominio.com/api/cron/notify-casos
//
// Variable de entorno requerida: CRON_SECRET
// ============================================================
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { obtenerCasosDesdeDB } from "@/lib/casos";
import { procesarCorreosCasosAbiertos, SUCURSALES_MAESTRAS } from "@/lib/notify-casos";
import { getConfigPedidos } from "@/app/(dashboard)/inventario/config-actions";

export const dynamic = "force-dynamic";
// El bucle envía un correo con adjunto Excel por sucursal, con pausas de 2-5 s
// entre cada uno: con ~10 sucursales puede acercarse al límite por defecto (10s)
// y morir a la mitad. Subimos a 300 s (máx. del plan Pro) para que complete.
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  // ── Verificar token del cron ──────────────────────────────
  // Comparación de tiempo constante. Fail-closed: si CRON_SECRET no está
  // configurado, se rechaza todo (evita que "Bearer undefined" pase).
  const authHeader = request.headers.get("authorization") ?? "";
  const cronSecret = process.env.CRON_SECRET;
  const esperado = cronSecret ? Buffer.from(`Bearer ${cronSecret}`) : null;
  const recibido = Buffer.from(authHeader);
  if (!esperado || recibido.length !== esperado.length || !timingSafeEqual(recibido, esperado)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Cargar casos y configuración en paralelo
    const [casos, config] = await Promise.all([
      obtenerCasosDesdeDB(),
      getConfigPedidos(),
    ]);

    // Enviar a todas las sucursales maestras (igual que el panel manual)
    const result = await procesarCorreosCasosAbiertos(
      casos,
      SUCURSALES_MAESTRAS,
      config.modo_prueba
    );

    console.log(
      `[CRON notify-casos] modoPrueba=${config.modo_prueba} | ` +
      `notificados=${result.notificados} | sucursales=${result.megaReporte.join(", ")}`
    );

    // Si el procesamiento falló por completo, devolver 500 para que Vercel
    // marque la ejecución como fallida (dispara alerta/reintento) en lugar de
    // tragarse el error con un 200.
    if (!result.success) {
      console.error("[CRON notify-casos] Falló el procesamiento:", result.error);
      return NextResponse.json(result, { status: 500 });
    }

    return NextResponse.json(result);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Error desconocido";
    console.error("[CRON notify-casos] Error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
