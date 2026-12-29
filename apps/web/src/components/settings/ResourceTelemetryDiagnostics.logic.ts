import { formatFixed } from "../../lib/formatBytes";

export function formatCpuPercent(value: number): string {
  // Round like toFixed first: ICU rounds ties such as 0.15 up to 0.2.
  return formatFixed(Number(value.toFixed(1)), 1);
}
