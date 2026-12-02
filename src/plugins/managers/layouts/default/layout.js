// @ts-check

// The built-in managers look: a quiet line under a manager's row with its
// worker count and their states, and a neutral chip under a worker's row with
// its project.

/** @type {import('../layout').CompleteLayout} */
const layout = {
  managerFoot(parent, input, kit) {
    const element = kit.el(parent, 'span', 'managers-foot', input.text);
    return { element };
  },
  workerProject(parent, input, kit) {
    const element = kit.tag(parent, input.project, 'neutral');
    element.classList.add('managers-project');
    return { element };
  },
};

export default layout;
