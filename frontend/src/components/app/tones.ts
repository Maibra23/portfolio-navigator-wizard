export type Tone = 'default' | 'gain' | 'loss' | 'warning' | 'info';

export const toneText: Record<Tone, string> = {
  default: 'text-foreground',
  gain: 'text-gain',
  loss: 'text-loss',
  warning: 'text-warning',
  info: 'text-info',
};

export const toneSurface: Record<Tone, string> = {
  default: 'border-border bg-muted/50 text-foreground',
  gain: 'border-gain/30 bg-gain/5 text-foreground',
  loss: 'border-loss/30 bg-loss/5 text-foreground',
  warning: 'border-warning/40 bg-warning/5 text-foreground',
  info: 'border-info/30 bg-info/5 text-foreground',
};
