/** Small words the data screens share. */
export function size(bytes: number): string {
  if (bytes < 100_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
}

export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** `nexus-2026-12-23.nexus.json`, by the device's own calendar. No spaces: Safari changes them. */
export function exportName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `nexus-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.nexus.json`;
}
