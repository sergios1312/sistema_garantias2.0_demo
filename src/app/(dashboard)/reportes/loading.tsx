export default function LoadingReportes() {
  return (
    <div className="space-y-5 animate-pulse">
      {/* Header skeleton */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="h-7 w-40 bg-slate-800 rounded-lg" />
          <div className="h-4 w-72 bg-slate-800/60 rounded mt-2" />
        </div>
      </div>

      {/* Filter bar skeleton */}
      <div className="flex flex-wrap gap-3 p-3 bg-slate-800/40 border border-slate-700/50 rounded-xl">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-9 w-full sm:w-36 bg-slate-800 rounded-lg" />
        ))}
      </div>

      {/* Table skeleton */}
      <div className="bg-slate-900 rounded-xl border border-slate-700/50 overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[740px]">
            <div className="flex gap-4 px-4 py-3 bg-slate-800/80 border-b border-slate-700">
              {[60, 100, 120, 200, 100, 80, 80, 80].map((w, i) => (
                <div key={i} className="h-4 bg-slate-700 rounded" style={{ width: `${w}px` }} />
              ))}
            </div>
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="flex gap-4 px-4 py-3 border-b border-slate-800/50">
                {[60, 100, 120, 200, 100, 80, 80, 80].map((w, j) => (
                  <div key={j} className="h-4 bg-slate-800/40 rounded" style={{ width: `${w}px` }} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
