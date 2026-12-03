export type MarkerShape = 'circle' | 'diamond' | 'star' | 'square' | 'line' | 'dashed' | 'dotted' | 'area';

/** Small inline legend glyph so every legend shows the same shape the chart draws. */
export function SeriesMarker({ shape = 'circle', color, size = 12 }: { shape?: MarkerShape; color: string; size?: number }) {
  const s = size;
  const c = s / 2;
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden="true" className="shrink-0">
      {shape === 'circle' && <circle cx={c} cy={c} r={c - 1.5} fill={color} />}
      {shape === 'square' && <rect x={1.5} y={1.5} width={s - 3} height={s - 3} rx={2} fill={color} />}
      {shape === 'area' && <rect x={1} y={3} width={s - 2} height={s - 6} rx={2} fill={color} fillOpacity={0.35} stroke={color} />}
      {shape === 'diamond' && <polygon points={`${c},1 ${s - 1},${c} ${c},${s - 1} 1,${c}`} fill={color} />}
      {shape === 'star' && (
        <polygon
          points={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
            .map(i => {
              const r = i % 2 === 0 ? c - 0.5 : (c - 0.5) * 0.45;
              const a = (Math.PI / 5) * i - Math.PI / 2;
              return `${c + r * Math.cos(a)},${c + r * Math.sin(a)}`;
            })
            .join(' ')}
          fill={color}
        />
      )}
      {shape === 'line' && <line x1={0} y1={c} x2={s} y2={c} stroke={color} strokeWidth={2.5} strokeLinecap="round" />}
      {shape === 'dashed' && <line x1={0} y1={c} x2={s} y2={c} stroke={color} strokeWidth={2.5} strokeDasharray="4 3" />}
      {shape === 'dotted' && <line x1={1} y1={c} x2={s} y2={c} stroke={color} strokeWidth={2.5} strokeDasharray="1 3" strokeLinecap="round" />}
    </svg>
  );
}
