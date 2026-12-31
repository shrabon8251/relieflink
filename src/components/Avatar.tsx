// Reusable profile avatar: the photo when one exists, otherwise a
// colored circle with the person's/org's first initial. The color is
// deterministic from the name, so the same org always gets the same
// color. A later agent can wire this into need cards with one line:
// <Avatar name={...} avatarUrl={...} size="sm" />

const AVATAR_COLORS = [
  '#0f766e', // teal
  '#1d4ed8', // blue
  '#b45309', // amber
  '#be185d', // pink
  '#4d7c0f', // lime
  '#7c3aed', // violet
  '#b91c1c', // red
  '#0369a1', // sky
];

function colorFor(name: string): string {
  let hash = 0;
  for (const ch of name) {
    hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

const SIZE_CLASSES = {
  sm: 'h-8 w-8 text-sm',
  md: 'h-12 w-12 text-lg',
  lg: 'h-24 w-24 text-4xl',
} as const;

export default function Avatar({
  name,
  avatarUrl,
  size = 'md',
  className = '',
}: {
  name: string;
  avatarUrl?: string | null;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}) {
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={`${name}'s profile photo`}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  return (
    <span
      aria-label={name}
      className={`${SIZE_CLASSES[size]} inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white ${className}`}
      style={{ backgroundColor: colorFor(name) }}
    >
      {initial}
    </span>
  );
}
