export default function LoadingInventario() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Header skeleton */}
      <div className="flex justify-between items-center border-b border-slate-800 pb-4">
        <div>
          <div className="h-7 w-64 bg-slate-800 rounded-lg" />
          <div className="h-4 w-96 bg-slate-800/60 rounded mt-2" />
        </div>
      </div>

      {/* Tabs skeleton */}
      <div className="flex gap-1 p-1 bg-slate-800/60 rounded-xl border border-slate-700/50 w-fit">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-9 w-28 bg-slate-800 rounded-lg" />
        ))}
      </div>

      {/* Search bar skeleton */}
      <div className="h-12 w-full bg-slate-800/50 rounded-xl border border-slate-700/50" />

      {/* Table skeleton */}
      <div className="bg-slate-900 rounded-xl border border-slate-700/50 overflow-hidden">
        {/* Header row */}
        <div className="flex gap-4 px-4 py-3 bg-slate-800/80 border-b border-slate-700">
          {[120, 200, 100, 80, 80, 80, 80, 80, 80].map((w, i) => (
            <div key={i} className="h-4 bg-slate-700 rounded" style={{ width: `${w}px` }} />
          ))}
        </div>
        {/* Body rows */}
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="flex gap-4 px-4 py-3 border-b border-slate-800/50">
            {[120, 200, 100, 80, 80, 80, 80, 80, 80].map((w, j) => (
              <div key={j} className="h-4 bg-slate-800/40 rounded" style={{ width: `${w}px` }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
