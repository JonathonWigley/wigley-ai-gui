# Domains

**Contents**

- **Intent** — every manager owns a domain that outlives its session.
- **This session's title, role and switch** — renaming, the manager role, the Answers forms switch.
- **Domain pending** — what the app refuses until a charter names this session's title.
- **Setting up a domain** — steps 0 to 5, from the check to a filled charter.

## Intent

A domain holds what a successor needs: the ledger, the decisions and the standing instructions. A manager without one has
only its conversation, which ends with it.

## This session's title, role and switch

- A manager is a session whose role is the managers plugin's `role` setting, `manager` by default.
- When the user asks you to rename this session, run `run_command` with command `sessions.setTitle` and the new title
  as `arg`, rather than opening the rename box. The app moves each domain your old title held to the new one
  (`decision rebind`) in the background, which may take a few minutes while the ledgers are busy, so run no rebind
  yourself. When `decision domain --session "<new title>"` still prints nothing five minutes later, tell the user.
- When the user asks this session to manage, run `run_command` with the command `managers.toggleManager` and no
  `session`. The command acts on the caller's own row. The row gets the Manager flow and moves to the Managers
  section at the top of the side bar. Run it again to untag: the row takes the default role, and the untag releases
  every worker to its project group. A tag or untag mid-session reaches the session once, as a `role-changed` message
  from `app:managers` at the head of its next turn. These rules and the role's settings apply in full from the row's next
  process start.
- The Answers forms switch is the user's: run `managers.toggleAnswers` through `run_command` only when the user says to
  answer forms, or to stop.

## Domain pending

Every manager owns at least one domain. A manager whose title no domain charter names is **domain pending**: the
app sends it a `domain-pending` note once per pending spell and again at each of its process starts while it is
pending, shows `Domain: none yet` in its hub header, and refuses to start or attach its workers (`start_session`
of a non-manager, `managers.attach`) until a domain charter names its title. Pending ends at § Setting up a
domain. Until then the session's task list holds its initiatives, and its conversation is the only record of its
decisions and standing instructions.

## Setting up a domain

A domain pending manager sets up its domain before any other work, because a manager without a
domain has no ledger, no decision records and no standing instructions for a successor to read. A good outcome is a
domain charter that names this session's title, chosen by the user, with the app having read it.

0. **Check for a bound domain.** Run `decision domain --session "<this session's title>"`. It prints one line for each
   domain bound. A queued note can arrive after the domain is bound, and an app restart can queue a second one. When
   it prints a domain, nothing is left to do here.
1. **A takeover sets up nothing here.** A session whose first message starts `Take over as manager from` or `Take
   over the domain "<domain>" as manager from`, and any session running the `auri:manager-handoff` skill's § Taking
   over or § Handing over one domain (a take-over the user asked for in chat included), gets its domains from that
   skill's `decision rebind`. Follow the skill, unless the skill sent you here because the old manager had no domain
   (`decision domain --session "<old title>"` prints nothing): then go on at step 2.
2. **Look at the choices.** Run `decision domains`: each line holds a domain's name, its manager session title and its
   parent. A domain is **in use** when its manager is an Open row: `read_state` `managers.state` has an entry under
   `managers` whose `sessions.rows` title is that manager title. Recommend a domain from this session's own work: an
   existing one that is not in use when its goal covers that work, else a new one.
3. **Ask the user in one form question.** Each existing domain that is not in use is a choice, and `a new domain` is the
   last. Name each domain in use and its manager in the question's context, not as a choice: moving a domain another
   open manager holds means that manager hands it to a new manager (the `auri:manager-handoff` skill's § Handing over
   one domain, which the holding manager starts), so this session cannot bind it. A new domain takes three more
   answers: its name (`[a-z0-9][a-z0-9-]*`), a one-line goal, and its parent in the domain tree, recommending
   `managers`. Ask them in the same form as follow-up questions when the pick is not known yet, or in a second form.
4. **Bind it.**
   - A new domain: `decision create <domain> --parent <node> --goal "<goal>" --manager "<this session's title>"`.
   - An existing domain whose manager ended: when `read_state` `managers.state` has an `ended` record whose `title` is
     the domain's manager title, and that manager owned only this domain (`decision domain --session "<ended
     title>"` prints only it), first run `run_command` with command `managers.takeOver` and `arg` `{ "from": "<the
     record's key under ended>", "title": "<this session's current title>" }`, so the ended manager's former
     workers come along: it links each one that is still open, not a manager and linked to no manager, copies the
     record's Answers forms switch and drops the record. Pass your own title, never `""`, which would take the
     ended title. Then run
     `decision rebind <domain> --manager "<this session's title>"`. Check `managers.state` for the workers now under
     you, and name each skipped former worker that is still open in your first form after binding.
   - Any other existing domain that is not in use: `decision rebind <domain> --manager "<this session's title>"`. When
     an `ended` record holds its manager title, name that record's former workers that are still open in a form once
     `managers.domainPending` no longer lists this row, so the user picks which to attach; attach each pick with
     `run_command` command `managers.attach` (`session` the worker's row id, `arg` your row id).

   Then wait until `read_state` slot `managers.domainPending` no longer lists this row (`WIGLEY_SESSION_ROW`) before
   you start or attach a worker: the app reads the new charter seconds after the write. The hub header then shows
   `Domain: <names>`.

5. **Fill in the domain.** A new domain's charter holds only the goal `decision create` wrote: settle its scope with
   the user, and move each initiative the session kept as a task item into the domain's ledger with `intake add`.

Until the domain is bound the app refuses your workers, so you start none. The requests the user sends stay session
task items, and the standing instructions and decisions stay in the conversation: record each in the domain once it
exists (`recording-rules.md`), a standing instruction once the user approves its change card. When the user sets a
standing instruction meanwhile, show its change card now and say that only this conversation holds it until the domain
exists.
