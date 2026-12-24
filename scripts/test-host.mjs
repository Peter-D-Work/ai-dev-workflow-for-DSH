/**
 * Host smoke test. No dependencies: it drives index.js through the same HTTP
 * handler the plugin registers, with a stub ctx, a stub Linear/GitHub HTTP layer
 * and a throwaway DSH_HOME.
 *
 * Run: npm test  (or node scripts/test-host.mjs)
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// The bundle root is this script's parent directory, so the suite runs from any
// checkout instead of one hard-coded path.
const REPO = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '')
const HOME = await mkdtemp(join(tmpdir(), 'adw-smoke-'))
process.env.DSH_HOME = HOME
// Keep git reachable, but remove the GitHub CLI from PATH: the probe must fail
// fast and must be cached.
process.env.PATH = String(process.env.PATH ?? '')
  .split(delimiter)
  .filter((entry) => entry && !/GitHub CLI/i.test(entry))
  .join(delimiter)
process.env.ProgramFiles = 'C:\\__no_gh__'
process.env['ProgramFiles(x86)'] = 'C:\\__no_gh32__'
process.env.LOCALAPPDATA = 'C:\\__no_gh_local__'
delete process.env.GITHUB_TOKEN

/* ---------------------------------------------------------------- */
/* Stub Linear / GitHub HTTP                                         */
/* ---------------------------------------------------------------- */

const httpLog = []
// What the `teams` query answers; a test may empty it to check the guidance.
let teamsFixture = [{ id: 'team-1', key: 'PD', name: 'Personal' }]
const credentials = {}

// Mutable GitHub fixtures for the delivery tools (PR status / create / merge).
const githubFixtures = {
  pulls: [],
  checkRuns: () => [],
  combinedStatus: { state: 'success', statuses: [] },
  checkPolls: 0,
  mergeStatus: 200,
  mergePayload: { sha: 'merge-sha-1', merged: true, message: 'Pull Request successfully merged' },
  requests: [],
}

function linearNode(number, overrides = {}) {
  return {
    id: `issue-${number}`,
    identifier: `PD-${number}`,
    number,
    title: `Issue ${number}`,
    description: `# Issue ${number}\n\n- [x] done thing\n- [ ] pending thing\n\n## Acceptance Criteria\n- works`,
    priority: 2,
    priorityLabel: 'High',
    estimate: 3,
    url: `https://linear.app/x/issue/PD-${number}`,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-02T00:00:00.000Z',
    state: { name: 'Todo', type: 'unstarted', color: '#abc' },
    assignee: { name: 'peter', displayName: 'Peter' },
    team: { id: 'team-1', key: 'PD', name: 'Personal' },
    project: { id: 'proj-1', name: 'Project One' },
    labels: { nodes: [{ name: 'bundle', color: '#123' }] },
    ...overrides,
  }
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload
    },
    async text() {
      return JSON.stringify(payload)
    },
  }
}

globalThis.fetch = async (url, init) => {
  const text = String(url)
  const body = init && init.body ? String(init.body) : ''
  httpLog.push({ url: text, body })
  if (text.includes('api.linear.app')) {
    const query = (() => {
      try {
        return JSON.parse(body).query ?? ''
      } catch {
        return ''
      }
    })()
    if (query.includes('teams(first: 50)')) return jsonResponse({ data: { teams: { nodes: teamsFixture } } })
    if (query.includes('projectCreate')) {
      const input = JSON.parse(body).variables?.input ?? {}
      return jsonResponse({ data: { projectCreate: { success: true, project: {
        id: 'proj-new',
        name: input.name,
        description: input.description ?? '',
        progress: 0.1,
        state: 'planned',
        targetDate: null,
        url: 'https://linear.app/p/new',
        teams: { nodes: [{ id: 'team-1', key: 'PD', name: 'Personal' }] },
      } } } })
    }
    if (query.includes('viewer {')) return jsonResponse({ data: { viewer: { id: 'u1', name: 'Peter', email: 'p@x' } } })
    if (query.includes('projects(first:') || query.includes('Projects')) {
      return jsonResponse({ data: { projects: { nodes: [{ id: 'proj-1', name: 'Project One', progress: 0.5, state: 'planned', targetDate: null, url: 'https://linear.app/p', teams: { nodes: [{ id: 'team-1', key: 'PD', name: 'Personal' }] } }] } } })
    }
    if (query.includes('ProjectDetail') || query.includes('project(id:')) {
      return jsonResponse({ data: { project: { id: 'proj-1', name: 'Project One', description: 'd', progress: 0.5, state: 'planned', targetDate: null, url: 'https://linear.app/p', teams: { nodes: [{ id: 'team-1', key: 'PD', name: 'Personal' }] }, projectMilestones: { nodes: [] } } } })
    }
    if (query.includes('IssueByNumber')) {
      const nodes = [linearNode(136), linearNode(137), linearNode(138)]
      return jsonResponse({ data: { issues: { nodes: nodes.filter((node) => node.number === 137) } } })
    }
    if (query.includes('query Issues')) {
      // Honour the selection set: a list query no longer asks for the body.
      const nodes = [linearNode(136), linearNode(137), linearNode(138)].map((node) => {
        if (query.includes('description')) return node
        const { description, ...rest } = node
        return rest
      })
      return jsonResponse({ data: { issues: { nodes } } })
    }
    return jsonResponse({ data: {} })
  }
  if (text.includes('api.github.com')) {
    const url = new URL(text)
    const path = url.pathname
    const method = String(init?.method ?? 'GET').toUpperCase()
    let parsedBody = null
    try {
      parsedBody = body ? JSON.parse(body) : null
    } catch {
      parsedBody = null
    }
    githubFixtures.requests.push({ method, path: path + url.search, body: parsedBody })
    if (path.endsWith('/merge')) {
      return jsonResponse(githubFixtures.mergePayload, githubFixtures.mergeStatus)
    }
    if (path.endsWith('/pulls') && method === 'POST') {
      return jsonResponse({
        number: 78,
        html_url: 'https://github.com/Peter-D-Work/ai-dev-workflow-for-DSH/pull/78',
        title: parsedBody?.title ?? '',
        state: 'open',
        draft: Boolean(parsedBody?.draft),
        head: { ref: parsedBody?.head ?? '', sha: 'created-head-sha' },
        base: { ref: parsedBody?.base ?? '' },
        mergeable: true,
        mergeable_state: 'clean',
        user: { login: 'tester' },
        updated_at: '2026-12-24T00:00:00Z',
      }, 201)
    }
    if (path.endsWith('/pulls') && method === 'GET') return jsonResponse(githubFixtures.pulls)
    if (path.includes('/check-runs')) {
      githubFixtures.checkPolls += 1
      const runs = githubFixtures.checkRuns(githubFixtures.checkPolls)
      return jsonResponse({ total_count: runs.length, check_runs: runs })
    }
    if (path.endsWith('/status')) return jsonResponse(githubFixtures.combinedStatus)
    if (/\/repos\/[^/]+\/[^/]+$/.test(path)) {
      return jsonResponse({ full_name: 'Peter-D-Work/ai-dev-workflow-for-DSH', default_branch: 'master', private: false, open_issues_count: 0, html_url: 'https://github.com/Peter-D-Work/ai-dev-workflow-for-DSH' })
    }
    return jsonResponse({ message: 'not found' }, 404)
  }
  return jsonResponse({ message: 'not found' }, 404)
}

/* ---------------------------------------------------------------- */
/* Stub ctx                                                          */
/* ---------------------------------------------------------------- */

const workspace = { id: 'w1', path: REPO, sessionIds: ['s-arch', 's-bld', 's-std', 's-plan', 's-old', 's-sub-bld', 's-sub-rev'] }
const sessions = new Map([
  ['s-arch', { id: 's-arch', header: { cwd: REPO, title: 'Architect' }, preset: 'architect' }],
  ['s-bld', { id: 's-bld', header: { cwd: REPO, title: 'Builder' }, preset: 'builder' }],
  ['s-std', { id: 's-std', header: { cwd: REPO, title: 'Standard' }, preset: 'standard' }],
  ['s-plan', { id: 's-plan', header: { cwd: REPO, title: 'Planner' }, preset: 'planner' }],
  ['s-old', { id: 's-old', header: { cwd: REPO, title: 'Legacy Planner' }, preset: 'planner' }],
  ['s-sub-bld', { id: 's-sub-bld', header: { cwd: REPO, title: 'Builder subagent', parentSession: 's-arch' }, preset: 'builder' }],
  ['s-sub-rev', { id: 's-sub-rev', header: { cwd: REPO, title: 'Reviewer subagent', parentSession: 's-arch' }, preset: 'reviewer' }],
])

let handler = null
const tools = new Map()

const ctx = {
  effect(fn) {
    const dispose = fn()
    return typeof dispose === 'function' ? dispose : () => {}
  },
  webServer: {
    register(entry) {
      handler = entry.handler
      return () => {}
    },
  },
  tools: {
    register(tool) {
      tools.set(tool.name, tool)
      return () => {}
    },
  },
  credentials: {
    async resolve(name) {
      const value = credentials[name]
      return value ? { value, source: 'store' } : null
    },
    async describe(name) {
      const value = credentials[name]
      return value
        ? { configured: true, source: 'store', writable: true }
        : { configured: false, source: null, writable: true }
    },
    async set(name, value) {
      credentials[name] = value
    },
    async unset(name) {
      delete credentials[name]
    },
  },
  agentPresets: {
    presetForSession(session) {
      return session.preset
    },
  },
  workingDirectory: {
    get(session) {
      return session.header?.cwd ?? null
    },
  },
  workspaceRegistry: {
    list() {
      return [workspace]
    },
  },
  agents: {
    list() {
      return [...sessions.values()].map((session) => ({ session }))
    },
    get(id) {
      const session = sessions.get(String(id))
      return session ? { session } : null
    },
    turnBoundaryOf() {
      return { lastTurn: 3 }
    },
  },
  logger: { info() {} },
}

const legacyKey = createHash('sha256')
  .update(REPO.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase())
  .digest('hex')
  .slice(0, 24)
const legacyStateDir = join(HOME, 'ai-dev-workflow', 'workspaces')
await mkdir(legacyStateDir, { recursive: true })
await writeFile(join(legacyStateDir, `${legacyKey}.json`), JSON.stringify({
  version: 2,
  settings: {
    linearTeamKey: 'PD',
    linearProjectId: 'proj-1',
    linearProjectName: 'Project One',
    linearProjectLocked: true,
  },
  sessions: {},
  builders: {},
  pendingBuilders: [],
  brainstorm: {
    's-old': {
      nodes: [
        { id: 'old-1', label: '旧节点一', summary: 'legacy one', kind: 'decision', status: 'decided', priority: 'now', tags: ['legacy', 'map'], turn: 2 },
        { id: 'old-2', label: '旧节点二', summary: 'legacy two', kind: 'requirement', status: 'open', priority: null, tags: [], turn: 3 },
      ],
      edges: [{ from: 'old-1', to: 'old-2', kind: 'relates' }],
      revision: 7,
      updatedAt: 1760000000000,
    },
  },
  updatedAt: 1760000000000,
  workspace: REPO,
  legacyExtra: { keep: true },
}, null, 2), 'utf8')

const mod = await import(pathToFileURL(join(REPO, 'index.js')).href)
mod.apply(ctx)

/* ---------------------------------------------------------------- */
/* HTTP helpers                                                      */
/* ---------------------------------------------------------------- */

function call(path, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body)
    const req = {
      method,
      url: `/workflow/api${path}`,
      async *[Symbol.asyncIterator]() {
        if (payload) yield Buffer.from(payload)
      },
    }
    const chunks = []
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(key, value) {
        this.headers[key] = value
      },
      end(value) {
        if (value) chunks.push(Buffer.from(value))
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try {
          json = text ? JSON.parse(text) : null
        } catch {
          json = null
        }
        resolve({ status: this.statusCode, json, text })
      },
    }
    Promise.resolve(handler(req, res)).catch(reject)
  })
}

const results = []
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail })
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail && !condition ? `  -> ${detail}` : ''}`)
}

const stateDir = join(HOME, 'ai-dev-workflow', 'workspaces')

async function stateSnapshot() {
  const { readdir } = await import('node:fs/promises')
  let names = []
  try {
    names = await readdir(stateDir)
  } catch {
    return { files: [], text: '' }
  }
  const parts = []
  for (const name of names.sort()) {
    const file = join(stateDir, name)
    const info = await stat(file)
    parts.push(`${name}:${info.mtimeMs}:${await readFile(file, 'utf8')}`)
  }
  return { files: names, text: parts.join('|') }
}

/* ---------------------------------------------------------------- */
/* P0-1  a read must not rewrite the state file                      */
/* ---------------------------------------------------------------- */

const bind1 = await call('/roles?sessionId=s-std')
check('GET /roles binds the canonical architect', bind1.json?.architect === 's-arch', JSON.stringify(bind1.json))
const afterBind = await stateSnapshot()
check('first /roles creates the state file', afterBind.files.length === 1, JSON.stringify(afterBind.files))

await new Promise((resolve) => setTimeout(resolve, 15))
const readOnly1 = await call('/roles?sessionId=s-std')
await new Promise((resolve) => setTimeout(resolve, 15))
const readOnly2 = await call('/panel?sessionId=s-std')
const readOnly3 = await call('/session?sessionId=s-std')
const afterReads = await stateSnapshot()
check('GET /roles + /panel + /session do not rewrite state', afterReads.text === afterBind.text, 'state changed on a read-only request')
check('read endpoints still answer', readOnly1.json?.architect === 's-arch' && readOnly3.json?.role === null)

/* ---------------------------------------------------------------- */
/* P0-2  a negative GitHub probe is cached                           */
/* ---------------------------------------------------------------- */

const statusA = (await call('/panel?sessionId=s-std')).json?.providers?.github
check('GitHub reports not configured without a token or gh', statusA && statusA.configured === false, JSON.stringify(statusA))
// Change the credential behind the cache's back: a cached negative answer must
// still win until its TTL expires.
credentials.GITHUB_TOKEN = 'ghp_injected'
const statusB = (await call('/panel?sessionId=s-std')).json?.providers?.github
check('negative GitHub answer is cached', statusB && statusB.configured === false, JSON.stringify(statusB))

/* ---------------------------------------------------------------- */
/* Linear binding: P0-4 detail cache, P0-5 list/detail fields         */
/* ---------------------------------------------------------------- */

credentials.LINEAR_API_KEY = 'lin_api_smoke'
const bindBuilder = await call('/builder/bind', { method: 'POST', body: { sessionId: 's-bld', issueId: 'PD-137' } })
check('POST /builder/bind records the binding', bindBuilder.json?.ok === true, JSON.stringify(bindBuilder.json))

const before = httpLog.length
const panel1 = await call('/panel?sessionId=s-bld')
const afterFirst = httpLog.length
const panel2 = await call('/panel?sessionId=s-bld')
const afterSecond = httpLog.length

check('builder panel returns the bound issue', panel1.json?.issue?.identifier === 'PD-137', JSON.stringify(panel1.json?.issue?.identifier))
check('first builder panel queries Linear', afterFirst - before === 3, `linear calls: ${afterFirst - before}`)
check('second builder panel is served from cache', afterSecond === afterFirst, `extra calls: ${afterSecond - afterFirst}`)
check('builder panel keeps acceptance criteria', typeof panel1.json?.issue?.description === 'string' && panel1.json.issue.description.includes('Acceptance Criteria'))

const detailQueries = httpLog.slice(before, afterFirst).map((entry) => {
  try {
    return JSON.parse(entry.body).query
  } catch {
    return ''
  }
})
const byNumber = detailQueries.find((query) => query.includes('IssueByNumber')) ?? ''
const listQuery = detailQueries.find((query) => query.includes('query Issues')) ?? ''
check('detail query selects the description', byNumber.includes('description'))
check('list query omits the description', listQuery.length > 0 && !listQuery.includes('description'), listQuery.slice(0, 120))

const neighbor = panel1.json?.previous ?? panel1.json?.next
check('neighbours survive the lighter list query', Boolean(neighbor && neighbor.identifier && neighbor.title), JSON.stringify(panel1.json?.previous))
check('neighbour has no description payload', neighbor ? neighbor.description === '' : false, JSON.stringify(neighbor?.description))

/* ---------------------------------------------------------------- */
/* Architect panel: git facts + Linear overview                      */
/* ---------------------------------------------------------------- */

const archCallsBefore = httpLog.length
const arch = await call('/panel?sessionId=s-arch')
if (!arch.json?.git) console.log('DEBUG architect panel:', arch.status, arch.text.slice(0, 400))
const archCallsAfterFirst = httpLog.length
check('architect panel returns git facts', arch.json?.git?.isRepo === true && typeof arch.json?.git?.branch === 'string', JSON.stringify(arch.json?.git))
check('architect panel omits the ASCII graph', arch.json?.git?.graph === '', JSON.stringify(arch.json?.git?.graph?.slice(0, 40)))
check('architect panel returns the Linear overview', arch.json?.linear?.configured === true, JSON.stringify(arch.json?.linear?.error))
check('architect panel returns projects', Array.isArray(arch.json?.linear?.projects) && arch.json.linear.projects.length > 0)
const archSecond = await call('/panel?sessionId=s-arch')
check('architect panel second poll adds no Linear calls', httpLog.length === archCallsAfterFirst, `extra: ${httpLog.length - archCallsAfterFirst} (first poll added ${archCallsAfterFirst - archCallsBefore})`)
check('architect project survives the cache', archSecond.json?.linear?.project?.id === arch.json?.linear?.project?.id)

/* ---------------------------------------------------------------- */
/* Credential writes drop cached answers                             */
/* ---------------------------------------------------------------- */

const beforeToken = (await call('/settings?sessionId=s-std')).json?.credentials?.github
await call('/credentials', { method: 'POST', body: { provider: 'github', token: 'ghp_realtoken' } })
const afterToken = (await call('/settings?sessionId=s-std')).json?.credentials?.github
check('saving a GitHub token is visible immediately', afterToken?.configured === true && afterToken.source === 'store', `${JSON.stringify(beforeToken)} -> ${JSON.stringify(afterToken)}`)

/* ---------------------------------------------------------------- */
/* Every mutating path must still reach the disk                     */
/* ---------------------------------------------------------------- */

async function stateText() {
  return (await stateSnapshot()).text
}

// stateSnapshot prefixes each file with "name:mtime:"; the suite keeps one file.
async function stateJson() {
  const text = await stateText()
  const start = text.indexOf('{')
  return start < 0 ? null : JSON.parse(text.slice(start))
}

const settingsWrite = await call('/settings', { method: 'POST', body: { sessionId: 's-std', linearTeamKey: 'PD' } })
check('POST /settings answers with the saved settings', settingsWrite.json?.settings?.linearTeamKey === 'PD', JSON.stringify(settingsWrite.json))
check('POST /settings persists', (await stateText()).includes('"linearTeamKey": "PD"'))

await call('/builder/prepare', { method: 'POST', body: { sessionId: 's-std', issueId: 'PD-140' } })
check('POST /builder/prepare persists the pending handoff', (await stateText()).includes('PD-140'))

const projectWrite = await call('/linear/project', { method: 'POST', body: { sessionId: 's-std', projectId: 'proj-1' } })
const afterProject = await stateText()
check('POST /linear/project locks the project', projectWrite.json?.settings?.linearProjectLocked === true, JSON.stringify(projectWrite.json?.error ?? projectWrite.json?.settings))
check('project lock persists', afterProject.includes('"linearProjectLocked": true') && afterProject.includes('proj-1'))

/* ---------------------------------------------------------------- */
/* Project creation must resolve a team itself                       */
/* ---------------------------------------------------------------- */

// Linear's projectCreate requires teamIds. With no team chosen the tool used to
// omit the field and let Linear answer 400, so creating a project from a fresh
// workspace could never work.
await call('/settings', { method: 'POST', body: { sessionId: 's-std', linearTeamKey: '' } })
const teamlessCreate = await call('/linear/project/create', { method: 'POST', body: { sessionId: 's-std', name: 'Teamless Project' } })
check(
  'project create falls back to the only visible team',
  teamlessCreate.status === 200 && teamlessCreate.json?.project?.id === 'proj-new',
  JSON.stringify(teamlessCreate.json?.error ?? teamlessCreate.json?.project),
)
const createInput = httpLog
  .map((entry) => {
    try {
      return JSON.parse(entry.body)
    } catch {
      return null
    }
  })
  .filter(Boolean)
  .filter((payload) => String(payload.query).includes('projectCreate'))
  .pop()
check(
  'project create always sends teamIds',
  Boolean(createInput) && Array.isArray(createInput.variables?.input?.teamIds) && createInput.variables.input.teamIds[0] === 'team-1',
  JSON.stringify(createInput?.variables?.input),
)

// Creating the project above recorded its team, so clear the choice again to
// exercise the "no team, none visible" path.
await call('/settings', { method: 'POST', body: { sessionId: 's-std', linearTeamKey: '' } })
teamsFixture = []
await call('/credentials', { method: 'POST', body: { provider: 'linear', token: 'lin_api_smoke' } })
const noTeam = await call('/linear/project/create', { method: 'POST', body: { sessionId: 's-std', name: 'No Team' } })
check(
  'project create explains a missing team instead of echoing Linear',
  noTeam.status === 400 && noTeam.json?.error?.code === 'linear-team-required',
  JSON.stringify(noTeam.json),
)

teamsFixture = [{ id: 'team-1', key: 'PD', name: 'Personal' }]
await call('/credentials', { method: 'POST', body: { provider: 'linear', token: 'lin_api_smoke' } })
await call('/settings', { method: 'POST', body: { sessionId: 's-std', linearTeamKey: 'PD' } })

const brainstorm = tools.get('workflow_brainstorm')
const plannerExec = { agent: { session: sessions.get('s-plan') } }
await brainstorm.execute({ nodes: [{ label: 'Smoke node', summary: 'one', kind: 'idea', status: 'open' }, { label: 'Second node', summary: 'two', kind: 'question', status: 'open' }], edges: [{ from: 'Smoke node', to: 'Second node', kind: 'relates' }] }, plannerExec)
const afterUpsert = await stateText()
check('workflow_brainstorm persists nodes and edges', afterUpsert.includes('Smoke node') && afterUpsert.includes('"kind": "relates"'), afterUpsert.slice(0, 200))

await brainstorm.execute({ op: 'drop', ids: ['Second node'] }, plannerExec)
const afterDropState = await stateJson()
const droppedMap = afterDropState.brainstorm?.['s-plan']
check(
  'workflow_brainstorm persists a drop',
  droppedMap?.nodes?.length === 1 && droppedMap.nodes[0].label === 'Smoke node',
  JSON.stringify(droppedMap?.nodes),
)
check(
  'the previous map revision is snapshotted',
  afterDropState.brainstormHistory?.['s-plan']?.nodes?.length === 2,
  JSON.stringify(afterDropState.brainstormHistory?.['s-plan']?.nodes?.length),
)

const brainstormRead = await call('/brainstorm?sessionId=s-plan')
check('GET /brainstorm returns the map', brainstormRead.json?.nodes?.length === 1, JSON.stringify(brainstormRead.json?.nodes?.length))
check('GET /brainstorm reports the snapshot', brainstormRead.json?.hasSnapshot === true, JSON.stringify(brainstormRead.json?.hasSnapshot))

const restore = await call('/brainstorm/restore', { method: 'POST', body: { sessionId: 's-plan' } })
check(
  'POST /brainstorm/restore brings the previous map back',
  restore.json?.map?.nodes?.length === 2 && restore.json.map.nodes.some((node) => node.label === 'Second node'),
  JSON.stringify(restore.json?.error ?? restore.json?.map?.nodes?.length),
)
const restoredRead = await call('/brainstorm?sessionId=s-plan')
check(
  'the restored map survives a re-read and stays undoable',
  restoredRead.json?.nodes?.length === 2 && restoredRead.json?.hasSnapshot === true,
  JSON.stringify({ nodes: restoredRead.json?.nodes?.length, hasSnapshot: restoredRead.json?.hasSnapshot }),
)

/* ---------------------------------------------------------------- */
/* Upgrade compatibility: a v0.2.4 map must load and stay editable   */
/* ---------------------------------------------------------------- */

// The state file was seeded before the module loaded, in the exact shape the
// previous release wrote: no brainstormHistory, no new node fields.
const legacyRead = await call('/brainstorm?sessionId=s-old')
check(
  'a v0.2.4 map loads with every node and edge intact',
  legacyRead.json?.nodes?.length === 2
    && legacyRead.json?.edges?.length === 1
    && legacyRead.json?.revision === 7
    && legacyRead.json?.hasSnapshot === false,
  JSON.stringify({
    nodes: legacyRead.json?.nodes?.length,
    edges: legacyRead.json?.edges?.length,
    revision: legacyRead.json?.revision,
    hasSnapshot: legacyRead.json?.hasSnapshot,
  }),
)
const legacyNode = legacyRead.json?.nodes?.[0]
check(
  'the old node fields survive normalization',
  legacyNode?.priority === 'now'
    && legacyNode?.tags?.join(',') === 'legacy,map'
    && legacyNode?.turn === 2
    && legacyNode?.status === 'decided',
  JSON.stringify(legacyNode),
)

const legacyState = await stateJson()
check(
  'an old state file keeps unknown top-level fields',
  legacyState?.legacyExtra?.keep === true && legacyState?.version === 2,
  JSON.stringify({ version: legacyState?.version, legacyExtra: legacyState?.legacyExtra }),
)

await brainstorm.execute({
  nodes: [{ label: '旧节点三', summary: 'added after the upgrade', kind: 'idea', status: 'open', turn: 4 }],
  edges: [{ from: 'old-1', to: '旧节点三', kind: 'relates' }],
}, { agent: { session: sessions.get('s-old') } })
const legacyAfter = await stateJson()
const legacyMap = legacyAfter?.brainstorm?.['s-old']
const legacyHistory = legacyAfter?.brainstormHistory?.['s-old']
check(
  'the first write after the upgrade keeps the old nodes',
  legacyMap?.nodes?.length === 3
    && legacyMap.nodes.some((node) => node.label === '旧节点一')
    && legacyMap.edges?.length === 2,
  JSON.stringify({ nodes: legacyMap?.nodes?.length, edges: legacyMap?.edges?.length }),
)
check(
  'the first write snapshots the old map, not an empty one',
  legacyHistory?.nodes?.length === 2
    && legacyHistory.nodes.some((node) => node.label === '旧节点二'),
  JSON.stringify(legacyHistory?.nodes?.length),
)
check(
  'unknown fields survive a save',
  legacyAfter?.legacyExtra?.keep === true,
  JSON.stringify(legacyAfter?.legacyExtra),
)

const legacyRestore = await call('/brainstorm/restore', { method: 'POST', body: { sessionId: 's-old' } })
check(
  'restore on an upgraded map returns the v0.2.4 content',
  legacyRestore.json?.map?.nodes?.length === 2
    && legacyRestore.json.map.nodes.some((node) => node.label === '旧节点一')
    && legacyRestore.json.map.nodes.some((node) => node.label === '旧节点二'),
  JSON.stringify(legacyRestore.json?.map?.nodes?.map((node) => node.label)),
)

/* ---------------------------------------------------------------- */
/* Concurrency: parallel reads must not deadlock or interleave badly  */
/* ---------------------------------------------------------------- */

const parallel = await Promise.all([
  call('/panel?sessionId=s-arch'),
  call('/panel?sessionId=s-bld'),
  call('/panel?sessionId=s-std'),
  call('/brainstorm?sessionId=s-plan'),
  call('/roles?sessionId=s-std'),
])
check('parallel reads all succeed', parallel.every((response) => response.status === 200), parallel.map((response) => response.status).join(','))

/* ---------------------------------------------------------------- */
/* Tools still register and run                                      */
/* ---------------------------------------------------------------- */

check('workflow tools are registered', ['workflow_status', 'workflow_issue', 'workflow_git_tree'].every((name) => tools.has(name)), [...tools.keys()].join(','))
const gitTree = await tools.get('workflow_git_tree').execute({}, { agent: { session: sessions.get('s-arch') } })
const gitTreeValue = JSON.parse(gitTree)
check('workflow_git_tree still returns the ASCII graph', typeof gitTreeValue.graph === 'string' && gitTreeValue.graph.length > 0, typeof gitTreeValue.graph === 'string' ? gitTreeValue.graph.slice(0, 40) : 'missing graph')

const statusTool = await tools.get('workflow_status').execute({}, { agent: { session: sessions.get('s-arch') } })
check('workflow_status reports the role', JSON.parse(statusTool).role === 'architect')

const issueReads = () => httpLog.filter((entry) => {
  try {
    return JSON.parse(entry.body).query.includes('IssueByNumber')
  } catch {
    return false
  }
}).length
const issueReadsBefore = issueReads()
const issueTool = await tools.get('workflow_issue').execute({ identifier: 'PD-137' }, { agent: { session: sessions.get('s-bld') } })
check('workflow_issue still returns the issue body', JSON.parse(issueTool).issue?.description?.includes('Acceptance Criteria'))
check('workflow_issue re-reads the issue instead of serving the poll cache', issueReads() === issueReadsBefore + 1, `${issueReads() - issueReadsBefore} issue reads`)

/* ---------------------------------------------------------------- */
/* Architect proxy mode: claim, review record, PR status/merge        */
/* ---------------------------------------------------------------- */

check(
  'proxy delivery tools are registered',
  ['workflow_claim_issue', 'workflow_delivery_state', 'workflow_record_review', 'workflow_pr_status', 'workflow_pr_create', 'workflow_pr_merge'].every((name) => tools.has(name)),
  [...tools.keys()].join(','),
)

const subBuilderExec = { agent: { session: sessions.get('s-sub-bld') } }
const subReviewerExec = { agent: { session: sessions.get('s-sub-rev') } }
const architectExec = { agent: { session: sessions.get('s-arch') } }

const claim = JSON.parse(await tools.get('workflow_claim_issue').execute({ identifier: 'PD-138' }, subBuilderExec))
check('a Builder subagent can claim its issue', claim.bound === true && claim.issueId === 'PD-138', JSON.stringify(claim))
const claimedDelivery = JSON.parse(await tools.get('workflow_delivery_state').execute({ identifier: 'PD-138' }, architectExec))
check('the claimed issue is bound to the subagent session', claimedDelivery.builder?.sessionId === 's-sub-bld', JSON.stringify(claimedDelivery))

let roleBlocked = false
try {
  await tools.get('workflow_pr_merge').execute({ identifier: 'PD-138' }, subBuilderExec)
} catch {
  roleBlocked = true
}
check('Builder cannot merge a pull request', roleBlocked)
roleBlocked = false
try {
  await tools.get('workflow_claim_issue').execute({ identifier: 'PD-138' }, { agent: { session: sessions.get('s-plan') } })
} catch {
  roleBlocked = true
}
check('Planner cannot claim a Builder issue', roleBlocked)

const failedReview = JSON.parse(await tools.get('workflow_record_review').execute({ identifier: 'PD-138', status: 'FAIL', report: 'AC1 failed: missing test' }, subReviewerExec))
check('Reviewer records a FAIL verdict', failedReview.review?.status === 'FAIL' && failedReview.review?.round === 1, JSON.stringify(failedReview))
const deliveryForBuilder = JSON.parse(await tools.get('workflow_delivery_state').execute({ identifier: 'PD-138' }, subBuilderExec))
check('Builder reads the recorded failure', deliveryForBuilder.review?.status === 'FAIL' && deliveryForBuilder.review.report.includes('AC1 failed'), JSON.stringify(deliveryForBuilder))
const passedReview = JSON.parse(await tools.get('workflow_record_review').execute({ identifier: 'PD-138', status: 'PASS', report: 'All criteria pass' }, subReviewerExec))
check('a fresh round increments the review round', passedReview.review?.round === 2 && passedReview.review?.status === 'PASS', JSON.stringify(passedReview))

const reviewContext = JSON.parse(await tools.get('workflow_review_context').execute({ identifier: 'PD-137' }, subReviewerExec))
check(
  'review context includes committed branch diff metadata',
  typeof reviewContext.git?.branch === 'string' && reviewContext.git.committed && typeof reviewContext.git.committed.base === 'string',
  JSON.stringify({ branch: reviewContext.git?.branch, committed: reviewContext.git?.committed?.base }),
)

const pullFixture = {
  number: 77,
  html_url: 'https://github.com/Peter-D-Work/ai-dev-workflow-for-DSH/pull/77',
  title: 'PD-138 proxy delivery',
  state: 'open',
  draft: false,
  head: { ref: 'main', sha: 'deadbeef' },
  base: { ref: 'master' },
  mergeable: true,
  mergeable_state: 'clean',
  user: { login: 'tester' },
  updated_at: '2026-12-24T00:00:00Z',
}
const passedCheck = [{ name: 'test', status: 'completed', conclusion: 'success', html_url: 'https://github.com/checks/1' }]
githubFixtures.mergeStatus = 200
githubFixtures.mergePayload = { sha: 'merge-sha-1', merged: true, message: 'Pull Request successfully merged' }
githubFixtures.pulls = [pullFixture]
githubFixtures.checkRuns = () => passedCheck
githubFixtures.combinedStatus = { state: 'success', statuses: [] }

const prStatus = JSON.parse(await tools.get('workflow_pr_status').execute({ identifier: 'PD-138' }, architectExec))
check('PR status finds the open pull request', prStatus.configured === true && prStatus.pr?.number === 77, JSON.stringify(prStatus))
check('CI check-runs are summarised as success', prStatus.ci?.state === 'success' && prStatus.ci.passed === 1 && prStatus.ci.total === 1, JSON.stringify(prStatus.ci))

const existingPr = JSON.parse(await tools.get('workflow_pr_create').execute({ identifier: 'PD-138', title: 'PD-138 proxy delivery' }, subBuilderExec))
check('PR create reuses an already-open pull request', existingPr.created === false && existingPr.pr?.number === 77, JSON.stringify(existingPr))

githubFixtures.pulls = []
const createdPr = JSON.parse(await tools.get('workflow_pr_create').execute({ identifier: 'PD-138', title: 'PD-138 proxy delivery', body: 'Proxy delivery for PD-138' }, subBuilderExec))
check(
  'PR create sends head and base when missing',
  createdPr.created === true && createdPr.pr?.number === 78 && createdPr.pr?.base === 'master' && createdPr.pr?.head === 'main',
  JSON.stringify(createdPr),
)

githubFixtures.pulls = [pullFixture]
const mergeCallsBefore = githubFixtures.requests.filter((entry) => entry.path.endsWith('/merge')).length
const merged = JSON.parse(await tools.get('workflow_pr_merge').execute({ identifier: 'PD-138', timeoutMs: 2000, pollMs: 50 }, architectExec))
check('CI wait then merge succeeds', merged.merged === true && merged.reason === 'merged' && merged.pr?.number === 77 && merged.merge?.sha === 'merge-sha-1', JSON.stringify(merged))
check(
  'the merge request uses squash by default',
  githubFixtures.requests.filter((entry) => entry.path.endsWith('/merge')).length === mergeCallsBefore + 1
    && githubFixtures.requests.filter((entry) => entry.path.endsWith('/merge')).pop()?.body?.merge_method === 'squash',
  JSON.stringify(githubFixtures.requests.filter((entry) => entry.path.endsWith('/merge')).pop()),
)

githubFixtures.checkPolls = 0
githubFixtures.checkRuns = (poll) => (poll < 2 ? [{ name: 'test', status: 'in_progress', conclusion: null }] : passedCheck)
const waited = JSON.parse(await tools.get('workflow_pr_merge').execute({ identifier: 'PD-138', timeoutMs: 2000, pollMs: 50 }, architectExec))
check('merge waits for pending CI to pass', waited.merged === true && githubFixtures.checkPolls >= 2, JSON.stringify({ merged: waited.merged, polls: githubFixtures.checkPolls }))

githubFixtures.checkRuns = () => [{ name: 'test', status: 'completed', conclusion: 'failure' }]
const mergeCallsBeforeFail = githubFixtures.requests.filter((entry) => entry.path.endsWith('/merge')).length
const failedMerge = JSON.parse(await tools.get('workflow_pr_merge').execute({ identifier: 'PD-138', timeoutMs: 1000, pollMs: 50 }, architectExec))
check('failing CI is never merged', failedMerge.merged === false && failedMerge.reason === 'ci-failed' && githubFixtures.requests.filter((entry) => entry.path.endsWith('/merge')).length === mergeCallsBeforeFail, JSON.stringify(failedMerge))

githubFixtures.checkRuns = () => [{ name: 'test', status: 'in_progress', conclusion: null }]
const timedOut = JSON.parse(await tools.get('workflow_pr_merge').execute({ identifier: 'PD-138', timeoutMs: 600, pollMs: 100 }, architectExec))
check('pending CI times out instead of merging', timedOut.merged === false && timedOut.reason === 'timeout', JSON.stringify(timedOut))

githubFixtures.pulls = []
const noPr = JSON.parse(await tools.get('workflow_pr_merge').execute({ identifier: 'PD-138', timeoutMs: 600, pollMs: 100 }, architectExec))
check('a project without an open PR is a no-op for merge', noPr.merged === false && noPr.reason === 'no-open-pr', JSON.stringify(noPr))

// Static preset contract: Architect may spawn builder/reviewer; the exact
// dispatch prompts and tool names are present.
const patchText = await readFile(join(REPO, 'cordis.patch.yml'), 'utf8')
const architectSection = patchText.slice(patchText.indexOf('id: preset-workflow-architect'), patchText.indexOf('id: preset-workflow-builder'))
const builderSection = patchText.slice(patchText.indexOf('id: preset-workflow-builder'), patchText.indexOf('id: preset-workflow-reviewer'))
const reviewerSection = patchText.slice(patchText.indexOf('id: preset-workflow-reviewer'), patchText.indexOf('id: preset-workflow-viewer'))
check('Architect subagent allowlist includes builder and reviewer', /allowedAgentPresets:[\s\S]*?- builder[\s\S]*?- reviewer/.test(architectSection))
check('Architect prompt defines managed delivery with exact prompts', architectSection.includes('执行（ISSUE-ID）') && architectSection.includes('验收（ISSUE-ID）') && architectSection.includes('workflow_pr_merge'))
check('Builder prompt handles dispatched execution and auto push', builderSection.includes('执行（ISSUE-ID）') && builderSection.includes('git push -u origin HEAD') && builderSection.includes('workflow_claim_issue'))
check('Reviewer prompt handles acceptance and records the verdict', reviewerSection.includes('验收（ISSUE-ID）') && reviewerSection.includes('workflow_record_review'))

/* ---------------------------------------------------------------- */
/* Invalid input stays a clean error                                 */
/* ---------------------------------------------------------------- */

const badIssue = await call('/builder/bind', { method: 'POST', body: { sessionId: 's-std', issueId: 'nope' } })
check('bad issue identifier is rejected', badIssue.status === 400 && badIssue.json?.error?.code === 'invalid-identifier', JSON.stringify(badIssue.json))
const noSession = await call('/panel?sessionId=missing')
check('unknown session degrades instead of throwing', noSession.status === 200 && noSession.json?.kind === 'none', JSON.stringify(noSession.json))

/* ---------------------------------------------------------------- */

const failed = results.filter((entry) => !entry.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
console.log(`http calls: ${httpLog.length}, state files: ${(await stateSnapshot()).files.length}`)
await rm(HOME, { recursive: true, force: true })
process.exit(failed.length === 0 ? 0 : 1)
