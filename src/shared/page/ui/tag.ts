import './tag.css';
import type { TagTone } from '../../../contracts/tag-tone';
import { element } from '../dom';

export type { TagTone };

// A small static label coloured by `tone`.
export function tag(text: string, tone: TagTone = 'neutral'): HTMLElement {
  return element('span', `ui-tag ui-tag--${tone}`, text);
}
