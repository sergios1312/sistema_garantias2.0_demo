# 📦 Sistema de Garantías y Repuestos 2.0 — Enterprise Management Platform

Este proyecto es una plataforma web corporativa migrada de un MVP en Python (Streamlit) a una robusta arquitectura **Next.js** y **Supabase (PostgreSQL)**. Su propósito es digitalizar el control, distribución e inventario de repuestos de garantía del **Grupo QTC**, facilitando la coordinación de solicitudes entre técnicos locales y los administradores centrales de stock.

---

## 🚀 Características Clave

* **Módulo de Carrito de Pedidos y Solicitud Dinámica:**
  * Los técnicos de diferentes sedes agregan repuestos a su carrito.
  * Valida existencias en tiempo real y descuenta automáticamente el inventario de Supabase.
  * **Modo Reserva sin Stock:** Permite realizar solicitudes de compra si no hay stock físico, omitiendo el descuento automático y dejando el caso marcado en espera de abastecimiento.
* **Buscador Rankeado por Relevancia (Matching Engine):**
  * Algoritmo de indexación y búsqueda que puntúa los repuestos según coincidencia de texto (Prioridad: Código exacto = 4, Nombre Traducido = 3, Nombre Común = 2, Compatibilidad de Modelo = 1), ignorando acentos y mayúsculas.
* **Procesamiento de Casos e Indicadores RTAT:**
  * Analiza bases de datos de casos y calcula el **RTAT** (Tiempo de Respuesta y Retorno Técnico) descontando de forma estricta los días no hábiles (domingos y feriados) mediante librerías de calendario.
* **Generación de Reportes Excel con Estilo Corporativo:**
  * Generación en servidor de hojas de cálculo formateadas mediante `exceljs` para auditorías de las sedes (filas alternadas de color, bordes dobles, columnas autoajustadas).
* **Notificaciones por Correo SMTP:**
  * Despacho automático de resúmenes de pedidos en plantillas de correo electrónico HTML a los administradores y reportes de rendimiento mensuales a los técnicos.

---

## 🛠️ Stack Tecnológico

* **Framework Core**: Next.js (App Router), React, TypeScript.
* **Estilos**: TailwindCSS.
* **Persistencia & Auth**: Supabase (`@supabase/supabase-js` y `@supabase/ssr`).
* **Hojas de Cálculo**: `exceljs` y `csv-parse`.
* **Gráficos & KPIs**: `recharts`.
* **Seguridad & QR**: `qrcode`.
* **Correos**: `nodemailer`.

---

## 📐 Estructura del Proyecto

* [`Blueprint_v2.md`](file:///d:/proyectos/sistema_garantias2.0/Blueprint_v2.md): Especificación técnica exhaustiva que define el MVP, su flujo de base de datos y reglas de negocio.
* [`src/app/`](file:///d:/proyectos/sistema_garantias2.0/src/app/): Rutas del sistema (Login, Solicitudes, Historial, Dashboard de Estadísticas).
* [`src/components/`](file:///d:/proyectos/sistema_garantias2.0/src/components/): Componentes visuales interactivos como el Carrito, el Buscador y los Gráficos de KPIs.
* [`sql/`](file:///d:/proyectos/sistema_garantias2.0/sql/): Archivos de migración para estructurar las tablas (`repuestos`, `inventario`, `historial_pedidos`, `sucursales`) y disparadores en PostgreSQL.

---

## 🧠 Habilidades Técnicas & Aprendizajes

* **Migración Arquitectónica Streamlit ➔ Next.js**: Transición completa desde un prototipo monolítico en Python enfocado en rapidez de desarrollo a una arquitectura modular distribuida orientada a web moderna con mejor control de estados, renderizado híbrido y seguridad en llamadas API.
* **Algoritmos de Ranking de Búsqueda**: Diseño de funciones de filtrado con expresiones regulares y ponderaciones acumuladas para entregar repuestos correctos con mayor rapidez a los técnicos de taller.
* **Lógicas Transaccionales sobre DB**: Programación de disparadores de bases de datos para garantizar la consistencia en el descuento de inventario, impidiendo que dos solicitudes simultáneas de repuestos creen una inconsistencia de stock.

---

## 🔧 Configuración en Local

1. Asegúrate de tener **Node.js v18+** instalado.
2. Clona el proyecto y ve al directorio:
   ```bash
   npm install
   ```
3. Configura tus credenciales de Supabase y SMTP en un archivo `.env.local`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=tu_supabase_url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=tu_supabase_anon_key
   EMAIL_USER=tu_correo@gmail.com
   EMAIL_PASS=tu_clave_smtp
   ```
4. Corre en modo desarrollo:
   ```bash
   npm run dev
   ```
5. Abre la web en [http://localhost:3000](http://localhost:3000).
