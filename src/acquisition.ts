export type Network = {
  proxy: string;
  mirrors: string[];
  revokeBestEffort: boolean;
  mirrorFirst: boolean;
  gitSsh: boolean;
};
export type CloneTask = {
  kind: "clone";
  repo: string;
  depth: number;
  complete: boolean;
  singleBranch?: boolean;
};
export type UpdateTask = { kind: "update"; repo: string };
export type Task =
  | CloneTask
  | { kind: "deepen"; repo: string; depth: number }
  | UpdateTask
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
export function cloneCommandPreview({ depth, singleBranch, complete }: CloneTask) {
  const clone = ["git", "clone"];
  if (depth !== 0) {
    clone.push(
      "--depth",
      Number.isInteger(depth) && depth > 0 ? String(depth) : "<depth>",
    );
  }
  if (singleBranch) clone.push("--single-branch");
  clone.push("--", "<repo-url>");
  const commands = [clone.join(" ")];
  if (complete && depth !== 0) commands.push("git fetch --unshallow -- <repo-url>");
  return commands;
}
export function updateCommandPreview() {
  return ["git fetch --no-tags origin <branch>", "git merge --ff-only FETCH_HEAD"];
}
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
