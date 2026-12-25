import type { CommandKey } from '../../contracts/commands';
import type { EventShape } from '../../contracts/plugin';
import type { PageRead } from '../../contracts/page-file';

// Opens the full-size overlay on the one visual whose HTML source is the arg,
// as its expand control and a click on a picture do.
export const visualExpandCommand: CommandKey<string, 'visual.expand'> = {
  id: 'visual.expand',
};

// `visualOpened`: the full-size overlay opened on visual `index` of `count`.
export interface VisualPageEvents extends EventShape {
  visualOpened: { count: number; index: number };
}

// The visual plugin's channel between its main and page parts. `readPage` reads
// the page file an html block names, by its path as written: the window never
// reads one itself, since it may not share a computer with the files.
export interface VisualChannel {
  invoke: { readPage(path: string): Promise<PageRead> };
  messages: Record<never, never>;
}
