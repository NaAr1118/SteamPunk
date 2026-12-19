/** Build information injected by Vite at build time (see vite.config.ts). */
export interface BuildInfo {
  version: string;
  /** Full or short git commit hash; empty when unknown. */
  commit: string;
  /** ISO-8601 build timestamp. */
  buildTime: string;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Formats an ISO timestamp as "MM-DD HH:mm KST". Returns '' for an invalid date. */
export function formatBuildTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t + KST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} KST`;
}

/** The text shown in the corner of the play screen, e.g. "v0.1.0 · 89b34ce · 12-19 14:23 KST". */
export function formatVersionLabel(info: BuildInfo): string {
  const parts = [`v${info.version}`];
  const commit = info.commit.trim().slice(0, 7);
  if (commit) parts.push(commit);
  const time = formatBuildTime(info.buildTime);
  if (time) parts.push(time);
  return parts.join(' · ');
}
