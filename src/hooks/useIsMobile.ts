"use client";

import { useEffect, useState } from "react";

/**
 * useIsMobile — true cuando el viewport es ≤ breakpoint (por defecto 640px = sm).
 * SSR-safe: arranca en false y se sincroniza al montar para evitar mismatch de
 * hidratación. Útil para ajustar props NO expresables con clases CSS (p.ej. el
 * `width` de un eje de recharts o suprimir etiquetas densas en móvil).
 */
export function useIsMobile(breakpointPx = 640): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpointPx - 0.02}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [breakpointPx]);

  return isMobile;
}
