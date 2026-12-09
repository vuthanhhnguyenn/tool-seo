// Which products a run is judged against.
import { descendants } from '../../core/catalog/woo';
import type { CatalogReaderPort } from './collect.service';
import { onTopic } from './rules/expand.rules';

/**
 * The chosen group, unless it sells nothing the seeds name while the rest of the
 * catalog does. The site's "Tất cả sản phẩm" is one category, not everything.
 */
export function runScope(
  catalog: CatalogReaderPort,
  groupId: number,
  seeds: string[],
) {
  const all = catalog.groups();
  const ids = descendants(all, groupId);
  const chosen = {
    groups: all.filter((g) => ids.includes(g.id)),
    products: catalog.products(groupId),
    widened: false,
  };
  const named = (p: { name: string }) => onTopic(p.name, seeds.join(','));
  if (chosen.products.some(named)) return chosen;
  const products = catalog.products();
  return products.some(named)
    ? { groups: all, products, widened: true }
    : chosen;
}
