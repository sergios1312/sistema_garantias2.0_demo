import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRastreoRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/security";
import { getSession } from "@/lib/auth";
import { getRastreoActivo } from "@/app/(dashboard)/inventario/config-actions";
import { normalizarTexto } from "@/utils/normalizers";
import {
  normalizarCodigo,
  esCodigoValido,
  estadoARastreo,
  calcularEstimacion,
  type ResultadoRastreo,
  type HitoRastreo,
} from "@/lib/rastreo";

// ============================================================
// POST /api/rastreo  (público, OCULTO tras el flag `rastreo_activo`)
// Permite a un cliente consultar el estado de su caso por:
//   · código de seguimiento, o
//   · N° de caso + serie del equipo (casos antiguos).
// Devuelve SOLO datos no sensibles (estado, modelo, hitos por fecha).
// NO expone nombre, DNI, teléfono, descripción ni el N° de caso.
// ============================================================

export const dynamic = "force-dynamic";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const NO_ENCONTRADO: ResultadoRastreo = {
  encontrado: false,
  modelo: null,
  numeracionCaso: null,
  etapa: { etiqueta: "—", progreso: 0 },
  hitos: [],
  estimacion: null,
};

export async function POST(request: NextRequest) {
  // 1. Sesión (memoizada por request). Determina si quien consulta es admin, lo
  //    que habilita DOS cosas: ver el rastreo aunque esté apagado para el público
  //    (vista previa) y quedar EXENTO del rate-limit anti-enumeración.
  const [activo, session] = await Promise.all([getRastreoActivo(), getSession()]);
  const esAdmin = session?.role === "admin";

  // Si el flag está apagado, el rastreo queda OCULTO para el público (404, como
  // si el endpoint no existiera). El admin con sesión sí puede consultarlo.
  if (!activo && !esAdmin) {
    return NextResponse.json({ error: "No disponible." }, { status: 404 });
  }

  // 2. Parsear y normalizar la consulta.
  const body = await request.json().catch(() => ({} as Record<string, unknown>));
  const codigo = body.codigo ? normalizarCodigo(String(body.codigo)).slice(0, 12) : "";
  let numeracion = body.numeracion ? String(body.numeracion).trim().slice(0, 30) : "";
  // Canonicaliza el N° a la forma almacenada (entero sin ceros de más, con un
  // mínimo de 4 dígitos por padStart(4)): "42", "0042" y "00042" → "0042". Así el
  // match en BD y la clave del rate-limit son estables ante el padding tipeado.
  if (numeracion && /^\d+$/.test(numeracion)) numeracion = numeracion.replace(/^0+(?=\d)/, "").padStart(4, "0");
  const serie = body.serie ? normalizarTexto(String(body.serie)).slice(0, 50) : "";

  // 3. Determinar el modo de consulta y la CLAVE del caso (para el rate-limit
  //    por caso distinto). Si la consulta es inválida, 400 sin consumir cuota.
  let caseKey = "";
  if (codigo && esCodigoValido(codigo)) {
    caseKey = `c:${codigo}`;
  } else if (numeracion && serie) {
    caseKey = `n:${numeracion}:${serie}`;
  } else {
    return NextResponse.json(
      { error: "Ingresa el código de seguimiento, o el N° de caso y la serie." },
      { status: 400 }
    );
  }

  // 4. Rate-limit por CASO DISTINTO (no por petición): repetir el mismo caso no
  //    consume cuota; el tope apunta a la enumeración de casos diferentes. El
  //    admin autenticado queda EXENTO (no es un enumerador; "siempre puede verlo").
  if (!esAdmin) {
    const ip = getClientIp(request);
    const rl = await checkRastreoRateLimit({
      ip,
      caseKey,
      limits: [
        { max: 10, windowSec: 600 },    // 10 casos distintos por 10 min
        { max: 50, windowSec: 86400 },  // 50 casos distintos por día
      ],
    });
    if (!rl.ok) return NextResponse.json({ error: rl.message }, { status: 429 });
  }

  type CasoRow = {
    id: number;
    numeracion_caso: string;
    estado_caso: string | null;
    estado_general: string | null;
    fecha_ingreso: string | null;
    fecha_salida: string | null;
    created_at: string | null;
    modelo: string | null;
    numero_caso_dealer?: string | null;
    serie?: string | null;
    equipos?: { modelo: string | null; serie: string | null } | null;
  };

  let caso: CasoRow | null = null;
  let recibidoEn: string | null = null;
  let modeloRespuesta: string | null = null;

  if (codigo && esCodigoValido(codigo)) {
    // Por código → respuesta → caso vinculado (si ya existe).
    const { data: r, error: errR } = await supabase
      .from("respuestas_cuestionario")
      .select("id, created_at, equipos(modelo)")
      .eq("codigo_seguimiento", codigo)
      .maybeSingle();
    if (errR) console.error("[rastreo] error consultando por código (¿falta aplicar sql/rastreo.sql?):", errR.code, errR.message);
    if (r) {
      recibidoEn = (r as any).created_at ?? null;
      modeloRespuesta = (r as any).equipos?.modelo ?? null;
      // Una respuesta puede tener MÁS de un caso vinculado: maybeSingle()
      // fallaba con PGRST116 y el rastreo quedaba "sin caso". Se toma el
      // caso más reciente.
      const { data: casosVinculados, error: errC } = await supabase
        .from("casos")
        .select("id, numeracion_caso, estado_caso, estado_general, fecha_ingreso, fecha_salida, created_at, modelo, numero_caso_dealer, equipos(modelo, serie)")
        .eq("respuestas_id", (r as any).id)
        .eq("estado_sistema", "activo")
        .order("id", { ascending: false })
        .limit(1);
      if (errC) console.error("[rastreo] error consultando caso:", errC.message);
      caso = (casosVinculados?.[0] as unknown as CasoRow) ?? null;
    } else {
      return NextResponse.json(NO_ENCONTRADO);
    }
  } else if (numeracion && serie) {
    // Por N° de caso + serie (validación cruzada).
    const { data: c, error: errC2 } = await supabase
      .from("casos")
      .select("id, numeracion_caso, estado_caso, estado_general, fecha_ingreso, fecha_salida, created_at, modelo, numero_caso_dealer, serie, equipos(modelo, serie)")
      .eq("numeracion_caso", numeracion)
      .eq("estado_sistema", "activo")
      .maybeSingle();
    if (errC2) console.error("[rastreo] error consultando caso por N°:", errC2.message);
    if (c) {
      const serieCaso = normalizarTexto((c as unknown as CasoRow).equipos?.serie ?? (c as unknown as CasoRow).serie ?? "");
      if (serieCaso && serieCaso === serie) caso = c as unknown as CasoRow;
    }
  }

  if (!caso && !recibidoEn) {
    return NextResponse.json(NO_ENCONTRADO);
  }

  // Construir resultado (solo datos no sensibles).
  const cerrado = caso?.estado_general === "CERRADO" || !!caso?.fecha_salida;
  const etapa = estadoARastreo(caso?.estado_caso ?? null, cerrado, !!caso);
  const modelo = caso?.equipos?.modelo ?? caso?.modelo ?? modeloRespuesta ?? null;

  const hitos: HitoRastreo[] = [];
  const recibido = recibidoEn ?? caso?.created_at ?? null;
  if (recibido) hitos.push({ fecha: recibido, titulo: "Solicitud recibida" });
  if (caso?.fecha_ingreso) hitos.push({ fecha: caso.fecha_ingreso, titulo: "Equipo recibido en sucursal" });

  if (caso?.numeracion_caso) {
    const { data: pedidos, error: errPed } = await supabase
      .from("historial_pedidos")
      .select("fecha_pedido")
      .eq("numero_caso", caso.numeracion_caso)
      .order("fecha_pedido", { ascending: true })
      .limit(1);
    if (errPed) console.error("[rastreo] error consultando hito repuesto:", errPed.message);
    if (pedidos && pedidos.length > 0 && (pedidos[0] as any).fecha_pedido) {
      hitos.push({ fecha: (pedidos[0] as any).fecha_pedido, titulo: "Repuesto solicitado" });
    }
  }

  // Si el caso tiene N° DealerSysteam, la garantía se está gestionando con la
  // marca. Se data con la fecha en que se registró ese N° (del historial del
  // caso); si no hay registro, se aproxima con la fecha de ingreso.
  if (caso?.numero_caso_dealer && caso?.id) {
    const { data: histDealer, error: errDealer } = await supabase
      .from("casos_historial")
      .select("fecha_cambio")
      .eq("caso_id", caso.id)
      .ilike("descripcion_cambio", "%DealerSysteam%")
      .order("fecha_cambio", { ascending: true })
      .limit(1);
    if (errDealer) console.error("[rastreo] error consultando hito dealer:", errDealer.message);
    const fechaDealer = (histDealer?.[0] as any)?.fecha_cambio ?? caso.fecha_ingreso ?? recibido ?? null;
    if (fechaDealer) hitos.push({ fecha: fechaDealer, titulo: "Confirmando garantía con la marca" });
  }

  if (caso?.fecha_salida) hitos.push({ fecha: caso.fecha_salida, titulo: "Caso cerrado / equipo listo" });

  // Ordenar la línea de tiempo cronológicamente (las fechas pueden no llegar en orden).
  hitos.sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());

  // Fecha estimada de término (aproximada; se recalcula en cada consulta). El
  // reloj arranca en la RECEPCIÓN física del equipo (fecha_ingreso): si el
  // equipo aún no llegó al taller, no se promete un plazo de reparación.
  const estimacion = calcularEstimacion({
    progreso: etapa.progreso,
    cerrado,
    inicioISO: caso?.fecha_ingreso ?? null,
    ahora: new Date(),
  });

  const resultado: ResultadoRastreo = {
    encontrado: true,
    modelo,
    // El N° de caso NO se expone: si el cliente lo necesita, contacta al técnico.
    numeracionCaso: null,
    etapa,
    hitos,
    estimacion,
  };
  return NextResponse.json(resultado);
}
