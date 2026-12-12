export const CATALOG_SORT_FIELDS = ["name", "vcs", "status", "group", "path"] as const;
export type CatalogSortField = typeof CATALOG_SORT_FIELDS[number];
export type CatalogSort = { field: CatalogSortField; direction: "ascending" | "descending" };
export type CatalogStatus = "conflicts" | "unreadable" | "modified" | "pending" | "clean";

type SortableCatalogRow = {
  name: string;
  state: CatalogStatus;
  project: { vcs: string; group: string; path: string };
};

const statusPriority: Record<CatalogStatus, number> = {
  conflicts: 0, unreadable: 1, modified: 2, pending: 3, clean: 4,
};

export function sortCatalogRows<T extends SortableCatalogRow>(rows: T[], sort: CatalogSort | null, collator: Intl.Collator): T[] {
  if (!sort) return rows;
  const compare = collator.compare;
  const direction = sort.direction === "ascending" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = a.project;
    const right = b.project;
    let order: number;
    switch (sort.field) {
      case "name": order = compare(a.name, b.name); break;
      case "vcs": order = compare(left.vcs, right.vcs); break;
      case "status": order = statusPriority[a.state] - statusPriority[b.state]; break;
      case "group": {
        const first = left.group.trim();
        const second = right.group.trim();
        // Keep ungrouped repositories after named groups in either direction.
        if (Boolean(first) !== Boolean(second)) return first ? -1 : 1;
        order = compare(first, second);
        break;
      }
      case "path": order = compare(left.path, right.path); break;
    }
    return order * direction || compare(a.name, b.name) || compare(left.path, right.path)
      || (left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  });
}
