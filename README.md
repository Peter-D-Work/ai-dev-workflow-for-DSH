# AI Dev Workflow for DeepSeek Harness

This bundle migrates the Cursor `ai-dev-workflow` plugin into DSH as native
agent presets, Host tools and Web UI surfaces. The workflow keeps the original
human gates:

```
unclear need → Planner → approved brief → Architect → Linear issues → human gate
                                                              ↓
                                          Builder (one per issue) → Reviewer
```

Planner is optional. A clear bug or already-decided feature can go straight to
Architect.

## What is in the bundle

| Piece | Purpose |
|---|---|
| `cordis.patch.yml` | Preset declarations for Planner, Architect, Builder, Reviewer and Repo viewer |
| `index.js` | Host plugin: per-workspace state, Linear + Git/GitHub adapters, `workflow_*` tools, JSON API |
| `client.js` | Header role badge + switcher, hero launcher, Builder issue banner, role-aware right sidebar |
| `locale/*.json` | Plugin title/description for the Plugins page |
| `icon.svg` | Workflow glyph |
| `icons/*.svg` | The Planner / Architect / Builder marks; `client.js` embeds them verbatim and tints each with the role colour |
| `scripts/` | Dependency-free smoke suites behind `npm test` (not shipped in the package) |

The Host plugin has no npm dependencies; it uses Node built-ins and the
credentials, tools, workspace and web-server services DSH already provides.

## Agent roster

| Preset | Name | Tools | Responsibility |
|---|---|---|---|
| `planner` | Planner | web, ask-user, todo, skill, `workflow_issues`, `workflow_issue`, `workflow_brainstorm` | Product discovery, feature map, triage, prioritization, human/external guidance, approved Architect handoff. No filesystem, no shell, no Linear writes. |
| `architect` | Architect | read-only fs/search, `workflow_issues`, `workflow_issue*`, `workflow_git_tree`, `workflow_pr_status`, `workflow_pr_merge`, `workflow_delivery_state`, `workflow_record_review`, subagent (viewer, builder, reviewer) | Ground a requirement in the repository, design executable Linear issues, then stop at the human gate — or take over delivery in proxy mode: Builder → Reviewer → PR wait & merge → Linear state. |
| `builder` | Builder | full fs, shell, jobs, todo, web, present, `workflow_issue`, `workflow_claim_issue`, `workflow_delivery_state`, `workflow_review_context`, `workflow_pr_status`, `workflow_pr_create`, subagent (reviewer/viewer) | Implement exactly one bound Linear issue, freshness check, self-test, then a fresh independent Reviewer PASS. In dispatched `执行（ID）` mode it also commits, pushes and opens a PR. |
| `reviewer` | Reviewer (subagent) | read-only fs/search, shell for non-destructive verification, `workflow_issue`, `workflow_review_context`, `workflow_delivery_state`, `workflow_record_review`, `workflow_pr_status` | Temporary independent acceptance verification. Returns `STATUS: PASS`, `FAIL` or `BLOCKED` and records it. |
| `viewer` | Repo viewer (subagent) | read-only fs/search, shell for reads | Temporary focused repository investigation for Architect. Returns evidence only. |

Reviewer and viewer are started through the `subagent` tool; they are not
top-level workflow modes. Their roster entries are marked `(subagent)` so the
preset picker makes that distinction visible.

## One Planner + one Architect per Workspace

The Host keys workflow state by the **registered Workspace root**, not by the
session's current directory. `ctx.workspaceRegistry` is used for the key, so an
Architect who `cd`s into a worktree or a subdirectory keeps the same workspace
identity.

- The first root session with preset `planner` is recorded as that workspace's
  Planner; the first `architect` is its Architect.
- The header menu and the hero launcher open the recorded session when it is
  still live, instead of creating a duplicate.
- Builders are keyed by Linear issue: `builders[SHEP-142] = sessionId`.
  Multiple Builders can therefore coexist in one workspace.

State is stored under:

```
%DSH_HOME%\ai-dev-workflow\workspaces\<sha256(workspace)>.json
```

## Using the workflow

### Start a role

On a blank New Session, the hero row shows **工作流 / Workflow** pills:
`Planner`, `Architect`, `Builder`. Selecting one:

- opens the canonical Planner/Architect session if one exists;
- otherwise creates a session with that preset.

You can also choose the preset from the normal preset picker, or use the role
badge menu in a conversation header.

### Which agent am I talking to?

Every workflow conversation header shows a colored badge:

- cyan **Planner**
- orange **Architect**
- green **Builder · SHEP-142**
- purple **Reviewer**
- gray **Repo viewer**

Clicking the badge opens the workflow menu: open/start Planner, open/start
Architect, open an existing Builder, create a new Builder from a Linear issue,
or open the side panel.

The conversation column and the right panel are washed with the current agent's
colour at 3%, so a switch of agent is visible without reading the badge. The wash
is a translucent layer painted *over* the theme's own background, and switching
agents fades the old colour out and the new one in over about 0.4s. Sessions
outside the workflow show the plain background, and the left sidebar is never
tinted.

### Builder: issue-scoped

Create a Builder from the workflow menu and pick a Linear issue. The Host
records a pending handoff, the new Builder session consumes it, and the session
shows:

- a prominent banner above the composer with the issue key, state, priority,
  title and acceptance-criteria progress;
- previous/next issue chips in team number order;
- a right-sidebar **Issue** tab with the full issue content, labels, project,
  assignee, acceptance checklist and previous/next cards.

The Builder persona re-reads the issue before review, so context compression
does not weaken acceptance discipline.

### Architect proxy mode (托管交付)

You can ask Architect to take over an issue and move it from one state to another
(for example "把 ENG-142 从 Todo 推进到 Done"). Architect then coordinates the
delivery instead of implementing it:

1. Ground the request: read the issue, current state and target state. If the
   target, scope or a required decision is ambiguous, it stops and asks you with
   `ask_user_question`.
2. Start a Builder subagent with `agent_preset: "builder"` and the prompt exactly
   `执行（ENG-142）`. Builder claims the issue (`workflow_claim_issue`), implements,
   self-tests, commits, pushes `git push -u origin HEAD` (on a feature branch such
   as `adw/ENG-142` when needed) and, for PR/CI projects, creates a PR with
   `workflow_pr_create`.
3. Start a fresh Reviewer subagent with `agent_preset: "reviewer"` and the prompt
   exactly `验收（ENG-142）`. Reviewer independently verifies the issue (including
   the committed diff and PR/CI state) and records the verdict with
   `workflow_record_review`.
4. On `STATUS: PASS`: call `workflow_pr_merge` when the project uses a GitHub
   PR/CI flow — it waits for CI checks to pass and merges the PR (squash by
   default); then move the Linear issue to the requested target state with
   `workflow_issue_update`. On `STATUS: FAIL`: a fresh Builder round reads the
   recorded failure through `workflow_delivery_state` and fixes it; up to 3
   rounds. On `STATUS: BLOCKED` or any user-owned decision: Architect stops,
   reports the blocker and waits for your answer.

The subagent prompt contains only the issue command; context travels through the
issue, Git state, PR/CI and the delivery record (`deliveries` in workspace state).
`workflow_pr_merge` never merges on a failing or pending CI result — it returns
`ci-failed`, `timeout`, `merge-not-allowed` or `no-open-pr` instead. A GitHub
token (or `gh` login) is needed for the PR tools. Standalone Builders started
from the workflow menu keep their existing flow, including the mandatory Reviewer
gate and the issue banner/panel.

### Planner: feature map

The right-sidebar **feature map** turns the conversation into a relationship
graph. After each substantive turn the Planner calls `workflow_brainstorm`, which
upserts feature points, decisions, requirements, constraints and open questions
and links the ones that relate.

- **Relations** is the default view: a force-directed dot map with a label beside
  every point. **Timeline** lays the turns along a horizontal axis; hovering a
  turn stretches its feature points out of the stop.
- Hover a point for its summary. Single click or double-click jumps the
  conversation to the head of that turn. Zoom the map with Ctrl/Cmd plus the
  wheel; a plain wheel keeps scrolling the panel.
- Filter by open / decided / questions, search labels and summaries, and zoom or
  pan the canvas.
- The footer shows when the map was last updated and the latest turn it covers.

The map is stored per Planner session under the workspace state file, so it
survives restarts but belongs to that Planner.

### v0.2.7-dev: readable map at scale

The demo build keeps the same node/edge data (state version 2, no migration) but
changes how the map is laid out and drawn:

- **Architect proxy mode.** Architect can take over an issue and run Builder and
  Reviewer as subagents, then wait for PR/CI and merge automatically. See
  "Architect proxy mode" above for the full protocol and new Host tools
  (`workflow_claim_issue`, `workflow_delivery_state`, `workflow_record_review`,
  `workflow_pr_status`, `workflow_pr_create`, `workflow_pr_merge`).

- **DSH 0.3 compatibility.** DSH 0.3 removed `@deepseek-ai/dsh-tool-working-directory`.
  The Architect and Builder presets no longer declare that row; the
  `workingDirectory` Host service and the base profile's working-directory
  context still supply the session directory. Verified against DSH 0.3.0-rc.4.
- **Real canvas.** The layout uses the panel's measured size instead of a fixed
  360×420, so a wider sidebar yields a wider map.
- **Measured labels.** Label boxes come from text measurement (canvas, with a
  CJK-aware estimate as fallback), so a Chinese label reserves the width it
  actually paints. Priority decides which labels survive; inside a cluster a
  label that cannot fit is hidden and still appears on hover.
- **Constellation.** The largest group holds the centre and the other groups
  orbit it on an ellipse, each in a soft hull instead of a card. Faint
  cross-group edges tie the satellites to the hub, so the layout reads as one
  constellation rather than a grid of boxes. The hub gets a soft radial glow and
  the satellites ride a faint dashed orbit.
- **Label association.** Every visible label carries a 3% tint of its node
  colour. Zoom stops growing type and dots at 1.24× (about 13px, the conversation
  font size); past that only the spacing grows, so labels drift apart while each
  one stays visually attached to its own dot.
- **Group bar.** A strip of chips above the map replaces the old floating
  captions: colour, name and count per group. Clicking a chip folds that group;
  a folded group leaves the orbit and the largest remaining group becomes the new
  centre. **Expand all** appears at the end of the strip while anything is folded.
- **Relations.** Intra-group edges stay solid; cross-group edges are drawn very
  faintly and light up while hovering or focusing, so the constellation reads as
  one network without turning into a web of hard diagonals.
- **Semantic zoom.** Detail (>1.22) labels every visible point; the other tiers
  use the label budget. Tier switches keep hysteresis so the wheel does not
  strobe labels.
- **Focus.** Click a point to keep only it and its direct neighbours bright; Esc,
  the × tool or an empty-canvas click returns to the full map. The focused ego
  network keeps all of its labels. The focus bar offers the turn jump, the pin
  toggle and the pin counter.
- **Pinned labels.** Pin a focused point to keep its label in every zoom tier;
  the layout reserves space for pinned labels and marks them with a thin ring and
  a bolder label. The cap is 12, the focus bar shows `n/12`, and the pin button
  disables with a reason at the cap. Pins are per Planner session and pruned when
  a node disappears. Focus mode still hides non-neighbour labels by design.
- **Behaviour change.** A single click now focuses a point; double-click, Enter
  on the focus bar's **Jump** action (or the jump button) goes back to the turn.
  This keeps pinning from scrolling the conversation away.
- **Persistence.** Folded groups (per grouping mode) and pins are stored in
  `localStorage` per Planner session (`adw:collapsed:<id>`, `adw:pins:<id>`), so
  they survive a refresh but never travel with the map data.
- **Restore.** The Host keeps one previous map revision per Planner session
  (`brainstormHistory`, additive state). If a reset or a bad merge loses points,
  **Restore previous** in the panel swaps it back; pressing it again redoes.
- The panel footer shows `v0.2.7-dev` so the build under test is unambiguous.

### Architect: Git and Linear tabs

The Architect side panel has two tabs:

- **Linear** (default) shows the bound project: progress ring, state counts and
  target date. Issues stay collapsed until you click **Issues**. Selecting or
  creating a project locks the panel and every new issue to it; **Unlock** lets
  you switch.
- **Git** reads the local checkout at the session's current working directory:
  branch list with local/remote classification, current branch, upstream
  ahead/behind and dirty state, the commit graph, repository root and origin
  remote.

With a GitHub sign-in (see below) the Git tab additionally shows the
repository's default branch, visibility, open-issue count and open pull
requests. The branch and commit tree always comes from the local checkout, so it
works offline and for private repositories without any token.

## Connecting Linear

1. In Linear: **Settings → Security & access → Personal API keys** (the panel has
   a direct link).
2. Open an Architect and paste the key into the Linear connect card. The value is
   written to the DSH credential store as `LINEAR_API_KEY`; it never enters the
   conversation.
3. Pick the team, then pick or create the project. Choosing a project **locks**
   the panel and every new issue to it; Architect can also do this with
   `workflow_project`.
4. Remove or replace the key from the same card.

Environment variable `LINEAR_API_KEY` also works; the credential store value
takes precedence while set.

The Host uses Linear's GraphQL API at `https://api.linear.app/graphql`.
Planner can only read issues. Architect issue and project writes go through
`workflow_issue_create` / `workflow_issue_update` / `workflow_project`; the tools
reject other roles at execution time.

## Connecting GitHub (recommended: GitHub CLI)

The panel resolves a GitHub token in this order and shows which source won:

1. a token saved in the DSH credential store;
2. the `GITHUB_TOKEN` environment variable;
3. `gh auth token` from the GitHub CLI;
4. the password stored for `github.com` in the Git credential helper.

**Recommended:** install the GitHub CLI once (`winget install GitHub.cli`) and run
`gh auth login`. That one login covers the panel *and* makes `git push` / `git
pull` work, which is why the panel leads with it. A personal access token is
still available under **Use a personal access token instead**, with a pre-filled
`repo` scope link.

Detection is read-only: the panel never opens a sign-in window. It reads the
credential store and `GITHUB_TOKEN`, then `gh auth token`, and only the explicit
**Detect sign-in** action consults the Git credential helper — with Git
Credential Manager forced non-interactive, so it returns a stored credential or
nothing instead of prompting. If a CLI installed after DSH started is not found,
restart DSH: its process PATH does not update live.

## Human gates

The migration keeps the original gates; nothing chains automatically:

- Planner produces a `BEGIN ARCHITECT HANDOFF` block. The user approves it,
  opens Architect and pastes it.
- Architect creates/updates Linear issues and stops.
- Builder starts only for a specific issue.
- Builder must obtain a fresh Reviewer PASS before reporting completion.
- Reviewer `FAIL` → Builder fixes → **new** Reviewer session. Reviewer `BLOCKED`
  surfaces the human action.
- A Builder may not touch `Do Not Touch` or material cross-boundary surfaces
  without an issue update.

## Mapping from Cursor

| Cursor component | DSH equivalent |
|---|---|
| `skills/planner/SKILL.md` | `planner` preset persona |
| `skills/architect/SKILL.md` | `architect` preset persona |
| `skills/builder/SKILL.md` | `builder` preset persona |
| `agents/reviewer.md` | `reviewer` preset, started through `subagent` |
| `agents/repo-explorer.md` | `viewer` preset, started through Architect's `subagent` |
| `rules/workflow.mdc` | Shared workflow section in the Host tools and preset personas |
| `commands/prepare-architect-handoff.md` | Planner handoff format in the persona + approved-brief workflow |
| `commands/setup-workflow.md` | This README and the hero launcher |
| Planner ↔ Architect manual copy | Separate sessions; hero/menu switches without sharing context |
| Cursor project Linear MCP | Host Linear GraphQL adapter + `workflow_issue*` tools |
| Cursor Git/diff inspection | Host Git adapter + `workflow_git_tree` / `workflow_review_context` |

## Host tools

| Tool | Roles | Purpose |
|---|---|---|
| `workflow_status` | any | Role, workspace, canonical Planner/Architect, Builders, credential status |
| `workflow_issues` | Planner/Architect/Builder/Reviewer | Read-only Linear issue list |
| `workflow_issue` | any workflow role | One issue + previous/next in team number order |
| `workflow_issue_create` | Architect | Create a Linear issue |
| `workflow_issue_update` | Architect | Update title/description/priority/state |
| `workflow_git_tree` | Architect/Builder/Reviewer/Viewer | Branch/commit tree and checkout facts |
| `workflow_review_context` | Builder/Reviewer | Issue + Git status + diff for a review round |
| `workflow_bind_builder` | Architect | Register the issue the next Builder should consume |
| `workflow_brainstorm` | Planner | Maintain the feature map (nodes, links, status) the side panel renders |
| `workflow_project` | Architect | List, select, create or unlock the Linear project the workspace plans against |

## Install

Repository: <https://github.com/Peter-D-Work/ai-dev-workflow-for-DSH>

The repository root **is** the bundle directory: `package.json` declares
`dsh.bundle.patch`, and the Host and Client modules ship as-is (no build step,
no npm dependencies). It contains no machine-specific paths, credentials or
session data.

### From DeepSeek Harness (recommended)

1. Open **Plugins → Add plugin**.
2. Paste the repository URL:
   `https://github.com/Peter-D-Work/ai-dev-workflow-for-DSH`
3. Install, restart DeepSeek Harness once (the new Host module generation is
   loaded at startup), then refresh the page.

The same address works from the tool or CLI side:

```text
plugin_manager action=install_bundle target=https://github.com/Peter-D-Work/ai-dev-workflow-for-DSH.git
```

### From a local clone

```powershell
git clone https://github.com/Peter-D-Work/ai-dev-workflow-for-DSH.git
plugin_manager action=install_bundle target=<absolute path to the clone>
```

### Requirements

- DeepSeek Harness `0.3.x` (built and verified against `0.3.0-rc.4`). The last
  build verified on the 0.2 line is `v0.2.5-dev`.
- `git` on PATH for the Architect Git tab; Node built-ins only otherwise.
- Linear and GitHub credentials are **not** needed to install. Configure them
  after install from the Architect panel.

### After install

- Restart DeepSeek Harness and refresh the browser page.
- **Plugins** should list `ai-dev-workflow` and the five
  `preset-workflow-*` rows as `active`.
- New sessions offer the Planner / Architect / Builder presets, and the blank
  session hero shows the workflow pills.
- Connect Linear in the Architect panel, then pick or create a project. GitHub
  is resolved automatically from `gh auth token`, `GITHUB_TOKEN`, or the git
  credential helper.

### Update

Reinstall from the same repository address after new commits land. A replaced
package needs a new Host JavaScript generation, so restart after reinstalling.

### Verify

```powershell
# Host API (loopback only)
Invoke-WebRequest http://127.0.0.1:<port>/workflow/api/health

# Presets are active
plugin_manager action=list_plugins
```

The five `preset-workflow-*` rows and the `ai-dev-workflow` row should be
`active`.

## Development

No build step, no dependencies. Two dependency-free smoke suites live in
`scripts/`:

```powershell
npm test            # syntax check + both suites
npm run test:host   # Host HTTP API, state persistence, caches, tool contracts
npm run test:client # slot registration, shared polling, panel rendering
npm run icons       # re-embed icons/*.svg into client.js after changing artwork
```

The Planner / Architect / Builder marks live in `icons/` as SVG. `client.js`
embeds them verbatim (a single module cannot load assets), so change the SVG and
run `npm run icons`; `test:client` fails if the embedded copies ever drift.

`test:host` boots `index.js` with a stub DSH context, a stubbed Linear/GitHub
HTTP layer and a throwaway `DSH_HOME`, then drives the real `/workflow/api`
handler — so it can assert that reads do not rewrite state, that every write
reaches the disk, that the caches hit and expire, and that the `workflow_*` tools
keep their contracts. `test:client` evaluates `client.js` inside a `vm` with a
minimal hook runtime standing in for React, plus fake window/document/fetch, so
component behaviour (shared polling, a hidden tab, failure states, rendered
errors) is asserted without a browser.

Both suites derive the bundle root from the script location, need nothing but
Node 18+, never touch the installed profile or real `.dsh` state, and print
`N/M checks passed` before exiting non-zero on failure.

## Known limitations

- Linear and GitHub are polled from the side panel; there are no webhooks. One
  session's widgets share a single request per endpoint, a hidden browser tab
  polls nothing, and only Builder sessions poll the issue panel — a plain
  conversation polls the cheap session read only.
- Reads are cached briefly so polling does not hammer the APIs: one issue detail
  for 30s, a team's neighbour list and team list for 60s, checkout facts for 12s,
  and credential probes for 60s. `workflow_issue`, `workflow_git_tree` and
  `workflow_review_context` bypass these caches, so what the model reads is
  current; the panel may lag those windows. Saving or removing a key drops the
  credential caches, and a Linear write drops that issue's cache.
- GitHub credentials resolve in this order: saved credential, `GITHUB_TOKEN`,
  `gh auth token`, git credential helper. The panel shows which source is in
  use.
- The page wash keys on DSH's own region marker: the conversation root's
  `data-phase`. A future DSH release that renames it makes the wash stop
  applying; it cannot break the page. The conversation keeps its own opaque
  background colour and only gains a translucent layer, so the wash can never
  make a pane see-through. The workflow panel paints its own opaque background
  mixed from the theme colour, which is why the panel is tinted once rather than
  through a second layer on the panel element.
- One Planner/Architect per workspace is enforced by the first binding and the
  menu/launcher; a manually created second preset session is possible, but the
  menu keeps pointing at the canonical one.
- Session titles are still generated from the first user message; the role
  badge, not the title, is the source of truth.
- Feature-map positions are deterministic for a given node set; adding or
  removing nodes re-solves the layout.
- Planner cannot write Linear by design. If the user changes a requirement,
  Architect must update the issue before Builder treats the new behavior as
  complete.
