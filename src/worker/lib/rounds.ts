/** Cards a person gets: the chosen round size, times the number of rounds. null = no rounds (older groups). */
export const ROUND_SIZES = [20, 30, 40] as const;
export const DEFAULT_ROUND_SIZE = 30;
export const roundLimit = (s: { roundSize: number | null; rounds: number }): number | null =>
  s.roundSize == null ? null : s.roundSize * Math.max(1, s.rounds);
