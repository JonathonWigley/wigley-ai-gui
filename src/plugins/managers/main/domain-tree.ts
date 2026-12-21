// One node on a manager row's chains: a domain the row owns, or an ancestor of one that it does not.
export interface RowNode {
  node: string;
  owned: boolean;
}

// The domain's chain, root first and ending with `domain`, walked up `parents` (each domain's parent, null on a root).
// A parent `parents` does not list tops the chain; the walk stops at a node already on it.
export function chainOf(
  parents: Readonly<Record<string, string | null>>,
  domain: string,
): string[] {
  const chain = [domain];
  let parent = parentOf(parents, domain);
  while (parent !== null && !chain.includes(parent)) {
    chain.push(parent);
    parent = parentOf(parents, parent);
  }
  return chain.toReversed();
}

// `domains` ordered root first: by chain depth, then by name.
export function rootFirst(
  parents: Readonly<Record<string, string | null>>,
  domains: readonly string[],
): string[] {
  const depths = new Map(
    domains.map((domain) => [domain, chainOf(parents, domain).length]),
  );
  return [...domains].toSorted((a, b) => {
    const byDepth = (depths.get(a) ?? 0) - (depths.get(b) ?? 0);
    if (byDepth !== 0) {
      return byDepth;
    }
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

// Every node on the chains of `domains`, in their order, each once at its first place; a node of `domains` is owned
// wherever it first appears.
export function nodesOfDomains(
  parents: Readonly<Record<string, string | null>>,
  domains: readonly string[],
): RowNode[] {
  const owned = new Set(domains);
  const nodes: RowNode[] = [];
  const seen = new Set<string>();
  for (const domain of domains) {
    for (const node of chainOf(parents, domain)) {
      if (!seen.has(node)) {
        seen.add(node);
        nodes.push({ node, owned: owned.has(node) });
      }
    }
  }
  return nodes;
}

function parentOf(
  parents: Readonly<Record<string, string | null>>,
  domain: string,
): string | null {
  return Object.hasOwn(parents, domain) ? parents[domain] : null;
}
