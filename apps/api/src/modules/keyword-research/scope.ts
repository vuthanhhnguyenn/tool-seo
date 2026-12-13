// Which products and groups a run is judged against.
import { isWholeCatalog } from '@seo/shared';
import { descendants } from '../../core/catalog/woo';
import type { CatalogReaderPort } from './collect.service';

/** The chosen group with its children, or everything for "Tất cả sản phẩm". */
export function runScope(catalog: CatalogReaderPort, groupId: number) {
  const all = catalog.groups();
  const root = all.find((g) => g.id === groupId);
  if (root && isWholeCatalog(root.name))
    return { groups: all, products: catalog.products(), whole: true };
  const ids = descendants(all, groupId);
  return {
    groups: all.filter((g) => ids.includes(g.id)),
    products: catalog.products(groupId),
    whole: false,
  };
}
