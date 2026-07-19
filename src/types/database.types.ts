// ============================================================
// src/types/database.types.ts
// Tipos TypeScript que reflejan el esquema de Supabase v2.0
// Tablas: repuestos, sucursales, inventario, historial_pedidos
// ============================================================

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

// ─── Enums de Negocio ────────────────────────────────────────
export type EstadoPedido =
  | "Pendiente"
  | "Aprobado"
  | "Enviado"
  | "Recibido"
  | "Rechazado"
  | "Finalizado"
  | "Devuelto";


export type TipoSolicitud = "Consumo normal" | "Solicitud/Reserva sin stock";

export type TipoReporte = "Abastecimiento" | "Reposición" | "Envío Interno";

// ─── Tabla: repuestos ────────────────────────────────────────
export interface Repuesto {
  id: number;
  codigo: string;
  nombre: string;
  nombre_traducido: string | null;
  codigo_sap: string | null;
  precio_venta: number | null;
  modelos_compatibles: string | null;
  imagenes?: string[];        // nombres-base de imágenes en R2 (web/<base>.webp · thumb/<base>.webp)
  created_at?: string;
}

// ─── Tabla: sucursales ───────────────────────────────────────
export interface Sucursal {
  id: number;
  nombre_ciudad: string;
  // Datos de la sede (Fase A — cargados desde docs/Sucursales.xlsx)
  direccion?: string | null;
  referencia?: string | null;
  telefono?: string | null;       // teléfono de la SEDE (no del técnico)
  url_maps?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  // Estados operativos (gestionados desde el maestro de sucursales)
  saturada?: boolean;             // fuerza 🔴 pero la sede sigue recibiendo casos
  activa?: boolean;               // false = no aparece en el formulario público
}

// ─── Tabla: sucursal_tecnicos (N:M técnico ↔ sucursal) ───────
export interface SucursalTecnico {
  sucursal_id: number;            // FK → sucursales(id)
  usuario: string;                // FK → usuarios(usuario) — slug del técnico
  principal: boolean;             // sede base del técnico (inventario/identidad)
  asignado_en?: string;
}

// ─── Tabla: inventario ───────────────────────────────────────
export interface InventarioRow {
  id: number;
  repuesto_id: number;
  sucursal_id: number;
  cantidad: number;
  // Join fields (cuando se usa foreign key expand)
  sucursales?: { nombre_ciudad: string };
  repuestos?: Repuesto;
}

// Vista pivotada del inventario por sucursal (para la UI)
export interface InventarioPivot extends Repuesto {
  stock_por_sucursal: Record<string, number>;
  stock_total: number;
}

// ─── Tabla: transferencias ───────────────────────────────────
export interface Transferencia {
  id: number;
  estado: "Pendiente" | "Enviado";
  sucursal_destino: string | null;
  codigo_transferencia: string | null;
  orden_venta: string | null;
  factura: string | null;
  fecha_hora: string;
  ultimo_message_id?: string | null;
}

// ─── Tabla: historial_pedidos ────────────────────────────────
export interface HistorialPedido {
  id: number;
  tecnico_destino: string;
  sucursal_origen: string;
  repuesto_id: number | null;         // FK → repuestos(id)
  numero_caso: string;
  caso_reposicion_id?: number | null;
  cantidad: number;
  tipo_reporte: string;
  estado: EstadoPedido;
  fecha_pedido: string;
  // Fechas de trazabilidad (se rellenan automáticamente al cambiar estado)
  fecha_aprobacion?: string | null;
  fecha_envio?: string | null;
  fecha_recepcion?: string | null;
  transferencia_id?: number | null; // FK -> transferencias
  is_test?: boolean; // Bandera virtual para UI
  // Join expandido desde Supabase (disponible cuando se hace select con FK join)
  transferencias?: Transferencia | null;
  repuestos?: {
    id: number;
    codigo: string;
    nombre: string;
    nombre_traducido: string | null;
    codigo_sap: string | null;
    precio_venta: number | null;
  } | null;
}


// ─── Tabla: casos_reposicion ─────────────────────────────────
export interface CasoReposicion {
  id: number;
  fecha: string;
  codigo_caso: string;
  serie_equipo: string;
  ubicacion: string;
  /**
   * En BD se llama `tipo_equipo` pero la UI lo expone como "Modelo del equipo"
   * (ej. "DJI T40"). Temporalmente opcional — la tabla muestra "-" si es null.
   */
  tipo_equipo?: string | null;
}

// ─── Tabla: configuracion_sistema ────────────────────────────
export interface ConfiguracionSistema {
  id: number;
  clave: string;
  valor: string;
  updated_at: string;
}

/** Estado de habilitación de cada tipo de pedido */
export interface ConfigPedidos {
  abastecimiento: boolean; // pedidos_abastecimiento → destino Lima
  internos: boolean;       // pedidos_internos → Envío Interno
  reposicion: boolean;     // pedidos_reposicion → Sin Stock
  modo_prueba: boolean;    // modo_prueba → Guardo en tabla prueba
}

// ─── Tipos UI ─────────────────────────────────────────────────

/** Ítem dentro del carrito de pedidos (estado en memoria) */
export interface ItemCarrito {
  id: string; // UUID temporal para key de React
  repuesto_id: number;
  codigo: string;
  nombre: string;
  nombre_traducido: string;
  cantidad: number;
  numero_caso: string;
  sucursal_destino: string;
  es_venta: boolean;
  stock_disponible: number; // stock de la sede seleccionada
  inv_ids: Record<string, number>;
}

/** Resultado del motor de búsqueda por score (_score: menor = mayor prioridad) */
export interface RepuestoConScore extends RepuestoConStock {
  _score: number;
}

/** Repuesto con stock de todas las sucursales */
export interface RepuestoConStock extends Repuesto {
  stock_por_sucursal: Record<string, number>;
  inv_ids: Record<string, number>; // map sucursal → inventario.id
}

// ─── Cloudinary: Evidencia multimedia ────────────────────────
export interface EvidenciaCloudinary {
  url: string;
  public_id: string;
  tipo: "image" | "video" | "raw";
  nombre_original: string;
  tamaño_bytes: number;
  formato: string;
}

// ─── Tabla: respuestas_cuestionario ─────────────────────────
export interface RespuestaCuestionario {
  id: number;
  sucursal_id: number | null;
  cliente_id: number | null;
  equipo_id: number | null;
  fecha_evento: string;
  descripcion: string;
  adicionales: string | null;
  link_videos: string | null;
  facturas: EvidenciaCloudinary[];
  evidencias: EvidenciaCloudinary[];
  created_at: string;
  metadata: Record<string, any>;
  // Join expandido
  sucursales?: { nombre_ciudad: string } | null;
  clientes?: { nombre: string; documento: string } | null;
  equipos?: { serie: string; modelo?: string } | null;
}

// ─── Tabla: casos ────────────────────────────────────────────
export interface Caso {
  id: number; // bigint
  numeracion_caso: string;
  estado_general?: string | null;
  descripcion?: string | null;
  sucursal_id?: number | null;
  cliente?: string | null;
  garantia?: string | null;
  estado_caso?: string | null;
  tipo_trabajo?: string | null;
  fecha_ingreso?: string | null;
  fecha_salida?: string | null;
  created_at?: string;
  modelo?: string | null;
  estado_sistema?: string | null;
  descripcion_tecnica?: string | null;
}

// ─── Tabla: clientes_equipos (N:M junction) ──────────────────
export interface ClienteEquipo {
  id: number;
  cliente_id: number;
  equipo_id: number;
  created_at: string;
  // Joins expandidos
  clientes?: { id: number; nombre: string; documento: string; telefono?: string | null; correo?: string | null } | null;
  equipos?: { id: number; serie: string; modelo?: string } | null;
}

// ─── Tabla: usuarios ─────────────────────────────────────────
export interface Usuario {
  usuario: string;          // PK (slug de login)
  email: string;            // correo de login (único)
  password_hash: string;    // scrypt "salt:hash"
  updated_at: string;
  responsable: string | null;
  telefono: string | null;
  ciudad: string | null;
  role: string;             // admin | tecnico | subdealer | almacenero | comercial
  maneja_stock: boolean;
  id_db: number | null;
  es_tecnico_adicional: boolean;
  activo: boolean;
}

// ─── Database Schema (para tipado de Supabase Client) ────────
export interface Database {
  public: {
    Tables: {
      repuestos: {
        Row: Repuesto;
        Insert: Omit<Repuesto, "id" | "created_at">;
        Update: Partial<Omit<Repuesto, "id">>;
      };
      sucursales: {
        Row: Sucursal;
        Insert: Omit<Sucursal, "id">;
        Update: Partial<Omit<Sucursal, "id">>;
      };
      sucursal_tecnicos: {
        Row: SucursalTecnico;
        Insert: Omit<SucursalTecnico, "asignado_en">;
        Update: Partial<SucursalTecnico>;
      };
      usuarios: {
        Row: Usuario;
        Insert: Omit<Usuario, "updated_at">;
        Update: Partial<Usuario>;
      };
      inventario: {
        Row: InventarioRow;
        Insert: Omit<InventarioRow, "id">;
        Update: Partial<Omit<InventarioRow, "id">>;
      };
      historial_pedidos: {
        Row: HistorialPedido;
        Insert: Omit<HistorialPedido, "id" | "fecha_pedido" | "repuestos">;
        Update: Partial<Omit<HistorialPedido, "id" | "repuestos">>;
      };
      historial_pedidos_prueba: {
        Row: HistorialPedido;
        Insert: Omit<HistorialPedido, "id" | "fecha_pedido" | "repuestos">;
        Update: Partial<Omit<HistorialPedido, "id" | "repuestos">>;
      };
      casos_reposicion: {
        Row: CasoReposicion;
        Insert: Omit<CasoReposicion, "id" | "fecha">;
        Update: Partial<Omit<CasoReposicion, "id">>;
      };
      transferencias: {
        Row: Transferencia;
        Insert: Omit<Transferencia, "id" | "fecha_hora">;
        Update: Partial<Omit<Transferencia, "id" | "fecha_hora">>;
      };
      casos: {
        Row: Caso;
        Insert: Omit<Caso, "id" | "created_at">;
        Update: Partial<Omit<Caso, "id">>;
      };
      respuestas_cuestionario: {
        Row: RespuestaCuestionario;
        Insert: Omit<RespuestaCuestionario, "id" | "created_at" | "sucursales" | "clientes" | "equipos">;
        Update: Partial<Omit<RespuestaCuestionario, "id" | "sucursales" | "clientes" | "equipos">>;
      };
      clientes_equipos: {
        Row: ClienteEquipo;
        Insert: Omit<ClienteEquipo, "id" | "created_at" | "clientes" | "equipos">;
        Update: Partial<Omit<ClienteEquipo, "id" | "clientes" | "equipos">>;
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
  };
}

