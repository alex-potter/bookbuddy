interface Props {
  className?: string;
}

/** The mark in one color: boxes inside boxes, three people together and one elsewhere. Same shapes as scripts/generate-brand.js. */
export default function BrandIcon({ className }: Props) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="8 8 84 84" className={className} fill="none" stroke="currentColor" strokeWidth="4.5" aria-hidden="true">
      <rect x="11" y="11" width="78" height="78" rx="13" />
      <path d="M57.5 11v78M57.5 48.5H89" />
      {[[34, 40], [25, 57], [43, 57], [73, 69]].map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r="6.6" fill="currentColor" stroke="none" />)}
    </svg>
  );
}
