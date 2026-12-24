// @ts-check

// The built-in visual look: a running dot and a line of text while the block
// streams, then the frame in a clipped, rounded box as wide as its column
// over a bar holding the widen and expand controls, their `w` and `v` hints
// on a chat entry's first visual only; a page file that cannot be shown leaves
// one line naming it, as a broken explanation block does; the overlay shows the frame in a sheet
// filling the window, with its place under it when there is more than one.

/** @type {import('../layout').CompleteLayout} */
const layout = {
  card(parent, kit) {
    const card = kit.card(parent, 'visual-card');
    kit.statusDot(card, 'running');
    kit.el(card, 'span', 'visual-card-text', 'drawing visual…');
    return card;
  },
  visual(parent, kit) {
    const root = kit.el(parent, 'div', 'visual');
    kit.frame(root);
    const bar = kit.el(root, 'div', 'visual-bar');
    const widen = kit.widen(bar);
    kit.keyHint(widen, 'toggleWidth', { className: 'visual-open-hint' });
    const button = kit.expand(bar);
    kit.keyHint(button, 'openVisuals', { className: 'visual-open-hint' });
    return root;
  },
  error(parent, input, kit) {
    const line = kit.el(parent, 'p', 'visual-error');
    kit.el(line, 'span', 'visual-error-path', input.path);
    line.append(`: ${input.problem}`);
    return line;
  },
  overlay(parent, input, kit) {
    const root = kit.el(parent, 'div', 'visual-overlay-part');
    const body = kit.el(root, 'div', 'visual-overlay-body');
    kit.frame(body);
    const count = kit.el(
      root,
      'div',
      'visual-overlay-count',
      `${input.index + 1} of ${input.count}`,
    );
    count.hidden = input.count < 2;
    return root;
  },
};

export default layout;
