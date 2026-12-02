export interface ChildCategory {
  name: string;
  slug: string;
  // Where the flyout entry links to. Brand entries link to the parent
  // subcategory filtered by that brand; other entries link to their own
  // category page.
  href?: string;
}

export interface SubCategory {
  name: string;
  slug: string;
  children?: ChildCategory[];
}

export interface TopCategory {
  name: string;
  slug: string;
  isMultiColumn?: boolean;
  columns?: SubCategory[][];
  items?: SubCategory[];
}


// The menu/category groups are no longer hardcoded — they are built from
// the categories managed in Admin → Categories (see src/lib/menu.ts for the
// storefront menu and buildCategoryGroups below for admin pickers).

export interface CategoryRow {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
  order_index?: number;
}

// Build TopCategory groups from flat category rows (roots -> children).
export function buildCategoryGroups(rows: CategoryRow[]): TopCategory[] {
  const sorted = [...rows].sort(
    (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || a.name.localeCompare(b.name)
  );
  return sorted
    .filter((c) => !c.parent_id)
    .map((top) => ({
      name: top.name,
      slug: top.slug,
      items: sorted
        .filter((c) => c.parent_id === top.id)
        .map((s) => ({ name: s.name, slug: s.slug })),
    }));
}
