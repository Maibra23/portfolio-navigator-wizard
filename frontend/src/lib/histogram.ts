/**
 * Merge per-portfolio return histograms into one dataset keyed by return, so
 * every series shares the same x positions. With separate per-series datasets
 * Recharts aligns tooltip/hover by array index, which pairs different returns
 * under one label; a shared dataset keeps the cursor on the browsed return.
 */
export type HistogramPoint = { return_pct: number; frequency: number };

export const mergeHistograms = (series: Record<string, HistogramPoint[] | undefined | null>) => {
  const sorted: Record<string, HistogramPoint[]> = {};
  const xs = new Set<number>();
  Object.entries(series).forEach(([key, data]) => {
    if (!data || data.length === 0) return;
    sorted[key] = [...data].sort((a, b) => a.return_pct - b.return_pct);
    sorted[key].forEach((p) => xs.add(p.return_pct));
  });
  const interpolate = (data: HistogramPoint[], x: number): number | null => {
    if (x < data[0].return_pct || x > data[data.length - 1].return_pct) return null;
    for (let i = 0; i < data.length - 1; i++) {
      const a = data[i];
      const b = data[i + 1];
      if (x >= a.return_pct && x <= b.return_pct) {
        if (b.return_pct === a.return_pct) return a.frequency;
        const t = (x - a.return_pct) / (b.return_pct - a.return_pct);
        return a.frequency + t * (b.frequency - a.frequency);
      }
    }
    return data[data.length - 1].frequency;
  };
  return [...xs]
    .sort((a, b) => a - b)
    .map((x) => {
      const row: Record<string, number | null> = { return_pct: x };
      Object.entries(sorted).forEach(([key, data]) => {
        row[key] = interpolate(data, x);
      });
      return row;
    });
};
