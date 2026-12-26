import type { Disposable } from '../../../contracts/disposable';

// Every closed visual's source by its `div.visual-host`. `add` holds `host`
// until its Disposable's `dispose`; `hosts` lists every held host; `hostsIn`
// lists the held hosts under `root`, in document order; `sourceOf` gives a held
// host's source, and throws for any other element.
export interface VisualRegistry {
  add(host: HTMLElement, source: string): Disposable;
  hosts(): HTMLElement[];
  hostsIn(root: HTMLElement): HTMLElement[];
  sourceOf(host: HTMLElement): string;
}

export function createVisualRegistry(): VisualRegistry {
  const sources = new Map<HTMLElement, string>();
  return {
    add(host, source) {
      sources.set(host, source);
      return { dispose: () => sources.delete(host) };
    },
    hosts: () => [...sources.keys()],
    hostsIn: (root) =>
      [...root.querySelectorAll<HTMLElement>('.visual-host')].filter((host) =>
        sources.has(host),
      ),
    sourceOf(host) {
      const source = sources.get(host);
      if (source === undefined) {
        throw new Error('visual registry: host not held');
      }
      return source;
    },
  };
}
