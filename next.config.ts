import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Compresión gzip/brotli de respuestas
  compress: true,

  // ── Límite de tamaño de body para API Routes ───────────────
  // Next.js por defecto limita el body a 4 MB. El endpoint /api/cuestionario
  // acepta hasta 50 MB de evidencias + 5 MB de facturas.
  // Sin esta config, el servidor rechaza la petición con "Request Entity Too Large"
  // (texto plano) antes de que el handler pueda procesarla, causando el error
  // "Unexpected token 'R'" en el cliente porque no es JSON válido.
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts"],
    serverActions: {
      bodySizeLimit: "55mb",
    },
  },

  // Headers de caché para assets estáticos
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
        ],
      },
      {
        // Assets estáticos: cache inmutable por 1 año
        source: "/(.*)\\.(js|css|woff2|woff|ttf|ico|svg|png|jpg|webp)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
