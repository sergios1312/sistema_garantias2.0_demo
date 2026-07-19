export default function LoadingCasos() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* KPIs skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 bg-slate-700 rounded-lg" />
              <div className="h-4 w-24 bg-slate-700 rounded" />
            </div>
            <div className="h-8 w-16 bg-slate-700/60 rounded-lg" />
          </div>
        ))}
      </div>

      {/* Sucursal header skeleton */}
      <div className="h-5 w-48 bg-slate-800 rounded" />

      {/* Sucursal expanders skeleton */}
      {[1, 2, 3, 4, 5].map(i => (
        <div key={i} className="bg-slate-900 border border-slate-700/50 rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-5 w-5 bg-slate-700 rounded" />
            <div className="h-5 w-36 bg-slate-700 rounded" />
          </div>
          <div className="flex items-center gap-4">
            <div className="h-6 w-20 bg-slate-700/50 rounded-full" />
            <div className="h-6 w-20 bg-slate-700/50 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
