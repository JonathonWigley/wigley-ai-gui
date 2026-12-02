// @ts-check

// The built-in managers look: a quiet line under a manager's row with its
// worker count and their states, and a worker's slim line with its project,
// model, effort, context, running time and spend.

/** @type {import('../layout').CompleteLayout} */
const layout = {
  managerFoot(parent, input, kit) {
    const element = kit.el(parent, 'span', 'managers-foot', input.text);
    return { element };
  },
  workerLine(parent, input, kit) {
    const element = kit.el(parent, 'span', 'managers-worker-line', input.text);
    return { element };
  },
};

export default layout;
