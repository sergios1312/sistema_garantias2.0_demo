import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// ============================================================
// src/lib/rate-limit.ts
// Rate-limit persistente basado en la tabla rate_limit_log.
// Resiste reinicios y múltiples instancias serverless (Vercel),
// sin dependencias externas como Redis/Upstash.
//
// Uso típico desde una API route:
//
//   const rl = await checkRateLimit({
//     endpoint: "cuestionario",
//     ip,
//     limits: [
//       { max: 3,  windowSec: 600 },   // 3 por 10 min
//       { max: 15, windowSec: 86400 }, // 15 por día
//     ],
//   });
//   if (!rl.ok) return NextResponse.json({ error: rl.message }, { status: 429 });
//
// La función registra el intento DESPUÉS de validar las cuotas,
// así que si un endpoint falla validaciones previas el contador no
// crece innecesariamente.
// ============================================================

interface LimitWindow {
  max: number;
  windowSec: number;
}

interface CheckArgs {
  endpoint: string;
  ip: string;
  limits: LimitWindow[];
  /** Si true (default), registra el intento al pasar todas las cuotas. */
  record?: boolean;
}

interface CheckResult {
  ok: boolean;
  retryAfterSec?: number;
  message?: string;
}

// Cliente Supabase admin (service-role) singleton.
// La tabla tiene RLS habilitado, así que requiere service-role.
// Tipamos como any porque rate_limit_log no está en database.types.ts.
let _admin: SupabaseClient | null = null;
function getAdmin(): SupabaseClient {
  if (_admin) return _admin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase credentials missing for rate-limit");
  }
  _admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _admin;
}

/**
 * Verifica si una IP puede ejecutar `endpoint` según las ventanas
 * provistas. Devuelve {ok:true} si está dentro de los límites.
 * En caso de error de DB (no esperado), **falla abierto** (ok:true)
 * para no bloquear tráfico legítimo si Supabase tiene problemas.
 */
export async function checkRateLimit(args: CheckArgs): Promise<CheckResult> {
  const { endpoint, ip, limits, record = true } = args;
  if (!ip || ip === "unknown") {
    // Sin IP confiable mejor no aplicamos el límite (evita falsos positivos
    // detrás de proxies mal configurados). Aún así registramos para auditoría.
    return { ok: true };
  }

  // Todo el cuerpo va envuelto en try/catch: el contrato de esta función
  // es "fallar abierto". Nunca debe lanzar una excepción, porque se invoca
  // dentro de endpoints críticos y un fallo de rate-limit (best-effort) no
  // debe convertir una operación exitosa en un error 500.
  try {
    const bucket = `${endpoint}:${ip}`;
    const admin = getAdmin();

    // Tomamos la ventana más larga para una sola query.
    const maxWindowSec = Math.max(...limits.map((l) => l.windowSec));
    const since = new Date(Date.now() - maxWindowSec * 1000).toISOString();

    const { data, error } = await admin
      .from("rate_limit_log")
      .select("ts")
      .eq("bucket", bucket)
      .gte("ts", since)
      .order("ts", { ascending: false })
      .limit(1000);

    if (error) {
      console.error("[rate-limit] DB error, failing open:", error.message);
      return { ok: true };
    }

    const now = Date.now();
    const timestamps = (data ?? []).map((r) => new Date(r.ts as string).getTime());

    for (const lim of limits) {
      const windowStart = now - lim.windowSec * 1000;
      const count = timestamps.filter((t) => t >= windowStart).length;
      if (count >= lim.max) {
        const oldest = timestamps
          .filter((t) => t >= windowStart)
          .sort((a, b) => a - b)[0];
        const retryAfterMs = oldest + lim.windowSec * 1000 - now;
        const retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
        return {
          ok: false,
          retryAfterSec,
          message: `Demasiadas solicitudes. Intente nuevamente en ${formatRetry(retryAfterSec)}.`,
        };
      }
    }

    if (record) {
      // Mejor esfuerzo: si falla el insert no bloqueamos al usuario.
      await admin
        .from("rate_limit_log")
        .insert({ bucket, ip })
        .then(({ error: e }) => {
          if (e) console.error("[rate-limit] insert error:", e.message);
        });

      // Limpieza oportunista (~1 % de las requests) para evitar crecimiento.
      if (Math.random() < 0.01) {
        void admin.rpc("rate_limit_log_cleanup").then(({ error: e }) => {
          if (e) console.error("[rate-limit] cleanup error:", e.message);
        });
      }
    }

    return { ok: true };
  } catch (e) {
    console.error("[rate-limit] excepción inesperada, failing open:", e);
    return { ok: true };
  }
}

function formatRetry(sec: number): string {
  if (sec < 60) return `${sec} segundos`;
  if (sec < 3600) return `${Math.ceil(sec / 60)} minutos`;
  return `${Math.ceil(sec / 3600)} horas`;
}

/**
 * Rate-limit del rastreo público que cuenta CASOS DISTINTOS por IP, no
 * peticiones totales. Un cliente que consulta UNA y otra vez el MISMO caso
 * (recargar, refrescar el estado durante el día) no consume cuota; el límite
 * apunta a la enumeración: probar muchos códigos/casos diferentes seguidos.
 *
 * Convención de almacenamiento en `rate_limit_log` para este endpoint:
 *   · bucket = "rastreo:<ip>"   → agrupa todas las consultas de una IP (usa el
 *                                  índice (bucket, ts) con igualdad exacta).
 *   · columna `ip` = caseKey    → la CLAVE del caso consultado (no la IP, que
 *                                  ya va en el bucket). Cada fila = un caso
 *                                  distinto que esa IP consultó.
 *
 * Se invoca DESPUÉS de validar que la consulta es bien formada (código válido
 * o N° + serie), para que las peticiones inválidas no consuman cuota.
 * Igual que checkRateLimit, FALLA ABIERTO ante errores de BD.
 */
export async function checkRastreoRateLimit(args: {
  ip: string;
  caseKey: string;
  limits: LimitWindow[];
}): Promise<CheckResult> {
  const { ip, caseKey, limits } = args;
  if (!ip || ip === "unknown") return { ok: true };
  if (!caseKey) return { ok: true };

  try {
    const admin = getAdmin();
    const bucket = `rastreo:${ip}`;
    const maxWindowSec = Math.max(...limits.map((l) => l.windowSec));
    const since = new Date(Date.now() - maxWindowSec * 1000).toISOString();

    const { data, error } = await admin
      .from("rate_limit_log")
      .select("ts, ip")
      .eq("bucket", bucket)
      .gte("ts", since)
      .order("ts", { ascending: false })
      .limit(1000);

    if (error) {
      console.error("[rate-limit] rastreo DB error, failing open:", error.message);
      return { ok: true };
    }

    // Cada fila: { t: instante de la consulta, key: caso consultado }.
    const rows = (data ?? []).map((r) => ({
      t: new Date(r.ts as string).getTime(),
      key: (r.ip as string | null) ?? "",
    }));
    const now = Date.now();

    // ¿Esta IP ya consultó ESTE MISMO caso dentro de la ventana? → es una
    // repetición: se permite siempre y no consume cuota ni se vuelve a registrar.
    if (rows.some((r) => r.key === caseKey)) {
      return { ok: true };
    }

    // Caso NUEVO para esta IP → contar CASOS DISTINTOS por ventana.
    for (const lim of limits) {
      const windowStart = now - lim.windowSec * 1000;
      const enVentana = rows.filter((r) => r.t >= windowStart);
      const casosDistintos = new Set(enVentana.map((r) => r.key)).size;
      if (casosDistintos >= lim.max) {
        const oldest = enVentana.map((r) => r.t).sort((a, b) => a - b)[0];
        const retryAfterMs = oldest + lim.windowSec * 1000 - now;
        const retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
        return {
          ok: false,
          retryAfterSec,
          message: `Demasiadas consultas. Intenta nuevamente en ${formatRetry(retryAfterSec)}.`,
        };
      }
    }

    // Dentro de cuota → registrar el caso nuevo (caseKey en la columna `ip`).
    await admin
      .from("rate_limit_log")
      .insert({ bucket, ip: caseKey })
      .then(({ error: e }) => {
        if (e) console.error("[rate-limit] rastreo insert error:", e.message);
      });

    if (Math.random() < 0.01) {
      void admin.rpc("rate_limit_log_cleanup").then(({ error: e }) => {
        if (e) console.error("[rate-limit] cleanup error:", e.message);
      });
    }

    return { ok: true };
  } catch (e) {
    console.error("[rate-limit] rastreo excepción inesperada, failing open:", e);
    return { ok: true };
  }
}

/**
 * Registra un intento en el bucket SIN evaluar cuotas. Pensado para contar
 * solo los intentos FALLIDOS (p.ej. login: el pre-check corre con record:false
 * y este insert se hace únicamente cuando la credencial falla, para no
 * penalizar a varios usuarios legítimos detrás de la misma IP de oficina).
 * Mejor esfuerzo: nunca lanza.
 */
export async function registrarIntento(endpoint: string, clave: string): Promise<void> {
  if (!clave || clave === "unknown") return;
  try {
    const admin = getAdmin();
    const { error } = await admin
      .from("rate_limit_log")
      .insert({ bucket: `${endpoint}:${clave}`, ip: clave });
    if (error) console.error("[rate-limit] registrarIntento error:", error.message);
  } catch (e) {
    console.error("[rate-limit] registrarIntento excepción:", e);
  }
}
