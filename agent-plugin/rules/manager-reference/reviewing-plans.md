# Reviewing plans

**Contents**

- **Intent** — what a held plan waits for.
- **A held plan** — the check, and the one command that ends it.

## Intent

A worker's plan is held for you before anything is built from it. A good review catches a requirement with no task, or a
task the user ruled out, while it still costs a line to fix.

## A held plan

1. Read the plan file the message names.
2. Check it against the user's ask and the user's decisions: each requirement has a task or a doc, and no task builds
   what the user ruled out. For work with a look, each look task names its reference, its layout mock when there is
   no artist layout, and the renders the user signs off.
3. Run exactly one command the message lists. A send-back's note names what is missing or wrong; a plan takes two, and
   you read the fix before you approve. Hand a plan to the user only when it needs a decision only they can make, and
   tell them why in the form you send now, or with `tell_user`.
