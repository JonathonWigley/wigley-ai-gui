import { definePlugin } from '../../shared/define-plugin';
import { LIST_PICKER_COMMANDS } from '../../shared/list-picker-commands';

// Manager sessions: a row tagged as a manager holds worker rows, linked when the manager starts them with
// `start_session` or attached by hand, and a worker's forms go to its manager first through sessions' presenter
// route. Its main part keeps the roles and links in `managers.json` and the `managers.state` slot, and ends a link
// at the close of either row. Its page part draws the Managers section at the top of the side bar, each worker nested
// under its manager, with the row tags, a manager's foot line and a worker's project chip, and runs the commands. It
// names `sessions` for the rows, their section, tags, close and the presenter route, and `chat` for the launch and
// close events and the end of chat's restore; its page reads `forms` for the rounds held for a manager's review.
// Each command acts on its run's target, else its caller's session, else the row in focus. `attach` always takes a
// string, since a `'string'` argument cannot be left out: `''` opens the manager picker, `'none'` detaches the row,
// any other value is the manager's row id.
export const managersManifest = definePlugin({
  id: 'managers',
  label: 'Managers',
  description:
    "Manager sessions: each holds worker sessions, and a worker's forms go to its manager first.",
  dependsOn: { main: ['sessions', 'chat'], page: ['sessions'] },
  reads: { main: [], page: ['forms'] },
  commands: {
    toggleManager: {
      label: 'tag or untag a manager',
      group: 'sessions',
      runsIn: 'page',
      targets: true,
    },
    attach: {
      label: 'attach to a manager',
      group: 'sessions',
      runsIn: 'page',
      arg: 'string',
      targets: true,
    },
    toggleAnswers: {
      label: "flip the manager's answers switch",
      group: 'sessions',
      runsIn: 'page',
      targets: true,
    },
    ...LIST_PICKER_COMMANDS,
  },
  scopes: { picker: 'In the manager picker' },
  settings: { layout: 'default' },
  settingControls: { layout: 'layout' },
  settingInfo: {
    layout: {
      label: 'Layout',
      description:
        "The managers layout the manager's foot line and a worker's project chip draw in: a folder name in managers' layouts folder, or default.",
    },
  },
  themeTokens: {},
});
