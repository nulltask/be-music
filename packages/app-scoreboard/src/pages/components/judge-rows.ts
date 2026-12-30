import type { JudgeTotals } from '../stats.ts';

export const JUDGE_ROWS: Array<{ key: keyof JudgeTotals; label: string; name: string; color: string }> = [
  { key: 'pgreat', label: 'PG', name: 'PGREAT', color: '#38bdf8' },
  { key: 'great', label: 'GR', name: 'GREAT', color: '#facc15' },
  { key: 'good', label: 'GD', name: 'GOOD', color: '#4ade80' },
  { key: 'bad', label: 'BD', name: 'BAD', color: '#c084fc' },
  { key: 'poor', label: 'PR', name: 'POOR', color: '#f87171' },
  { key: 'emptyPoor', label: 'EPR', name: 'empty POOR', color: '#94a3b8' },
];
