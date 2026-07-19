"use client";

import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { Upload, X, FileText, Film, CheckCircle2, Loader2, AlertCircle, MapPin, Navigation, Phone, ExternalLink, Copy, Search } from "lucide-react";
import { BuscadorClientes, type ClienteDB } from "@/components/ui/BuscadorClientes";
import { BuscadorEquipos, type EquipoDB } from "@/components/ui/BuscadorEquipos";
import {
  distanciaHaversineKm,
  formatDistanciaKm,
  formatDuracion,
  NIVEL_INFO,
  type SucursalPublica,
} from "@/lib/geo";

// ─── Types ─────────────────────────────────────────────────
interface UbicacionIp { lat: number; lng: number; ciudad: string | null; }

interface Props {
  sucursales: SucursalPublica[];
  ubicacionIp: UbicacionIp | null;
  rastreoActivo: boolean;
  /** El admin ve el acceso al rastreo aunque esté apagado para el público. */
  esAdmin?: boolean;
}

interface ArchivoPreview {
  file: File;
  preview: string | null;
  tipo: "image" | "video" | "raw";
}

// Referencia mínima de un archivo ya subido a Cloudinary, para poder
// limpiarlo si el envío falla después de la subida.
interface ArchivoSubido {
  public_id: string;
  tipo: string;
}

// Respuesta del endpoint de firma. La transformación la decide el servidor.
interface FirmaUpload {
  signature: string;
  timestamp: number;
  cloudName: string;
  apiKey: string;
  folder: string;
  transformation: string | null;
}

interface ArchivoCloudinario {
  url: string;
  public_id: string;
  tipo: string;
  nombre_original: string;
  tamaño_bytes: number;
  formato: string;
}

type FormStatus = "idle" | "submitting" | "success" | "error";

// ─── Helpers ───────────────────────────────────────────────
function getTipoArchivo(file: File): "image" | "video" | "raw" {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  // Fallback por extensión: algunos móviles no reportan MIME (p.ej. HEIC/HEIF).
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "bmp", "tif", "tiff", "avif"].includes(ext)) return "image";
  if (["mp4", "mov", "webm", "avi", "mkv", "m4v", "3gp", "hevc"].includes(ext)) return "video";
  return "raw";
}

// Detección de PDF tolerante al MIME ausente. iOS (Archivos/iCloud/Mail) y
// algunos Android entregan PDFs con file.type vacío o "application/octet-stream";
// en esos casos se rescata por extensión. En Windows el MIME llega correcto, así
// que el comportamiento no cambia. Simétrico al fallback de getTipoArchivo.
function esArchivoPdf(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (mime === "application/pdf") return true;
  if (mime === "" || mime === "application/octet-stream") {
    return file.name.toLowerCase().endsWith(".pdf");
  }
  return false;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}

const ACCEPTED_FACTURAS = ".pdf,application/pdf";
// "image/*" abre directamente cámara/galería en móviles y admite formatos
// nativos como HEIC/HEIF que algunos teléfonos no reportan por extensión.
// Los videos NO se suben por aquí: pesan demasiado para una subida fiable
// desde el móvil, así que se comparten por el campo "Link de videos".
const ACCEPTED_EVIDENCIAS = "image/*";

const MAX_FACTURAS = 2;
const MAX_TOTAL_FACTURAS_MB = 15; // límite total (PDFs); holgura para escaneos desde el móvil
const MAX_EVIDENCIAS = 5;
const MAX_TOTAL_EVIDENCIAS_MB = 50; // límite total (solo fotos)
const MAX_IMAGEN_MB = 20;           // límite por foto

// ─── Component ─────────────────────────────────────────────
export function FormularioCuestionario({ sucursales, ubicacionIp, rastreoActivo, esAdmin }: Props) {
  // Acceso al rastreo: público solo si la feature está activa; el admin, siempre.
  const mostrarRastreo = rastreoActivo || esAdmin;
  // Form fields
  const [sucursalId, setSucursalId] = useState("");
  const [clienteSeleccionado, setClienteSeleccionado] = useState<ClienteDB | null>(null);
  const [equipoSeleccionado, setEquipoSeleccionado] = useState<EquipoDB | null>(null);
  const [equipoManual, setEquipoManual] = useState<{ tipo: string; modelo: string; serie: string }>({ tipo: "", modelo: "", serie: "" });
  const [fechaEvento, setFechaEvento] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [adicionales, setAdicionales] = useState("");
  const [linkVideos, setLinkVideos] = useState("");

  // File state
  const [facturas, setFacturas] = useState<ArchivoPreview[]>([]);
  const [evidencias, setEvidencias] = useState<ArchivoPreview[]>([]);

  // Honeypot — campo trampa invisible para detectar bots.
  // Si llega lleno al backend, la request se descarta silenciosamente.
  const [honeypot, setHoneypot] = useState("");

  // UI state
  const [status, setStatus] = useState<FormStatus>("idle");
  const [codigoSeguimiento, setCodigoSeguimiento] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [mostrarAdvertenciaArchivos, setMostrarAdvertenciaArchivos] = useState(false);

  const facturasRef = useRef<HTMLInputElement>(null);
  const evidenciasRef = useRef<HTMLInputElement>(null);

  // ─── Búsqueda remota de cliente por documento exacto ─────
  // PRIVACIDAD: la página pública ya no descarga las tablas de clientes y
  // equipos. El cliente se busca contra /api/cuestionario/buscar-cliente con
  // su documento COMPLETO, y la respuesta incluye SUS equipos vinculados.
  const [equiposCliente, setEquiposCliente] = useState<EquipoDB[]>([]);

  const buscarClientePorDocumento = useCallback(
    async (documento: string): Promise<ClienteDB[]> => {
      const res = await fetch("/api/cuestionario/buscar-cliente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documento: documento.trim() }),
      });
      const json = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) {
        throw new Error((json.error as string) || "No se pudo buscar. Intente nuevamente.");
      }
      setEquiposCliente(Array.isArray(json.equipos) ? (json.equipos as EquipoDB[]) : []);
      return json.cliente ? [json.cliente as ClienteDB] : [];
    },
    []
  );

  const equiposClienteIds = useMemo(
    () => equiposCliente.map((e) => e.id),
    [equiposCliente]
  );

  // ─── Ubicación del usuario y orden por cercanía ─────────
  // Arranca con la ubicación aproximada por IP (si Vercel la proveyó);
  // el botón "Usar mi ubicación" la refina con GPS.
  const [ubicacionUsuario, setUbicacionUsuario] = useState<{ lat: number; lng: number } | null>(
    ubicacionIp ? { lat: ubicacionIp.lat, lng: ubicacionIp.lng } : null
  );
  const [gpsStatus, setGpsStatus] = useState<"idle" | "cargando" | "ok" | "error">("idle");
  // Sede 🔴 pendiente de confirmación (modal de advertencia).
  const [confirmarSaturada, setConfirmarSaturada] = useState<SucursalPublica | null>(null);
  // Distancias/tiempos por carretera (Mapbox). null = sin datos → fallback Haversine.
  const [distanciasMapbox, setDistanciasMapbox] = useState<
    Record<number, { duracionSeg: number; distanciaM: number }> | null
  >(null);

  const usarMiUbicacion = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("error");
      return;
    }
    setGpsStatus("cargando");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUbicacionUsuario({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsStatus("ok");
      },
      () => setGpsStatus("error"),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  }, []);

  // Cuando hay ubicación, pide a Mapbox los tiempos/distancias por carretera.
  // Si falla (o no hay token), distanciasMapbox queda null → se usa Haversine.
  useEffect(() => {
    if (!ubicacionUsuario) { setDistanciasMapbox(null); return; }
    let cancelado = false;
    (async () => {
      try {
        const res = await fetch("/api/cuestionario/distancias", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat: ubicacionUsuario.lat, lng: ubicacionUsuario.lng }),
        });
        if (!res.ok) throw new Error("ruta no disponible");
        const json = await res.json();
        if (cancelado) return;
        const d = json?.distancias;
        setDistanciasMapbox(d && Object.keys(d).length > 0 ? d : null);
      } catch {
        if (!cancelado) setDistanciasMapbox(null); // fallback Haversine
      }
    })();
    return () => { cancelado = true; };
  }, [ubicacionUsuario]);

  // Sucursales con distancia/tiempo, ordenadas por cercanía.
  // Prioriza la ruta real de Mapbox (orden por tiempo); si no, Haversine (orden por km).
  const sucursalesOrdenadas = useMemo(() => {
    const conDist = sucursales.map((s) => {
      const mb = distanciasMapbox?.[s.id];
      let distanciaKm: number | null = null;
      let duracionSeg: number | null = null;
      if (mb) {
        distanciaKm = mb.distanciaM / 1000;
        duracionSeg = mb.duracionSeg;
      } else if (ubicacionUsuario && s.latitud != null && s.longitud != null) {
        distanciaKm = distanciaHaversineKm(
          ubicacionUsuario.lat, ubicacionUsuario.lng, s.latitud, s.longitud
        );
      }
      return { ...s, distanciaKm, duracionSeg };
    });
    if (distanciasMapbox) {
      conDist.sort((a, b) => (a.duracionSeg ?? Infinity) - (b.duracionSeg ?? Infinity));
    } else if (ubicacionUsuario) {
      conDist.sort((a, b) => (a.distanciaKm ?? Infinity) - (b.distanciaKm ?? Infinity));
    }
    return conDist;
  }, [sucursales, ubicacionUsuario, distanciasMapbox]);

  const sucursalElegida = useMemo(
    () => sucursales.find((s) => String(s.id) === sucursalId) ?? null,
    [sucursales, sucursalId]
  );

  // Selección con advertencia: las 🔴 piden confirmación (modal); el resto, directo.
  const elegirSucursal = useCallback((s: SucursalPublica) => {
    if (s.nivel === "rojo") setConfirmarSaturada(s);
    else setSucursalId(String(s.id));
  }, []);

  // ─── File handlers ─────────────────────────────────────
  const agregarArchivos = useCallback(
    (files: FileList | File[], target: "facturas" | "evidencias") => {
      // Snapshot INMEDIATO y toda la lógica FUERA del updater de React.
      // La FileList de un <input type=file> es "viva": vaciar el input
      // (e.target.value = "") la deja en length 0. Como el updater corre
      // diferido, leerla ahí dentro hacía que los añadidos posteriores al
      // primero llegaran vacíos y fallaran EN SILENCIO (sin alert), hasta
      // recargar la página. Además alert()/createObjectURL() dentro del
      // updater violan la pureza que React exige (doble ejecución).
      const candidatos = Array.from(files);
      if (candidatos.length === 0) return;

      const esFactura = target === "facturas";
      const previos = esFactura ? facturas : evidencias;
      const setter = esFactura ? setFacturas : setEvidencias;
      const maxArchivos = esFactura ? MAX_FACTURAS : MAX_EVIDENCIAS;
      const maxTotalMb = esFactura ? MAX_TOTAL_FACTURAS_MB : MAX_TOTAL_EVIDENCIAS_MB;

      const rechazados: string[] = [];
      const nuevos: ArchivoPreview[] = [];
      let totalActual = previos.reduce((s, a) => s + a.file.size, 0);

      for (const file of candidatos) {
        const tipo = esFactura ? "raw" : getTipoArchivo(file);

        // Validación de tipo
        if (esFactura && !esArchivoPdf(file)) {
          rechazados.push(`"${file.name}": solo se aceptan PDFs en Facturas.`);
          continue;
        }
        if (!esFactura && tipo === "video") {
          // Los videos pesan demasiado para una subida fiable desde el móvil:
          // se redirige al usuario al campo "Link de videos".
          rechazados.push(`"${file.name}": los videos no se adjuntan aquí. Súbelo a Drive/YouTube y pega el enlace en "Link de videos".`);
          continue;
        }
        if (!esFactura && tipo === "raw") {
          rechazados.push(`"${file.name}": solo se aceptan fotos en Evidencias.`);
          continue;
        }

        // Límite de cantidad
        if (previos.length + nuevos.length >= maxArchivos) {
          rechazados.push(`"${file.name}": máximo ${maxArchivos} archivos en ${target}.`);
          continue;
        }

        // Límite de tamaño por foto (mensaje claro con el peso real del archivo)
        if (!esFactura && file.size > MAX_IMAGEN_MB * 1024 * 1024) {
          rechazados.push(`"${file.name}" (${formatBytes(file.size)}): supera el máximo de ${MAX_IMAGEN_MB} MB por foto.`);
          continue;
        }

        // Límite de tamaño acumulado
        if (totalActual + file.size > maxTotalMb * 1024 * 1024) {
          rechazados.push(`"${file.name}": el total superaría ${maxTotalMb} MB. Quite algún archivo.`);
          continue;
        }

        totalActual += file.size;
        nuevos.push({
          file,
          preview: tipo === "image" ? URL.createObjectURL(file) : null,
          tipo,
        });
      }

      if (rechazados.length > 0) {
        // Mostramos los rechazos como alerta. No bloqueamos el flujo completo.
        alert("Archivos no añadidos:\n" + rechazados.join("\n"));
      }
      if (nuevos.length > 0) {
        setter([...previos, ...nuevos]);
      }
    },
    [facturas, evidencias]
  );

  const eliminarArchivo = useCallback(
    (index: number, target: "facturas" | "evidencias") => {
      const setter = target === "facturas" ? setFacturas : setEvidencias;
      setter((prev) => {
        const arr = [...prev];
        if (arr[index].preview) URL.revokeObjectURL(arr[index].preview!);
        arr.splice(index, 1);
        return arr;
      });
    },
    []
  );

  const handleDrop = useCallback(
    (e: React.DragEvent, target: "facturas" | "evidencias") => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer.files.length > 0) {
        // Snapshot: la FileList del dataTransfer puede neutralizarse al
        // terminar el evento; copiarla garantiza que llegue completa.
        agregarArchivos(Array.from(e.dataTransfer.files), target);
      }
    },
    [agregarArchivos]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // ─── Handle new client creation ────────────────────────
  const handleNuevoCliente = useCallback(
    async (data: Omit<ClienteDB, "id">): Promise<ClienteDB | null> => {
      // Retornamos un cliente con ID negativo temporal para uso local.
      // Se guardará realmente en la DB al enviar el formulario completo.
      return { id: -(Date.now()), ...data };
    },
    []
  );

  // ─── Upload directo a Cloudinary desde el navegador ─────
  // Los archivos se suben directamente a Cloudinary (sin pasar por
  // el servidor de Vercel) para evitar el límite de 4.5 MB del body.
  // Se usa /api/cuestionario/sign-upload para firmar sin exponer el secret.
  //  · firmaCache: reutiliza una firma por "carpeta|tipo" para no pedir una
  //    firma por archivo (reduce la presión sobre el rate-limit de firmas).
  //  · subidos: acumula los public_id ya subidos para poder limpiarlos si el
  //    envío falla más adelante (evita dejar archivos huérfanos en Cloudinary).
  //  · La transformación (incl. compresión de video) la decide y firma el
  //    servidor; aquí solo se reenvía tal cual para que coincida con la firma.
  async function subirArchivosDirecto(
    archivos: ArchivoPreview[],
    folder: string,
    subidos: ArchivoSubido[],
    firmaCache: Map<string, FirmaUpload>
  ): Promise<ArchivoCloudinario[]> {
    const resultados: ArchivoCloudinario[] = [];
    for (const a of archivos) {
      const resourceType = a.tipo === "image" ? "image" : a.tipo === "video" ? "video" : "raw";

      // 1. Obtener firma (cacheada por carpeta + tipo)
      const cacheKey = `${folder}|${resourceType}`;
      let firma = firmaCache.get(cacheKey);
      if (!firma) {
        const signRes = await fetch("/api/cuestionario/sign-upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folder, resourceType }),
        });
        if (!signRes.ok) {
          const err = await signRes.json().catch(() => ({ error: "Error obteniendo firma." }));
          throw new Error(err.error || "Error obteniendo firma de upload.");
        }
        firma = (await signRes.json()) as FirmaUpload;
        firmaCache.set(cacheKey, firma);
      }

      // 2. Subir directamente a Cloudinary
      const uploadData = new FormData();
      uploadData.append("file", a.file);
      uploadData.append("api_key", firma.apiKey);
      uploadData.append("timestamp", firma.timestamp.toString());
      uploadData.append("signature", firma.signature);
      uploadData.append("folder", firma.folder);
      // OJO: enviar SOLO parámetros que Cloudinary incluye en su string-to-sign
      // (folder, timestamp, transformation). Un parámetro extra no reconocido
      // (p.ej. max_file_size) hace que la firma nunca coincida → 401.
      // Transformación firmada por el servidor (imágenes y videos).
      if (firma.transformation) uploadData.append("transformation", firma.transformation);

      const uploadUrl = `https://api.cloudinary.com/v1_1/${firma.cloudName}/${resourceType}/upload`;

      // Redes móviles: el POST directo a Cloudinary puede morir a nivel de
      // red ("Failed to fetch") por cortes de señal, VPN o DNS que bloquean
      // el dominio. Se reintenta con espera creciente y, si aun así no
      // conecta, se diagnostica si hay internet (ping al propio backend)
      // para dar un mensaje accionable en lugar del críptico genérico.
      let uploadRes: Response | null = null;
      for (let intento = 1; intento <= 3; intento++) {
        try {
          uploadRes = await fetch(uploadUrl, { method: "POST", body: uploadData });
          break;
        } catch (err) {
          console.error(`Red caída subiendo a Cloudinary (intento ${intento}/3):`, err);
          if (intento < 3) await new Promise((r) => setTimeout(r, intento * 1500));
        }
      }
      if (!uploadRes) {
        let backendOk = false;
        try {
          const ping = await fetch("/api/cuestionario/buscar-cliente", { method: "HEAD", cache: "no-store" });
          backendOk = ping.status < 500;
        } catch {
          /* sin red */
        }
        throw new Error(
          backendOk
            ? `No se pudo conectar con el servidor de archivos al subir "${a.file.name}". Tu red o dispositivo podría estar bloqueando api.cloudinary.com: prueba con otra red (WiFi/datos), desactiva VPN o DNS privado, o envía sin adjuntos y comparte los archivos por otro medio.`
            : `Se perdió la conexión a internet al subir "${a.file.name}". Verifica tu señal e intenta de nuevo.`
        );
      }

      if (!uploadRes.ok) {
        const errText = await uploadRes.text();
        console.error("Error Cloudinary:", errText);
        throw new Error(`Error al subir "${a.file.name}" (HTTP ${uploadRes.status}). Intente de nuevo.`);
      }

      const result = await uploadRes.json();
      // Registrar de inmediato: si un archivo posterior falla, este ya
      // está en Cloudinary y debe entrar en la limpieza de huérfanos.
      if (result.public_id) subidos.push({ public_id: result.public_id, tipo: resourceType });
      resultados.push({
        url: result.secure_url,
        public_id: result.public_id,
        tipo: resourceType,
        nombre_original: a.file.name,
        tamaño_bytes: result.bytes,
        formato: result.format,
      });
    }
    return resultados;
  }

  // ─── Limpieza de huérfanos ──────────────────────────────
  // Si el envío falla tras subir archivos, los borra de Cloudinary para no
  // dejar media sin registro. Best-effort: nunca lanza ni bloquea el flujo.
  async function limpiarHuerfanos(subidos: ArchivoSubido[]): Promise<void> {
    if (subidos.length === 0) return;
    try {
      await fetch("/api/cuestionario/cleanup-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archivos: subidos }),
        keepalive: true,
      });
    } catch (e) {
      console.error("No se pudieron limpiar archivos huérfanos:", e);
    }
  }

  // ─── Submit ────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sucursalId || !fechaEvento || !descripcion.trim()) {
      setErrorMsg("Complete todos los campos obligatorios.");
      setStatus("error");
      return;
    }
    // Cliente y equipo ahora son obligatorios
    if (!clienteSeleccionado) {
      setErrorMsg("El cliente es obligatorio.");
      setStatus("error");
      return;
    }
    const equipoOk = (equipoSeleccionado && equipoSeleccionado.id > 0) || equipoManual.serie.trim();
    if (!equipoOk) {
      setErrorMsg("El equipo es obligatorio (selecciónelo o ingrese al menos la serie).");
      setStatus("error");
      return;
    }

    // Los archivos son OPCIONALES, pero si faltan facturas o evidencias se
    // advierte al cliente (la garantía podría rechazarse) antes de enviar.
    if (facturas.length === 0 || evidencias.length === 0) {
      setErrorMsg("");
      setMostrarAdvertenciaArchivos(true);
      return;
    }

    await enviarFormulario();
  };

  // Envío real: directo si hay facturas y evidencias, o desde el modal de
  // advertencia si el cliente decide proceder sin adjuntarlas.
  const enviarFormulario = async () => {
    setMostrarAdvertenciaArchivos(false);
    setStatus("submitting");
    setErrorMsg("");

    // Acumula los archivos subidos en este envío para poder limpiarlos si
    // algo falla después (subida parcial o error al guardar en el backend).
    const subidos: ArchivoSubido[] = [];
    const firmaCache = new Map<string, FirmaUpload>();

    try {
      // 1. Subir archivos directamente a Cloudinary desde el navegador
      const [facturasUploaded, evidenciasUploaded] = await Promise.all([
        subirArchivosDirecto(facturas, "cuestionario/facturas", subidos, firmaCache),
        subirArchivosDirecto(evidencias, "cuestionario/evidencias", subidos, firmaCache),
      ]);

      // 2. Preparar datos del formulario (solo JSON, sin archivos binarios)
      const payload: Record<string, unknown> = {
        sucursal_id: sucursalId,
        fecha_evento: fechaEvento,
        descripcion,
        adicionales: adicionales || null,
        link_videos: linkVideos.trim() || null,
        facturas: facturasUploaded,
        evidencias: evidenciasUploaded,
        website: honeypot, // Honeypot
      };

      // Cliente
      if (clienteSeleccionado) {
        if (clienteSeleccionado.id > 0) {
          payload.cliente_id = clienteSeleccionado.id.toString();
        } else {
          payload.nuevo_cliente = {
            nombre: clienteSeleccionado.nombre,
            documento: clienteSeleccionado.documento,
            telefono: clienteSeleccionado.telefono,
            email: clienteSeleccionado.email,
          };
        }
      }

      // Equipo
      if (equipoSeleccionado && equipoSeleccionado.id > 0) {
        payload.equipo_id = equipoSeleccionado.id.toString();
      } else if (equipoManual.serie.trim()) {
        payload.nuevo_equipo = {
          serie: equipoManual.serie.trim(),
          modelo: equipoManual.modelo.trim() || null,
          tipo: equipoManual.tipo.trim() || null,
        };
      }

      // 3. Enviar solo JSON al backend (payload liviano, sin binarios)
      const res = await fetch("/api/cuestionario", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) {
        const baseMsg = (json.error as string) || "Error al enviar el formulario.";
        const detalle = json.detalle as string | undefined;
        throw new Error(detalle ? `${baseMsg} (${detalle})` : baseMsg);
      }

      // Código de seguimiento (si el backend lo devolvió). Se muestra solo si
      // la feature de rastreo está activa.
      if (typeof json.codigo_seguimiento === "string") setCodigoSeguimiento(json.codigo_seguimiento);
      setStatus("success");
    } catch (err) {
      // El envío falló: borra los archivos que ya se hayan subido a Cloudinary
      // para no dejar huérfanos sin registro en la base de datos.
      await limpiarHuerfanos(subidos);
      let msg = err instanceof Error ? err.message : "Error desconocido.";
      // Errores de red crudos del navegador ("Failed to fetch" en Chrome,
      // "Load failed" en Safari): traducirlos a algo accionable.
      if (/failed to fetch|load failed|networkerror/i.test(msg)) {
        msg = "Fallo de conexión durante el envío. Verifica tu internet (o cambia entre WiFi y datos) e intenta nuevamente.";
      }
      setErrorMsg(msg);
      setStatus("error");
    }
  };


  // ─── Success screen ────────────────────────────────────
  if (status === "success") {
    return (
      <div className="w-full max-w-2xl mx-auto">
        <div className="bg-slate-800/60 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-8 sm:p-12 text-center shadow-2xl">
          <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-emerald-500/20 flex items-center justify-center animate-[scale-in_0.4s_ease-out]">
            <CheckCircle2 className="w-10 h-10 text-emerald-400" />
          </div>
          <h2 className="text-2xl font-bold text-white mb-3">
            ¡Respuesta enviada exitosamente!
          </h2>
          <p className="text-slate-400 mb-8 max-w-md mx-auto">
            Su solicitud ha sido registrada. Nos pondremos en contacto con usted
            a la brevedad posible.
          </p>

          {/* Código de seguimiento — visible si el rastreo está activo (o si es admin). */}
          {mostrarRastreo && codigoSeguimiento && (
            <div className="mb-8">
              <p className="text-sm text-slate-400 mb-2">Tu código de seguimiento:</p>
              <div className="inline-flex flex-wrap items-center justify-center gap-3 bg-slate-900/80 border border-emerald-500/30 rounded-xl px-4 sm:px-6 py-3">
                <span className="text-xl sm:text-2xl font-bold tracking-[0.2em] sm:tracking-[0.3em] text-emerald-400 tabular-nums">{codigoSeguimiento}</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(codigoSeguimiento).catch(() => {})}
                  className="p-2 -m-1 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-emerald-400 transition-colors"
                  title="Copiar código"
                >
                  <Copy className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500">Guárdalo para rastrear el estado de tu caso.</p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-medium transition-colors"
            >
              Enviar otra respuesta
            </button>
            {mostrarRastreo && (
              <a
                href="/cuestionario/rastreo"
                className="px-6 py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-medium transition-colors inline-flex items-center justify-center gap-2"
              >
                <Search className="w-4 h-4" /> Rastrear mi caso
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ─── Render ────────────────────────────────────────────
  return (
    <form
      onSubmit={handleSubmit}
      className="w-full max-w-3xl mx-auto space-y-8"
    >
      {/* Honeypot anti-bot: invisible, fuera del flujo de tab */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: "-9999px",
          width: "1px",
          height: "1px",
          overflow: "hidden",
        }}
      >
        <label htmlFor="website">No completar este campo</label>
        <input
          type="text"
          id="website"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
      </div>

      {/* ── Sección: Datos de Referencia ─────────────── */}
      <div className="relative z-20 bg-slate-800/60 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5 pb-10">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-emerald-500/20 flex items-center justify-center text-emerald-400 text-sm font-bold">1</span>
          Datos de Referencia
        </h2>

        {/* Sucursal — selector con semáforo de disponibilidad y cercanía */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-y-1 mb-1.5">
            <label className="block text-sm font-medium text-slate-300">
              Sucursal <span className="text-red-400">*</span>
            </label>
            <button
              type="button"
              onClick={usarMiUbicacion}
              className="inline-flex items-center gap-1.5 py-1.5 px-2 -mr-2 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              <Navigation className={`w-3.5 h-3.5 ${gpsStatus === "cargando" ? "animate-pulse" : ""}`} />
              {gpsStatus === "cargando" ? "Ubicando…" : "Usar mi ubicación"}
            </button>
          </div>

          <p className="text-xs text-slate-500 mb-3">
            {ubicacionUsuario
              ? "Ordenadas por cercanía aproximada. El color indica la disponibilidad de cada sede."
              : "El color indica la disponibilidad de cada sede. Toca «Usar mi ubicación» para ordenarlas por cercanía."}
          </p>
          {gpsStatus === "error" && (
            <p className="text-xs text-amber-400/80 mb-3">
              No pudimos obtener tu ubicación. Puedes elegir la sede manualmente.
            </p>
          )}

          {/* Lista de sedes (radio cards) */}
          <div className="space-y-2" role="radiogroup" aria-label="Sucursal">
            {sucursalesOrdenadas.map((s) => {
              const info = NIVEL_INFO[s.nivel];
              const seleccionada = String(s.id) === sucursalId;
              return (
                <button
                  type="button"
                  key={s.id}
                  role="radio"
                  aria-checked={seleccionada}
                  onClick={() => elegirSucursal(s)}
                  className={`w-full flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-all ${
                    seleccionada
                      ? "border-emerald-500 bg-emerald-500/10 ring-2 ring-emerald-500/40"
                      : "border-slate-700 bg-slate-900/60 hover:border-slate-600 hover:bg-slate-800/50"
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: info.color }}
                    aria-hidden="true"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-white truncate">{s.nombre_ciudad}</span>
                    <span className="block text-xs text-slate-400">
                      {info.etiqueta}
                      {s.duracionSeg != null ? (
                        <> · {formatDuracion(s.duracionSeg)} en auto{s.distanciaKm != null && ` · ${formatDistanciaKm(s.distanciaKm)}`}</>
                      ) : (
                        s.distanciaKm != null && <> · {formatDistanciaKm(s.distanciaKm)}</>
                      )}
                    </span>
                  </span>
                  {seleccionada && <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Advertencia por disponibilidad de la sede elegida */}
          {sucursalElegida?.nivel === "amarillo" && (
            <div className="mt-3 flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2.5 text-amber-300 text-xs">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>Esta sede tiene demora moderada; tu caso podría tardar <strong>~1 semana más</strong>. Puedes continuar o elegir otra.</span>
            </div>
          )}
          {sucursalElegida?.nivel === "rojo" && (
            <div className="mt-3 flex items-start gap-2 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2.5 text-red-300 text-xs">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>Esta sede está saturada; tu caso podría tardar <strong>~2 semanas más</strong>. Considera elegir otra sede.</span>
            </div>
          )}

          {/* Tarjeta de info de la sede elegida */}
          {sucursalElegida && (sucursalElegida.direccion || sucursalElegida.telefono) && (
            <div className="mt-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-4 py-3 space-y-1.5">
              {sucursalElegida.direccion && (
                <p className="flex items-start gap-2 text-sm text-slate-200">
                  <MapPin className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                  <span>{sucursalElegida.direccion}</span>
                </p>
              )}
              {sucursalElegida.referencia && (
                <p className="text-xs text-slate-400 pl-6">{sucursalElegida.referencia}</p>
              )}
              {sucursalElegida.telefono && (
                <p className="flex items-center gap-2 text-xs text-slate-400">
                  <Phone className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <span>{sucursalElegida.telefono}</span>
                </p>
              )}
              {sucursalElegida.url_maps && (
                <a
                  href={sucursalElegida.url_maps}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Ver en Google Maps
                </a>
              )}
            </div>
          )}
        </div>

        {/* Cliente — búsqueda remota por documento exacto (no se descarga la base) */}
        <BuscadorClientes
          buscarRemoto={buscarClientePorDocumento}
          value={clienteSeleccionado}
          onSelect={setClienteSeleccionado}
          onChange={setClienteSeleccionado}
          onClear={() => { setClienteSeleccionado(null); setEquiposCliente([]); }}
          onNuevoCliente={handleNuevoCliente}
          variant="public"
          label="Cliente *"
        />

        {/* Equipo — solo los equipos del cliente encontrado + alta manual */}
        <BuscadorEquipos
          equipos={equiposCliente}
          equiposClienteIds={equiposClienteIds}
          value={equipoSeleccionado}
          onSelect={setEquipoSeleccionado}
          onClear={() => { setEquipoSeleccionado(null); setEquipoManual({ tipo: "", modelo: "", serie: "" }); }}
          manualData={equipoManual}
          onManualChange={setEquipoManual}
          variant="public"
          label="Equipo *"
        />
      </div>

      {/* ── Sección: Detalles del Evento ─────────────── */}
      <div className="relative z-10 bg-slate-800/60 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-emerald-500/20 flex items-center justify-center text-emerald-400 text-sm font-bold">2</span>
          Detalles del Evento
        </h2>

        <div>
          <label className="block text-sm font-medium text-slate-300 mb-1.5">
            Fecha de colisión o falla <span className="text-red-400">*</span>
          </label>
          <input
            type="date"
            id="fecha-evento"
            value={fechaEvento}
            onChange={(e) => setFechaEvento(e.target.value)}
            required
            className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all [color-scheme:dark]"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-300 mb-1.5">
            Descripción <span className="text-red-400">*</span>
          </label>
          <textarea
            id="descripcion"
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            required
            rows={4}
            placeholder="Describa detalladamente la falla, colisión o problema..."
            className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all resize-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-300 mb-1.5">
            Información adicional
          </label>
          <input
            type="text"
            id="adicionales"
            value={adicionales}
            onChange={(e) => setAdicionales(e.target.value)}
            placeholder="Información complementaria (opcional)"
            className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all"
          />
        </div>
      </div>

      {/* ── Sección: Archivos ────────────────────────── */}
      <div className="bg-slate-800/60 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-emerald-500/20 flex items-center justify-center text-emerald-400 text-sm font-bold">3</span>
          Documentos y Evidencias
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Facturas */}
          <FileUploadZone
            label="Facturas"
            sublabel={`Solo PDF — máx. ${MAX_FACTURAS} archivos / ${MAX_TOTAL_FACTURAS_MB} MB total`}
            archivos={facturas}
            inputRef={facturasRef}
            accept={ACCEPTED_FACTURAS}
            maxArchivos={MAX_FACTURAS}
            onAdd={(files) => agregarArchivos(files, "facturas")}
            onRemove={(i) => eliminarArchivo(i, "facturas")}
            onDrop={(e) => handleDrop(e, "facturas")}
            onDragOver={handleDragOver}
          />
          {/* Evidencias */}
          <FileUploadZone
            label="Evidencias"
            sublabel={`Solo fotos — máx. ${MAX_EVIDENCIAS} / ${MAX_IMAGEN_MB} MB c/u · los videos van por enlace ↓`}
            archivos={evidencias}
            inputRef={evidenciasRef}
            accept={ACCEPTED_EVIDENCIAS}
            maxArchivos={MAX_EVIDENCIAS}
            onAdd={(files) => agregarArchivos(files, "evidencias")}
            onRemove={(i) => eliminarArchivo(i, "evidencias")}
            onDrop={(e) => handleDrop(e, "evidencias")}
            onDragOver={handleDragOver}
          />
        </div>

        {/* Link de videos opcional */}
        <div>
          <label htmlFor="link-videos" className="block text-sm font-medium text-slate-300 mb-1.5">
            Link de videos opcional
          </label>
          <input
            type="text"
            id="link-videos"
            value={linkVideos}
            onChange={(e) => setLinkVideos(e.target.value)}
            placeholder="https://drive.google.com/... o https://youtu.be/..."
            className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all"
          />
          <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
            En caso de que necesite colocar videos más pesados o en alta definición, colocarlos aquí como links de Google Drive o YouTube, etcétera.
          </p>
        </div>
      </div>

      {/* ── Error message ────────────────────────────── */}
      {status === "error" && errorMsg && (
        <div className="flex items-center gap-3 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-red-300 text-sm">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* ── Submit ───────────────────────────────────── */}
      <button
        type="submit"
        disabled={status === "submitting"}
        className="w-full py-4 rounded-xl font-semibold text-white text-base
          bg-gradient-to-r from-emerald-600 to-emerald-500
          hover:from-emerald-500 hover:to-emerald-400
          disabled:opacity-50 disabled:cursor-not-allowed
          shadow-lg shadow-emerald-500/20 hover:shadow-emerald-500/30
          transition-all duration-200 flex items-center justify-center gap-2"
      >
        {status === "submitting" ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            Enviando...
          </>
        ) : (
          <>
            <Upload className="w-5 h-5" />
            Enviar Formulario
          </>
        )}
      </button>

      {/* Disclaimer: políticas de postventa de DJI */}
      <p className="text-center text-xs text-slate-500 leading-relaxed">
        Si desea conocer las políticas de servicio postventa de DJI, visite el{" "}
        <a
          href="https://agriculture.qtc.pe/politicas-de-servicio-postventa-de-dji-agriculture/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-emerald-400 hover:text-emerald-300 underline underline-offset-2 transition-colors"
        >
          siguiente enlace
        </a>
        .
      </p>

      {/* Modal de confirmación para sedes saturadas (🔴) */}
      {confirmarSaturada && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-red-500/40 rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center flex-shrink-0">
                <AlertCircle className="w-6 h-6 text-red-400" />
              </div>
              <h3 className="text-lg font-bold text-white">Sede saturada</h3>
            </div>
            <p className="text-sm text-slate-300 mb-6">
              <strong>{confirmarSaturada.nombre_ciudad}</strong> está saturada en este momento; tu caso
              podría tardar <strong>~2 semanas más</strong>. ¿Deseas continuar con esta sede o elegir otra?
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setConfirmarSaturada(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-600 text-slate-200 hover:bg-slate-700/50 transition-colors text-sm font-medium"
              >
                Elegir otra
              </button>
              <button
                type="button"
                onClick={() => { setSucursalId(String(confirmarSaturada.id)); setConfirmarSaturada(null); }}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white transition-colors text-sm font-medium"
              >
                Continuar igualmente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de advertencia: faltan facturas/evidencias (ahora opcionales) */}
      {mostrarAdvertenciaArchivos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-amber-500/40 rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center flex-shrink-0">
                <AlertCircle className="w-6 h-6 text-amber-400" />
              </div>
              <h3 className="text-lg font-bold text-white">Faltan documentos</h3>
            </div>
            <p className="text-sm text-slate-300 mb-6">
              No adjuntaste{" "}
              <strong>
                {facturas.length === 0 && evidencias.length === 0
                  ? "facturas ni evidencias"
                  : facturas.length === 0
                    ? "facturas"
                    : "evidencias"}
              </strong>. Sin facturas o pruebas, <strong>la garantía puede ser rechazada</strong>.
              ¿Deseas enviar el formulario de todos modos, bajo tu responsabilidad?
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setMostrarAdvertenciaArchivos(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-600 text-slate-200 hover:bg-slate-700/50 transition-colors text-sm font-medium"
              >
                Volver y adjuntar
              </button>
              <button
                type="button"
                onClick={() => { void enviarFormulario(); }}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white transition-colors text-sm font-medium"
              >
                Enviar de todos modos
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}

// ─── FileUploadZone sub-component ──────────────────────────
function FileUploadZone({
  label, sublabel, archivos, inputRef, accept, maxArchivos, onAdd, onRemove, onDrop, onDragOver,
}: {
  label: string;
  sublabel: string;
  archivos: ArchivoPreview[];
  inputRef: React.RefObject<HTMLInputElement | null>;
  accept: string;
  maxArchivos: number;
  onAdd: (files: File[]) => void;
  onRemove: (index: number) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const lleno = archivos.length >= maxArchivos;

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="block text-sm font-medium text-slate-300">{label}</label>
        <span className={`text-xs font-medium tabular-nums ${lleno ? "text-amber-400" : "text-slate-500"}`}>
          {archivos.length}/{maxArchivos}
        </span>
      </div>
      <p className="text-xs text-slate-500 mb-2">{sublabel}</p>

      {/* Drop zone */}
      <div
        onDrop={(e) => { setDragging(false); onDrop(e); }}
        onDragOver={onDragOver}
        onDragEnter={() => setDragging(true)}
        onDragLeave={() => setDragging(false)}
        onClick={() => { if (!lleno) inputRef.current?.click(); }}
        className={`
          border-2 border-dashed rounded-xl p-6 text-center transition-all duration-200
          ${lleno
            ? "border-slate-700/50 opacity-50 cursor-not-allowed"
            : dragging
              ? "border-emerald-500 bg-emerald-500/10 cursor-pointer"
              : "border-slate-700 hover:border-slate-600 hover:bg-slate-800/30 cursor-pointer"
          }
        `}
      >
        <Upload className={`w-8 h-8 mx-auto mb-2 ${dragging && !lleno ? "text-emerald-400" : "text-slate-500"}`} />
        {lleno ? (
          <p className="text-sm text-amber-400/80">Límite alcanzado</p>
        ) : (
          <p className="text-sm text-slate-400">
            Toca para <span className="text-emerald-400 font-medium">subir archivos</span>
          </p>
        )}
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          disabled={lleno}
          onChange={(e) => {
            // Copiar ANTES de limpiar: la FileList es viva y value="" la vacía.
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length > 0) onAdd(files);
          }}
          className="hidden"
        />
      </div>

      {/* Previews */}
      {archivos.length > 0 && (
        <div className="mt-3 space-y-2">
          {archivos.map((a, i) => (
            <div key={i} className="flex items-center gap-3 bg-slate-900/60 rounded-lg px-3 py-2 group">
              {a.tipo === "image" && a.preview ? (
                <img
                  src={a.preview}
                  alt=""
                  className="w-10 h-10 rounded object-cover flex-shrink-0 bg-slate-800"
                  // HEIC/HEIF no se decodifica en algunos navegadores de escritorio:
                  // si la miniatura no carga, se oculta y queda el fondo neutro.
                  onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
                />
              ) : a.tipo === "video" ? (
                <Film className="w-10 h-10 p-2 text-blue-400 bg-blue-500/10 rounded flex-shrink-0" />
              ) : (
                <FileText className="w-10 h-10 p-2 text-amber-400 bg-amber-500/10 rounded flex-shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white truncate">{a.file.name}</p>
                <p className="text-xs text-slate-500">{formatBytes(a.file.size)}</p>
              </div>
              <button type="button" onClick={(e) => { e.stopPropagation(); onRemove(i); }}
                aria-label="Quitar archivo"
                className="flex-shrink-0 p-2 -m-1 text-slate-400 hover:text-red-400 active:text-red-400 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
