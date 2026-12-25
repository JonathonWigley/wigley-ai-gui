import { describe, expect, it } from 'vitest';
import { asHtml, FakeElement } from '../../../shared/page/test-dom';
import { listenToPictureClicks, pictureSource } from './picture';

const URL = 'wigley-visual://visual/work/a.png';

function drawn(tag: string, className: string, alt = 'Sign-in'): FakeElement {
  const node = new FakeElement(tag);
  node.className = className;
  node.setAttribute('src', URL);
  node.setAttribute('alt', alt);
  return node;
}

describe('listenToPictureClicks', () => {
  it.each([
    { name: 'a picture', node: drawn('img', 'md-picture'), opens: true },
    { name: 'a video', node: drawn('video', 'md-picture'), opens: false },
    { name: 'another image', node: drawn('img', 'icon'), opens: false },
  ])('click_OnNode_OpensOnlyAPictureAndEndsThere $name', ({ node, opens }) => {
    const root = new FakeElement('body');
    root.append(node);
    const opened: string[] = [];
    listenToPictureClicks(root as unknown as Document, (source) =>
      opened.push(source),
    );
    let isStopped = false;

    root.fire('click', {
      target: node,
      stopPropagation: () => {
        isStopped = true;
      },
    });

    expect(opened).toEqual(opens ? [pictureSource(asHtml(node))] : []);
    expect(isStopped).toBe(opens);
  });

  it('dispose_ThenClick_OpensNothing', () => {
    const root = new FakeElement('body');
    const picture = drawn('img', 'md-picture');
    root.append(picture);
    const opened: string[] = [];
    listenToPictureClicks(root as unknown as Document, (source) =>
      opened.push(source),
    ).dispose();

    picture.bubble('click');

    expect(opened).toEqual([]);
  });
});

describe('pictureSource', () => {
  it('altHoldingMarkup_StaysText', () => {
    const source = pictureSource(
      asHtml(drawn('img', 'md-picture', '"><script>x()</script>')),
    );

    expect(source).toContain(`src="${URL}"`);
    expect(source).not.toContain('<script>');
  });
});
