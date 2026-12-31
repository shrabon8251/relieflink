import type { ImpactStats } from '../lib/data';

export default function StatsBar({ stats }: { stats: ImpactStats }) {
  const tiles = [
    { label: 'Areas affected', value: stats.areasAffected.toLocaleString() },
    { label: 'Families affected', value: stats.familiesAffected.toLocaleString() },
    { label: 'Needs open', value: stats.needsOpen.toLocaleString() },
    { label: 'Needs committed', value: stats.needsMatched.toLocaleString() },
    { label: 'Needs delivered', value: stats.needsDelivered.toLocaleString() },
    { label: 'Active NGOs', value: stats.activeNgos.toLocaleString() },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {tiles.map((tile) => (
        <div key={tile.label} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-2xl font-bold text-stone-900">{tile.value}</p>
          <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-stone-500">
            {tile.label}
          </p>
        </div>
      ))}
    </div>
  );
}
