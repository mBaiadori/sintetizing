import type { CategorySummaryView, TemplateCategorySummaryView } from '@sintetizing/domain';

export interface CategoryTreeNode<
  T extends {
    readonly docIdHex: string;
    readonly parentCategoryHashHex: string | null;
    readonly absorbedIntoHashHex: string | null;
    readonly title: string;
  },
> {
  readonly category: T;
  readonly depth: number;
  readonly children: readonly CategoryTreeNode<T>[];
}

export interface FlattenedCategoryNode<T> {
  readonly category: T;
  readonly depth: number;
  readonly indentedTitle: string;
}

/**
 * Constrói uma floresta ordenada de categorias (de Assuntos ou Templates)
 * a partir de `parentCategoryHashHex`, ignorando categorias absorvidas e
 * tratando referências órfãs como raízes com segurança anti-ciclo.
 */
export function buildCategoryTree<
  T extends {
    readonly docIdHex: string;
    readonly title: string;
    readonly parentCategoryHashHex: string | null;
    readonly absorbedIntoHashHex: string | null;
  },
>(categories: readonly T[], sortCompare?: (a: T, b: T) => number): readonly CategoryTreeNode<T>[] {
  const visible = categories.filter((c) => c.absorbedIntoHashHex === null);
  const byId = new Map(visible.map((c) => [c.docIdHex, c]));
  const childrenMap = new Map<string, T[]>();
  const roots: T[] = [];

  for (const cat of visible) {
    if (cat.parentCategoryHashHex && byId.has(cat.parentCategoryHashHex)) {
      const list = childrenMap.get(cat.parentCategoryHashHex) ?? [];
      list.push(cat);
      childrenMap.set(cat.parentCategoryHashHex, list);
    } else {
      roots.push(cat);
    }
  }

  const visited = new Set<string>();
  const buildNode = (cat: T, depth: number): CategoryTreeNode<T> => {
    visited.add(cat.docIdHex);
    const rawChildren = [...(childrenMap.get(cat.docIdHex) ?? [])];
    if (sortCompare) {
      rawChildren.sort(sortCompare);
    }
    const children: CategoryTreeNode<T>[] = [];
    for (const child of rawChildren) {
      if (!visited.has(child.docIdHex)) {
        children.push(buildNode(child, depth + 1));
      }
    }
    return { category: cat, depth, children };
  };

  const sortedRoots = sortCompare ? [...roots].sort(sortCompare) : roots;
  return sortedRoots.map((r) => buildNode(r, 0));
}

export function flattenCategoryTree<
  T extends {
    readonly docIdHex: string;
    readonly title: string;
    readonly parentCategoryHashHex: string | null;
    readonly absorbedIntoHashHex: string | null;
  },
>(
  categories: readonly T[],
  sortCompare?: (a: T, b: T) => number,
): readonly FlattenedCategoryNode<T>[] {
  const tree = buildCategoryTree(categories, sortCompare);
  const result: FlattenedCategoryNode<T>[] = [];
  const visit = (node: CategoryTreeNode<T>): void => {
    const prefix = node.depth > 0 ? `${'  '.repeat(node.depth)}↳ ` : '';
    result.push({
      category: node.category,
      depth: node.depth,
      indentedTitle: `${prefix}${node.category.title}`,
    });
    for (const child of node.children) {
      visit(child);
    }
  };
  for (const root of tree) {
    visit(root);
  }
  return result;
}

export type AnyCategorySummary = CategorySummaryView | TemplateCategorySummaryView;
