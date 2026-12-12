export type Network = {
  proxy: string;
  mirrors: string[];
  revokeBestEffort: boolean;
  mirrorFirst: boolean;
  gitSsh: boolean;
};
export type Task =
  | { kind: "clone"; repo: string; depth: number; complete: boolean }
  | { kind: "deepen"; repo: string; depth: number }
  | {
      kind: "file";
      url: string;
      name: string;
      size: number | null;
      digest: string | null;
      parallel: boolean;
      sidecar?: boolean;
    };
export type Asset = {
  name: string;
  browser_download_url: string;
  size: number | null;
  digest: string | null;
};
export type Entry = {
  id: string;
  time: string;
  title: string;
  detail: string;
  status: string;
  path: string;
  directory: string;
  request: Task | null;
};
export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1048576).toFixed(1)} MiB`;
}
export function suggestedName(input: string) {
  try {
    const u = new URL(input);
    const cd = u.searchParams.get("response-content-disposition") || "";
    const raw =
      cd.match(/filename\*=UTF-8''([^;]+)/i)?.[1] ??
      cd.match(/filename="([^"]+)"/i)?.[1] ??
      u.pathname.split("/").pop() ??
      "";
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}
