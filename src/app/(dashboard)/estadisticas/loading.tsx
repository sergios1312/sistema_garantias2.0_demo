export default function LoadingEstadisticas() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Header skeleton */}
      <div className="flex justify-between items-center border-b border-slate-800 pb-4">
        <div>
          <div className="h-7 w-48 bg-slate-800 rounded-lg" />
          <div className="h-4 w-64 bg-slate-800/60 rounded mt-2" />
        </div>
      </div>

      {/* Filter bar skeleton */}
      <div className="flex flex-wrap gap-3 p-3 bg-slate-800/40 border border-slate-700/50 rounded-xl">
        {[1, 2, 3, 4, 5].map(i => (
          <div key={i} className="h-9 w-32 bg-slate-800 rounded-lg" />
        ))}
      </div>

      {/* KPI Cards skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-4 space-y-3">
            <div className="h-4 w-24 bg-slate-700 rounded" />
            <div className="h-8 w-16 bg-slate-700/60 rounded-lg" />
            <div className="h-3 w-32 bg-slate-700/40 rounded" />
          </div>
        ))}
      </div>

      {/* Charts skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[1, 2].map(i => (
          <div key={i} className="bg-slate-900 border border-slate-700/50 rounded-xl p-6">
            <div className="h-5 w-36 bg-slate-800 rounded mb-4" />
            <div className="h-[250px] bg-slate-800/30 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}
