'use client';

interface StatusBadgeProps {
  status: 'alive' | 'dead' | 'unknown' | 'uncertain' | 'active' | 'resolved' | 'dormant';
}

const CONFIG: Record<StatusBadgeProps['status'], { label: string; dot: string }> = {
  alive:     { label: 'Alive',        dot: 'bg-ok' },
  dead:      { label: 'Dead',         dot: 'bg-danger' },
  unknown:   { label: 'Fate unknown', dot: 'bg-ink-dim' },
  uncertain: { label: 'Fate unclear', dot: 'bg-amber' },
  active:    { label: 'Active',       dot: 'bg-rust' },
  resolved:  { label: 'Resolved',     dot: 'bg-ok' },
  dormant:   { label: 'Dormant',      dot: 'bg-ink-dim' },
};

export default function StatusBadge({ status }: StatusBadgeProps) {
  const { label, dot } = CONFIG[status] ?? CONFIG.unknown;
  return (
    <span className="inline-flex flex-shrink-0 items-center gap-1.5 text-xs text-ink-soft">
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
