/**
 * AI Dev Workflow — Host half.
 *
 * One place owns:
 *  - the durable per-workspace workflow state (canonical Planner/Architect,
 *    issue-scoped Builder bindings, pending builder handoffs);
 *  - the Linear and Git adapters used by the side panels;
 *  - the model-facing workflow_* tools;
 *  - the small JSON API the Client half reads (`/workflow/api/...`).
 *
 * The module deliberately imports only Node built-ins so a profile-installed
 * bundle needs no dependencies.
 */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const API_PREFIX = '/workflow/api'
const STATE_VERSION = 2
const PLUGIN_VERSION = '0.2.7-dev'
const LINEAR_ENDPOINT = 'https://api.linear.app/graphql'
const ROLES = new Set(['planner', 'architect', 'builder', 'reviewer', 'viewer'])
const ROLE_LABEL = {
  planner: 'Planner',
  architect: 'Architect',
  builder: 'Builder',
  reviewer: 'Reviewer',
  viewer: 'Repo viewer',
}
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const STATE_ROOT = join(DSH_HOME, 'ai-dev-workflow', 'workspaces')
const WORKSPACE_STORE = join(DSH_HOME, 'storages', 'workspace.json')

export const inject = ['agents', 'agentPresets', 'tools', 'webServer', 'workingDirectory', 'workspaceRegistry', 'credentials']

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

class WorkflowError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'WorkflowError'
    this.status = status
    this.code = code
  }
}

function nowIso() {
  return new Date().toISOString()
}

function normalizePath(value) {
  return String(value ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function workspaceKey(path) {
  return createHash('sha256').update(normalizePath(path)).digest('hex').slice(0, 24)
}

/* ------------------------------------------------------------------ */
/* Feature map (Planner brainstorm)                                    */
/* ------------------------------------------------------------------ */

const BRAINSTORM_KINDS = new Set(['idea', 'decision', 'requirement', 'constraint', 'question', 'out-of-scope'])
const BRAINSTORM_STATUSES = new Set(['open', 'decided', 'parked', 'rejected'])
const BRAINSTORM_PRIORITIES = new Set(['now', 'next', 'later'])
const BRAINSTORM_EDGE_KINDS = new Set(['relates', 'blocks', 'derives', 'contradicts'])
const BRAINSTORM_MAX_NODES = 240

function emptyBrainstorm() {
  return { nodes: [], edges: [], revision: 0, updatedAt: 0 }
}

function brainstormSlug(value, fallback) {
  const slug = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || fallback
}

function normalizeBrainstormNode(raw, fallbackTurn = null) {
  if (!raw || typeof raw !== 'object') return null
  const label = String(raw.label ?? raw.title ?? '').trim().slice(0, 120)
  if (!label) return null
  const turn = Number.isSafeInteger(raw.turn) && raw.turn >= 0 ? raw.turn : fallbackTurn
  return {
    id: String(raw.id ?? '').trim().slice(0, 64) || brainstormSlug(label, 'node'),
    label,
    summary: String(raw.summary ?? raw.note ?? '').trim().slice(0, 800),
    kind: BRAINSTORM_KINDS.has(raw.kind) ? raw.kind : 'idea',
    status: BRAINSTORM_STATUSES.has(raw.status) ? raw.status : 'open',
    priority: BRAINSTORM_PRIORITIES.has(raw.priority) ? raw.priority : null,
    tags: Array.isArray(raw.tags)
      ? [...new Set(raw.tags.map((tag) => String(tag).trim()).filter(Boolean))].slice(0, 8)
      : [],
    turn: turn ?? null,
  }
}

function normalizeBrainstormEdges(raw, nodeIds) {
  const edges = []
  const seen = new Set()
  for (const edge of Array.isArray(raw) ? raw : []) {
    let from = ''
    let to = ''
    let kind = 'relates'
    if (Array.isArray(edge)) {
      from = String(edge[0] ?? '').trim()
      to = String(edge[1] ?? '').trim()
      if (edge[2]) kind = String(edge[2]).trim()
    } else if (edge && typeof edge === 'object') {
      from = String(edge.from ?? edge.source ?? '').trim()
      to = String(edge.to ?? edge.target ?? '').trim()
      if (edge.kind) kind = String(edge.kind).trim()
    }
    if (!from || !to || from === to) continue
    if (!nodeIds.has(from) || !nodeIds.has(to)) continue
    const normalizedKind = BRAINSTORM_EDGE_KINDS.has(kind) ? kind : 'relates'
    const key = `${[from, to].sort().join('|')}|${normalizedKind}`
    if (seen.has(key)) continue
    seen.add(key)
    edges.push({ from, to, kind: normalizedKind })
  }
  return edges
}

function normalizeBrainstorm(raw) {
  const out = emptyBrainstorm()
  if (!raw || typeof raw !== 'object') return out
  const ids = new Set()
  for (const node of Array.isArray(raw.nodes) ? raw.nodes : []) {
    const normalized = normalizeBrainstormNode(node)
    if (!normalized || ids.has(normalized.id)) continue
    ids.add(normalized.id)
    out.nodes.push(normalized)
  }
  out.edges = normalizeBrainstormEdges(raw.edges, ids)
  out.revision = Number.isFinite(raw.revision) ? raw.revision : 0
  out.updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
  return out
}

function ensureBrainstorm(state, sessionId) {
  if (!state.brainstorm[sessionId]) state.brainstorm[sessionId] = emptyBrainstorm()
  return state.brainstorm[sessionId]
}

function brainstormFind(map, ref) {
  const wanted = String(ref ?? '').trim().toLowerCase()
  if (!wanted) return null
  return map.nodes.find((node) => node.id.toLowerCase() === wanted)
    ?? map.nodes.find((node) => node.label.toLowerCase() === wanted)
    ?? null
}

function brainstormUpsert(map, rawNodes, turn) {
  const touched = []
  for (const raw of Array.isArray(rawNodes) ? rawNodes : []) {
    if (!raw || typeof raw !== 'object') continue
    const candidate = normalizeBrainstormNode(raw, turn)
    if (!candidate) continue
    const existing = brainstormFind(map, raw.id)
      ?? map.nodes.find((node) => node.label.toLowerCase() === candidate.label.toLowerCase())
    if (existing) {
      existing.label = candidate.label
      if (candidate.summary) existing.summary = candidate.summary
      if (raw.kind) existing.kind = candidate.kind
      if (raw.status) existing.status = candidate.status
      if (raw.priority !== undefined) existing.priority = candidate.priority
      if (candidate.tags.length > 0) existing.tags = [...new Set([...existing.tags, ...candidate.tags])].slice(0, 8)
      if (existing.turn == null && turn != null) existing.turn = turn
      touched.push(existing.id)
      continue
    }
    if (map.nodes.length >= BRAINSTORM_MAX_NODES) break
    const base = candidate.id || brainstormSlug(candidate.label, 'node')
    let id = base
    let suffix = 2
    while (map.nodes.some((node) => node.id === id)) id = `${base}-${suffix++}`
    const node = { ...candidate, id, turn: candidate.turn ?? turn ?? null }
    map.nodes.push(node)
    touched.push(node.id)
  }
  return touched
}

function brainstormLink(map, rawEdges) {
  const ids = new Set(map.nodes.map((node) => node.id))
  const converted = []
  for (const edge of Array.isArray(rawEdges) ? rawEdges : []) {
    let from = ''
    let to = ''
    let kind = 'relates'
    if (Array.isArray(edge)) {
      from = String(edge[0] ?? '')
      to = String(edge[1] ?? '')
      if (edge[2]) kind = String(edge[2])
    } else if (edge && typeof edge === 'object') {
      from = String(edge.from ?? edge.source ?? '')
      to = String(edge.to ?? edge.target ?? '')
      if (edge.kind) kind = String(edge.kind)
    }
    const fromNode = brainstormFind(map, from)
    const toNode = brainstormFind(map, to)
    if (!fromNode || !toNode || fromNode.id === toNode.id) continue
    converted.push({ from: fromNode.id, to: toNode.id, kind })
  }
  map.edges = normalizeBrainstormEdges([...map.edges, ...converted], ids)
  return converted.length
}

function brainstormDrop(map, refs) {
  const removed = new Set()
  for (const ref of Array.isArray(refs) ? refs : []) {
    const node = brainstormFind(map, ref)
    if (node) removed.add(node.id)
  }
  if (removed.size === 0) return 0
  map.nodes = map.nodes.filter((node) => !removed.has(node.id))
  const ids = new Set(map.nodes.map((node) => node.id))
  map.edges = map.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to))
  return removed.size
}

function applyBrainstormOperation(state, sessionId, args, turn) {
  const op = String(args?.op ?? 'upsert')
  const current = state.brainstorm[sessionId]
  if (current && Array.isArray(current.nodes) && current.nodes.length > 0) {
    // Keep one previous revision so an accidental reset or a bad merge can be
    // undone from the Planner panel. The snapshot is additive state: the node
    // and edge shape written by earlier versions is untouched.
    state.brainstormHistory = state.brainstormHistory || {}
    state.brainstormHistory[sessionId] = JSON.parse(JSON.stringify(current))
  }
  if (op === 'reset') {
    state.brainstorm[sessionId] = { ...emptyBrainstorm(), revision: 1, updatedAt: Date.now() }
    return { op, revision: 1, nodes: 0, edges: 0, touched: [], linked: 0, removed: 'all' }
  }
  const map = ensureBrainstorm(state, sessionId)
  let touched = []
  let linked = 0
  let removed = 0
  if (op === 'upsert' || op === 'link') {
    touched = brainstormUpsert(map, args?.nodes, turn)
    linked = brainstormLink(map, args?.edges)
  } else if (op === 'drop') {
    const refs = Array.isArray(args?.ids) ? args.ids : (Array.isArray(args?.nodes) ? args.nodes : [])
    removed = brainstormDrop(map, refs)
  } else {
    throw new WorkflowError(400, 'bad-brainstorm-op', 'op must be upsert, link, drop or reset.')
  }
  map.revision += 1
  map.updatedAt = Date.now()
  return {
    op,
    revision: map.revision,
    nodes: map.nodes.length,
    edges: map.edges.length,
    touched,
    linked,
    removed,
  }
}

function defaultState() {
  return {
    version: STATE_VERSION,
    settings: {
      linearTeamKey: '',
      linearProjectId: '',
      linearProjectName: '',
      linearProjectLocked: false,
    },
    sessions: {},
    builders: {},
    pendingBuilders: [],
    brainstorm: {},
    brainstormHistory: {},
    deliveries: {},
    updatedAt: 0,
  }
}

function normalizeState(raw) {
  const base = defaultState()
  if (!raw || typeof raw !== 'object') return base
  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {}
  const brainstorm = {}
  if (raw.brainstorm && typeof raw.brainstorm === 'object') {
    for (const [sessionId, value] of Object.entries(raw.brainstorm)) {
      if (!sessionId) continue
      brainstorm[sessionId] = normalizeBrainstorm(value)
    }
  }
  const brainstormHistory = {}
  if (raw.brainstormHistory && typeof raw.brainstormHistory === 'object') {
    for (const [sessionId, value] of Object.entries(raw.brainstormHistory)) {
      if (!sessionId) continue
      brainstormHistory[sessionId] = normalizeBrainstorm(value)
    }
  }
  const deliveries = {}
  if (raw.deliveries && typeof raw.deliveries === 'object') {
    for (const [issueId, value] of Object.entries(raw.deliveries)) {
      if (!issueId || !value || typeof value !== 'object') continue
      const review = value.review && typeof value.review === 'object'
        ? {
            status: ['PASS', 'FAIL', 'BLOCKED'].includes(value.review.status) ? value.review.status : 'BLOCKED',
            report: String(value.review.report ?? '').slice(0, 20000),
            round: Number.isFinite(value.review.round) ? value.review.round : 0,
            recordedAt: Number.isFinite(value.review.recordedAt) ? value.review.recordedAt : 0,
          }
        : null
      deliveries[issueId] = { ...value, review }
    }
  }
  return {
    ...base,
    ...raw,
    version: STATE_VERSION,
    settings: {
      linearTeamKey: typeof settings.linearTeamKey === 'string' ? settings.linearTeamKey : '',
      linearProjectId: typeof settings.linearProjectId === 'string' ? settings.linearProjectId : '',
      linearProjectName: typeof settings.linearProjectName === 'string' ? settings.linearProjectName : '',
      linearProjectLocked: Boolean(settings.linearProjectLocked) && Boolean(settings.linearProjectId),
    },
    sessions: raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {},
    builders: raw.builders && typeof raw.builders === 'object' ? raw.builders : {},
    pendingBuilders: Array.isArray(raw.pendingBuilders) ? raw.pendingBuilders.filter((x) => typeof x === 'string') : [],
    brainstorm,
    brainstormHistory,
    deliveries,
  }
}

const stateCache = new Map()
const stateLocks = new Map()

async function loadState(path) {
  const key = workspaceKey(path)
  if (stateCache.has(key)) return stateCache.get(key)
  let state
  try {
    const text = await readFile(join(STATE_ROOT, `${key}.json`), 'utf8')
    state = normalizeState(JSON.parse(text))
  } catch {
    state = defaultState()
  }
  stateCache.set(key, state)
  return state
}

async function saveState(path, state) {
  const key = workspaceKey(path)
  const file = join(STATE_ROOT, `${key}.json`)
  state.updatedAt = Date.now()
  await mkdir(STATE_ROOT, { recursive: true })
  const text = JSON.stringify({ ...state, workspace: path }, null, 2)
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    await writeFile(tmp, text, 'utf8')
    await rename(tmp, file)
  } catch {
    await writeFile(file, text, 'utf8')
  }
  stateCache.set(key, state)
}

/**
 * Watch a state tree for its first mutation.
 *
 * Read endpoints (`/panel`, `/roles`, `/session`) and mutating ones share this
 * locked read-modify-write helper, and most calls change nothing. Saving in
 * that case rewrote the JSON file (temporary file + rename) on every poll and
 * pushed a new `updatedAt`, so the file could not be used to tell whether
 * anything had changed. A deep proxy records the first write instead, which
 * lets `withState` skip the save when the callback only read.
 */
function observeStateMutations(target) {
  const tracker = { dirty: false }
  const wrappers = new WeakMap()
  const wrap = (value) => {
    if (value === null || typeof value !== 'object') return value
    const known = wrappers.get(value)
    if (known) return known
    const proxy = new Proxy(value, {
      get(source, key, receiver) {
        const current = Reflect.get(source, key, receiver)
        return current !== null && typeof current === 'object' ? wrap(current) : current
      },
      set(source, key, next) {
        tracker.dirty = true
        return Reflect.set(source, key, next)
      },
      deleteProperty(source, key) {
        tracker.dirty = true
        return Reflect.deleteProperty(source, key)
      },
    })
    wrappers.set(value, proxy)
    return proxy
  }
  return { tracker, view: wrap(target) }
}

/**
 * Serialize mutations for one workspace so two panel requests cannot
 * overwrite each other's bindings. A callback that only read does not write.
 */
async function withState(path, fn) {
  if (!path) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
  const key = workspaceKey(path)
  const previous = stateLocks.get(key) ?? Promise.resolve()
  let release
  const current = new Promise((resolve) => {
    release = resolve
  })
  const chained = previous.then(() => current)
  stateLocks.set(key, chained)
  await previous
  try {
    const state = await loadState(path)
    const { tracker, view } = observeStateMutations(state)
    const result = await fn(view)
    if (tracker.dirty) await saveState(path, state)
    return result
  } finally {
    release()
    if (stateLocks.get(key) === chained) stateLocks.delete(key)
  }
}

/* ------------------------------------------------------------------ */
/* Session / role discovery                                            */
/* ------------------------------------------------------------------ */

function roleOfSession(session) {
  if (!session) return null
  let preset
  try {
    preset = ctxRef.agentPresets.presetForSession(session)
  } catch {
    preset = undefined
  }
  return preset && ROLES.has(preset) ? preset : null
}

function presetOfSession(session) {
  try {
    return ctxRef.agentPresets.presetForSession(session) ?? null
  } catch {
    return null
  }
}

function workingDirectoryOfSession(session) {
  try {
    return ctxRef.workingDirectory.get(session) ?? session?.header?.cwd ?? null
  } catch {
    return session?.header?.cwd ?? null
  }
}

/**
 * The registered Workspace root, not the current working directory. A workflow
 * keeps one Planner and one Architect per Workspace even after an agent cd's
 * into a worktree or a subdirectory.
 */
function workspaceOfSession(session) {
  const recordedCwd = session?.header?.cwd ?? null
  const currentCwd = workingDirectoryOfSession(session)
  const candidates = [recordedCwd, currentCwd].filter(Boolean)
  try {
    const id = String(session.id)
    const workspaces = ctxRef.workspaceRegistry.list()
    for (const workspace of workspaces) {
      const members = workspace.sessionIds ?? []
      if (members.some((member) => String(member) === id)) return workspace.path ?? workspace.directory ?? recordedCwd ?? currentCwd
    }
    // Membership can be filtered when a Session changes its directory. Keep the
    // nearest registered workspace that contains the recorded directory.
    let best = null
    for (const workspace of workspaces) {
      const path = workspace.path ?? workspace.directory
      if (!path) continue
      for (const cwd of candidates) {
        if (cwd === path || cwd.startsWith(path.endsWith('\\') || path.endsWith('/') ? path : `${path}\\`) || cwd.startsWith(`${path}/`)) {
          if (best === null || String(best).length < String(path).length) best = path
        }
      }
    }
    if (best) return best
  } catch {
    /* Fall back to the working directory when the registry is unavailable. */
  }
  return recordedCwd ?? currentCwd
}

function liveSessionIds() {
  const ids = new Set()
  for (const agent of ctxRef.agents.list()) ids.add(String(agent.session.id))
  return ids
}

/**
 * Root Sessions are the ones the user opens from the sidebar; a subagent child
 * records its creator in `session.header.parentSession`. This DSH release's
 * agents service exposes `list()`/`get()` but no `roots()`, so the live
 * registry is filtered here instead.
 */
function rootAgents() {
  return ctxRef.agents.list().filter((agent) => !agent.session.header?.parentSession)
}

function isRootSession(id) {
  return rootAgents().some((agent) => String(agent.session.id) === String(id))
}

/**
 * Archived Sessions stay live but cannot be opened from the sidebar. Read the
 * Workspace registry's durable archive set so a canonical role binding does not
 * keep pointing at a hidden Session. A missing or changed store simply yields
 * an empty set; the workflow still works.
 */
async function archivedSessionIds() {
  try {
    const text = await readFile(WORKSPACE_STORE, 'utf8')
    const parsed = JSON.parse(text)
    const ids = parsed?.global?.archivedSessionIds
    return new Set(Array.isArray(ids) ? ids.map(String) : [])
  } catch {
    return new Set()
  }
}

function sessionInfo(id) {
  const agent = ctxRef.agents.get(id)
  if (!agent) return null
  const session = agent.session
  const role = roleOfSession(session)
  const workspace = workspaceOfSession(session)
  const cwd = workingDirectoryOfSession(session)
  return {
    id: String(id),
    role,
    preset: presetOfSession(session),
    workspace,
    cwd,
    isRoot: isRootSession(id),
    title: session.header?.title ?? null,
    parentSession: session.header?.parentSession ? String(session.header.parentSession) : null,
  }
}

/**
 * Bind a live session to its workspace record. Planner and Architect are
 * canonical per workspace; Builders are keyed by Linear issue.
 */
async function bindSession(info) {
  if (!info || !info.workspace || !info.role || !info.isRoot) return null
  if ((await archivedSessionIds()).has(info.id)) return null
  return withState(info.workspace, async (state) => {
    if (info.role === 'planner' || info.role === 'architect') {
      const current = state.sessions[info.role]
      const currentLive = current ? liveSessionIds().has(String(current)) : false
      if (!current || !currentLive) {
        state.sessions[info.role] = info.id
        return { bound: true, canonicalId: info.id }
      }
      return { bound: String(current) === info.id, canonicalId: String(current) }
    }
    if (info.role === 'builder') {
      const existing = Object.entries(state.builders).find(([, value]) => String(value?.sessionId) === info.id)
      if (existing) return { bound: false, issueId: existing[0] }
      const issueId = state.pendingBuilders.shift()
      if (issueId) {
        state.builders[issueId] = { sessionId: info.id, boundAt: Date.now(), title: null }
        return { bound: true, issueId }
      }
      return { bound: false, issueId: null }
    }
    return null
  })
}

async function listRoles(workspace) {
  if (!workspace) return { planner: null, architect: null, builders: [] }
  const archived = await archivedSessionIds()
  return withState(workspace, async (state) => {
    const live = liveSessionIds()
    for (const role of ['planner', 'architect']) {
      const current = state.sessions[role]
      if (current && (!live.has(String(current)) || archived.has(String(current)))) delete state.sessions[role]
    }
    const roots = rootAgents()
      .map((agent) => sessionInfo(agent.session.id))
      .filter((item) => item && !archived.has(item.id))
    for (const role of ['planner', 'architect']) {
      if (state.sessions[role]) continue
      const found = roots.find((item) => item.role === role && item.workspace && workspaceKey(item.workspace) === workspaceKey(workspace))
      if (found) state.sessions[role] = found.id
    }
    const builders = Object.entries(state.builders)
      .filter(([, value]) => value && live.has(String(value.sessionId)) && !archived.has(String(value.sessionId)))
      .map(([issueId, value]) => ({ issueId, sessionId: String(value.sessionId) }))
    return {
      planner: state.sessions.planner ? String(state.sessions.planner) : null,
      architect: state.sessions.architect ? String(state.sessions.architect) : null,
      builders,
    }
  })
}

/* ------------------------------------------------------------------ */
/* Credentials                                                         */
/* ------------------------------------------------------------------ */

async function resolveSecret(name) {
  try {
    const hit = await ctxRef.credentials.resolve(name)
    return hit?.value || null
  } catch {
    return null
  }
}

async function credentialStatus(name) {
  try {
    const info = await ctxRef.credentials.describe(name)
    return { configured: Boolean(info?.configured), source: info?.source ?? null, writable: Boolean(info?.writable) }
  } catch {
    return { configured: false, source: null, writable: false }
  }
}

/* ------------------------------------------------------------------ */
/* GitHub credentials: stored -> env -> gh CLI -> git credential       */
/* ------------------------------------------------------------------ */

/**
 * Run a helper without ever letting it ask a human anything. `gh` and Git
 * Credential Manager both have their own interactive UI; the panel is a
 * background reader, so those prompts must stay disabled.
 */
function runCapture(command, args, timeoutMs = 5000, extraEnv = {}) {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    let child
    try {
      child = spawn(command, args, {
        windowsHide: true,
        env: {
          ...process.env,
          GH_PROMPT_DISABLED: '1',
          GH_NO_UPDATE_NOTIFIER: '1',
          GIT_TERMINAL_PROMPT: '0',
          ...extraEnv,
        },
      })
    } catch {
      finish('')
      return
    }
    let out = ''
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      finish('')
    }, timeoutMs)
    child.stdout?.on('data', (chunk) => {
      out += chunk
    })
    child.on('error', () => {
      clearTimeout(timer)
      finish('')
    })
    child.on('close', () => {
      clearTimeout(timer)
      finish(String(out ?? '').trim())
    })
    try {
      child.stdin?.end()
    } catch {
      /* ignore */
    }
  })
}

const ghPathCache = { at: 0, value: null }

/**
 * Find the GitHub CLI without relying on the DSH process PATH: a CLI installed
 * after DSH started is not on it until the app restarts.
 */
async function resolveGhExecutable() {
  if (ghPathCache.value !== null && Date.now() - ghPathCache.at < 60000) return ghPathCache.value
  const env = process.env
  const candidates = []
  if (env.ProgramFiles) candidates.push(join(env.ProgramFiles, 'GitHub CLI', 'gh.exe'))
  if (env['ProgramFiles(x86)']) candidates.push(join(env['ProgramFiles(x86)'], 'GitHub CLI', 'gh.exe'))
  if (env.LOCALAPPDATA) {
    candidates.push(join(env.LOCALAPPDATA, 'GitHubCLI', 'bin', 'gh.exe'))
    candidates.push(join(env.LOCALAPPDATA, 'Programs', 'GitHub CLI', 'gh.exe'))
  }
  candidates.push('gh')
  for (const candidate of candidates) {
    const version = await runCapture(candidate, ['--version'], 2500)
    if (!version) continue
    ghPathCache.value = candidate
    ghPathCache.at = Date.now()
    return candidate
  }
  ghPathCache.value = ''
  ghPathCache.at = Date.now()
  return ''
}

/**
 * Read an existing credential from the Git credential helper only. Interactive
 * helpers (Git Credential Manager) are forced non-interactive: without this,
 * `git credential fill` opens GCM's own GitHub sign-in window on every call.
 */
function gitCredentialPassword() {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    let child
    try {
      child = spawn('git', ['-c', 'credential.interactive=false', 'credential', 'fill'], {
        windowsHide: true,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GCM_INTERACTIVE: 'never',
          GCM_GUI_PROMPT: '0',
          GIT_ASKPASS: '',
          SSH_ASKPASS: '',
        },
      })
    } catch {
      finish('')
      return
    }
    let out = ''
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      finish('')
    }, 8000)
    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.on('error', () => {
      clearTimeout(timer)
      finish('')
    })
    child.on('close', () => {
      clearTimeout(timer)
      const match = /^password=(.+)$/m.exec(out)
      finish(match ? match[1].trim() : '')
    })
    try {
      child.stdin.write('protocol=https\nhost=github.com\n\n')
      child.stdin.end()
    } catch {
      /* ignore */
    }
  })
}

const githubAuthCache = { at: 0, value: null, filled: false }
const GITHUB_AUTH_TTL_MS = 60000
// A token found once through the Git credential helper survives shallow probes;
// a shallow probe no longer runs the helper at all.
let rememberedGitCredential = ''

/**
 * Drop every cached credential answer. Called after a key is saved or removed so
 * the next read reflects the new credential instead of waiting out its TTL.
 */
function forgetCredentialCaches() {
  githubAuthCache.at = 0
  githubAuthCache.value = null
  githubAuthCache.filled = false
  ghPathCache.at = 0
  ghPathCache.value = null
  githubCache.clear()
  linearCache.clear()
}

/**
 * Resolve GitHub credentials. Shallow probes (panel polling, status reads)
 * only look at the credential store, environment and the GitHub CLI. Only an
 * explicit user action (`deep`) may ask the Git credential helper, and even
 * then non-interactively.
 *
 * A negative answer is cached as well: without that, an install with no token
 * re-ran `gh auth token` on every panel poll and each such poll blocked for
 * roughly a second.
 */
async function detectGithubAuth(deep = false) {
  if (!deep && githubAuthCache.filled && Date.now() - githubAuthCache.at < GITHUB_AUTH_TTL_MS) return githubAuthCache.value
  if (deep) {
    // An explicit detection must see a CLI installed since the last probe.
    ghPathCache.value = null
    ghPathCache.at = 0
  }
  let stored = { value: null, source: null }
  try {
    const hit = await ctxRef.credentials.resolve('GITHUB_TOKEN')
    if (hit?.value) stored = { value: String(hit.value), source: hit.source ?? 'store' }
  } catch {
    stored = { value: null, source: null }
  }
  const gh = await resolveGhExecutable()
  const ghInstalled = Boolean(gh)
  let ghToken = ''
  let ghAccount = null
  if (ghInstalled && !stored.value) {
    ghToken = await runCapture(gh, ['auth', 'token'], 6000)
    if (ghToken) ghAccount = (await runCapture(gh, ['api', 'user', '--jq', '.login'], 6000)) || null
  }
  let gitToken = ''
  let token = stored.value || ''
  let source = stored.value ? (stored.source === 'env' || stored.source === 'dotenv' ? 'env' : 'store') : null
  if (!token && ghToken) {
    token = ghToken
    source = 'gh'
  }
  if (!token && deep) {
    gitToken = await gitCredentialPassword()
    if (gitToken) rememberedGitCredential = gitToken
  }
  if (!token && rememberedGitCredential) {
    token = rememberedGitCredential
    source = 'git'
    gitToken = rememberedGitCredential
  }
  const value = {
    token: token || null,
    source,
    account: ghAccount,
    ghInstalled,
    ghLoggedIn: Boolean(ghToken),
    gitCredential: Boolean(gitToken),
    ghPath: gh || null,
    deep,
    checkedAt: Date.now(),
  }
  githubAuthCache.value = value
  githubAuthCache.at = Date.now()
  githubAuthCache.filled = true
  return value
}

async function resolveGithubToken() {
  const auth = await detectGithubAuth()
  return auth.token
}

async function githubAuthStatus(deep = false) {
  const auth = await detectGithubAuth(deep)
  return {
    configured: Boolean(auth.token),
    source: auth.source,
    account: auth.account,
    ghInstalled: auth.ghInstalled,
    ghLoggedIn: auth.ghLoggedIn,
    gitCredential: auth.gitCredential,
    ghPath: auth.ghPath,
  }
}

async function setSecret(name, value) {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) throw new WorkflowError(400, 'empty-credential', 'The key must not be empty.')
  try {
    await ctxRef.credentials.set(name, trimmed)
    forgetCredentialCaches()
  } catch (error) {
    throw new WorkflowError(500, 'credential-store-failed', `Could not store the key: ${error.message}`)
  }
}

async function clearSecret(name) {
  try {
    await ctxRef.credentials.unset(name)
    forgetCredentialCaches()
  } catch (error) {
    throw new WorkflowError(500, 'credential-store-failed', `Could not remove the key: ${error.message}`)
  }
}

/* ------------------------------------------------------------------ */
/* Linear adapter                                                      */
/* ------------------------------------------------------------------ */

function linearPriorityLabel(priority, label) {
  if (label) return label
  switch (Number(priority)) {
    case 1:
      return 'Urgent'
    case 2:
      return 'High'
    case 3:
      return 'Medium'
    case 4:
      return 'Low'
    default:
      return 'No priority'
  }
}

function linearStateGroup(type) {
  switch (type) {
    case 'backlog':
      return 'Backlog'
    case 'unstarted':
      return 'Todo'
    case 'started':
      return 'In Progress'
    case 'completed':
      return 'Done'
    case 'canceled':
      return 'Canceled'
    default:
      return 'Todo'
  }
}

function mapIssue(node) {
  return {
    id: node.id,
    identifier: node.identifier,
    number: node.number,
    title: node.title,
    description: node.description ?? '',
    priority: node.priority ?? 0,
    priorityLabel: linearPriorityLabel(node.priority, node.priorityLabel),
    estimate: node.estimate ?? null,
    url: node.url ?? null,
    createdAt: node.createdAt ?? null,
    updatedAt: node.updatedAt ?? null,
    state: node.state
      ? { name: node.state.name, type: node.state.type, color: node.state.color ?? null, group: linearStateGroup(node.state.type) }
      : { name: 'Todo', type: 'unstarted', color: null, group: 'Todo' },
    assignee: node.assignee?.displayName || node.assignee?.name || null,
    team: node.team ? { id: node.team.id, key: node.team.key, name: node.team.name } : null,
    project: node.project ? { id: node.project.id, name: node.project.name } : null,
    labels: Array.isArray(node.labels?.nodes) ? node.labels.nodes.map((label) => ({ name: label.name, color: label.color ?? null })) : [],
  }
}

/**
 * List queries never read the issue body. Shipping every description in a list
 * dominated the payload — the previous/next lookup alone pulled 100 full issues
 * to find two neighbours — so list and detail queries select different fields.
 */
const ISSUE_LIST_FIELDS = `
  id
  identifier
  number
  title
  priority
  priorityLabel
  estimate
  url
  createdAt
  updatedAt
  state { name type color }
  assignee { name displayName }
  team { id key name }
  project { id name }
  labels { nodes { name color } }
`

const ISSUE_FIELDS = `
  ${ISSUE_LIST_FIELDS}
  description
`

async function linearRequest(query, variables = {}) {
  const token = await resolveSecret('LINEAR_API_KEY')
  if (!token) {
    throw new WorkflowError(409, 'linear-not-configured', 'No Linear API key is configured. Add one in the workflow side panel.')
  }
  let response
  try {
    response = await fetch(LINEAR_ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: token,
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(25000),
    })
  } catch (error) {
    throw new WorkflowError(502, 'linear-unreachable', `Linear request failed: ${error.message}`)
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    const detail = payload?.errors?.[0]?.message || (typeof payload === 'string' ? payload : '')
    // A rejected request is the caller's problem, not a broken server: report it
    // as such so the model fixes the input instead of retrying the same call.
    const status = response.status >= 400 && response.status < 500 ? 400 : 502
    throw new WorkflowError(status, 'linear-http-error', `Linear returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
  }
  if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
    throw new WorkflowError(502, 'linear-graphql-error', payload.errors.map((item) => item.message).join('; '))
  }
  return payload?.data ?? {}
}

async function linearTeams() {
  const data = await linearRequest(`query { teams(first: 50) { nodes { id key name } } }`)
  return data?.teams?.nodes ?? []
}

async function linearTeamId(teamKey) {
  const wanted = String(teamKey ?? '').trim()
  if (!wanted) return null
  const teams = await cachedLinear('teams', 60000, () => linearTeams())
  const match = teams.find((team) => team.key.toLowerCase() === wanted.toLowerCase() || team.id === wanted)
  return match ? { id: match.id, key: match.key, name: match.name } : null
}

async function linearIssues(options = {}) {
  const settings = options.settings ?? (await settingsForWorkspace(options.workspace))
  const teamKey = options.teamKey || settings.linearTeamKey
  const projectId = options.projectId || settings.linearProjectId
  const first = Math.min(Math.max(Number(options.first ?? 80), 1), 100)
  const filter = {}
  if (teamKey) {
    const team = await linearTeamId(teamKey).catch(() => null)
    filter.team = team ? { id: { eq: team.id } } : { key: { eq: teamKey } }
  }
  if (projectId) filter.project = { id: { eq: projectId } }
  const data = await linearRequest(
    `query Issues($filter: IssueFilter, $first: Int!) {
      issues(filter: $filter, first: $first, orderBy: updatedAt) { nodes { ${ISSUE_LIST_FIELDS} } }
    }`,
    { filter, first },
  )
  return (data?.issues?.nodes ?? []).map(mapIssue).sort((left, right) => (left.number ?? 0) - (right.number ?? 0))
}

function parseIdentifier(identifier) {
  const match = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(String(identifier ?? '').trim())
  return match ? { teamKey: match[1], number: Number(match[2]) } : null
}

async function linearIssueByIdentifier(identifier) {
  const parsed = parseIdentifier(identifier)
  if (!parsed) throw new WorkflowError(400, 'invalid-identifier', `"${identifier}" is not a Linear issue identifier such as ENG-142.`)
  const team = await linearTeamId(parsed.teamKey).catch(() => null)
  const teamFilter = team ? { id: { eq: team.id } } : { key: { eq: parsed.teamKey } }
  const data = await linearRequest(
    `query IssueByNumber($filter: IssueFilter, $first: Int!) {
      issues(filter: $filter, first: $first) { nodes { ${ISSUE_FIELDS} } }
    }`,
    { filter: { team: teamFilter, number: { eq: parsed.number } }, first: 1 },
  )
  const node = data?.issues?.nodes?.[0]
  if (!node) throw new WorkflowError(404, 'issue-not-found', `Linear issue ${identifier} was not found or is not visible to this API key.`)
  return mapIssue(node)
}

/**
 * Previous/next neighbours in team number order. The team list is cached so a
 * polling Builder does not re-fetch a hundred issues just to show two chips.
 */
async function linearSequence(teamKey, number) {
  try {
    const issues = await cachedLinear(`sequence:${teamKey}`, 60000, () => linearIssues({ teamKey, first: 100 }))
    const sorted = issues.slice().sort((left, right) => (left.number ?? 0) - (right.number ?? 0))
    const index = sorted.findIndex((issue) => issue.number === number)
    if (index < 0) return { previous: null, next: null }
    return {
      previous: index > 0 ? sorted[index - 1] : null,
      next: index < sorted.length - 1 ? sorted[index + 1] : null,
    }
  } catch {
    return { previous: null, next: null }
  }
}

/**
 * One issue plus its neighbours, cached briefly. The Builder banner polls this
 * every 15s; without a cache each poll spent three Linear round-trips on data
 * that had not changed.
 *
 * `fresh` bypasses the cache: the model reads the issue through `workflow_issue`
 * and Reviewer re-reads it before accepting, so those reads must not be served
 * from a poll-time snapshot.
 */
async function linearIssueDetail(identifier, options = {}) {
  const load = async () => {
    const issue = await linearIssueByIdentifier(identifier)
    const parsed = parseIdentifier(identifier)
    const sequence = parsed ? await linearSequence(parsed.teamKey, parsed.number) : { previous: null, next: null }
    return { issue, previous: sequence.previous, next: sequence.next }
  }
  if (options.fresh) return load()
  const key = `issue:${String(identifier ?? '').trim().toUpperCase()}`
  return cachedLinear(key, 30000, load)
}

/** Forget one issue and its team's neighbour list after a write. */
function forgetIssueCaches(identifier) {
  const parsed = parseIdentifier(identifier)
  const key = `issue:${String(identifier ?? '').trim().toUpperCase()}`
  linearCache.delete(key)
  if (parsed) linearCache.delete(`sequence:${parsed.teamKey}`)
}

async function linearWorkflowStates(teamId) {
  const data = await linearRequest(
    `query States($filter: WorkflowStateFilter) { workflowStates(filter: $filter, first: 50) { nodes { id name type } } }`,
    { filter: { team: { id: { eq: teamId } } } },
  )
  return data?.workflowStates?.nodes ?? []
}

async function linearCreateIssue(input) {
  const settings = input.settings ?? (await settingsForWorkspace(input.workspace))
  let teamKey = input.teamKey || settings.linearTeamKey
  if (!teamKey) {
    const teams = await linearTeams().catch(() => [])
    if (teams.length === 1) teamKey = teams[0].key
  }
  if (!teamKey) throw new WorkflowError(400, 'linear-team-missing', 'Set a Linear team key in the workflow side panel first.')
  const team = await linearTeamId(teamKey)
  if (!team) throw new WorkflowError(404, 'linear-team-not-found', `Linear team ${teamKey} was not found.`)
  const mutation = `mutation CreateIssue($input: IssueCreateInput!) {
    issueCreate(input: $input) { success issue { ${ISSUE_FIELDS} } }
  }`
  const payload = { teamId: team.id, title: String(input.title ?? '').trim() }
  if (!payload.title) throw new WorkflowError(400, 'title-required', 'An issue title is required.')
  if (input.description) payload.description = String(input.description)
  if (settings.linearProjectId) payload.projectId = settings.linearProjectId
  if (Number.isFinite(Number(input.priority)) && Number(input.priority) > 0) payload.priority = Number(input.priority)
  if (input.stateName) {
    const states = await linearWorkflowStates(team.id)
    const state = states.find((item) => item.name.toLowerCase() === String(input.stateName).toLowerCase())
    if (state) payload.stateId = state.id
  }
  const data = await linearRequest(mutation, { input: payload })
  const result = data?.issueCreate
  if (!result?.success || !result.issue) throw new WorkflowError(502, 'linear-create-failed', 'Linear refused to create the issue.')
  const created = mapIssue(result.issue)
  forgetIssueCaches(created.identifier)
  return created
}

async function linearUpdateIssue(input) {
  const issue = await linearIssueByIdentifier(input.identifier)
  if (!issue?.id) throw new WorkflowError(404, 'issue-not-found', `Linear issue ${input.identifier} was not found.`)
  const payload = {}
  if (typeof input.title === 'string' && input.title.trim()) payload.title = input.title.trim()
  if (typeof input.description === 'string') payload.description = input.description
  if (Number.isFinite(Number(input.priority)) && Number(input.priority) >= 0) payload.priority = Number(input.priority)
  if (input.stateName && issue.team?.id) {
    const states = await linearWorkflowStates(issue.team.id)
    const state = states.find((item) => item.name.toLowerCase() === String(input.stateName).toLowerCase())
    if (state) payload.stateId = state.id
  }
  if (Object.keys(payload).length === 0) throw new WorkflowError(400, 'nothing-to-update', 'Provide a title, description, priority or state to update.')
  const data = await linearRequest(
    `mutation UpdateIssue($id: String!, $input: IssueUpdateInput!) {
      issueUpdate(id: $id, input: $input) { success issue { ${ISSUE_FIELDS} } }
    }`,
    { id: issue.id, input: payload },
  )
  const result = data?.issueUpdate
  if (!result?.success || !result.issue) throw new WorkflowError(502, 'linear-update-failed', 'Linear refused to update the issue.')
  const updated = mapIssue(result.issue)
  forgetIssueCaches(updated.identifier ?? input.identifier)
  return updated
}

/* ------------------------------------------------------------------ */
/* Linear projects                                                     */
/* ------------------------------------------------------------------ */

const linearCache = new Map()

async function cachedLinear(key, ttlMs, load) {
  const hit = linearCache.get(key)
  if (hit && Date.now() - hit.at < ttlMs) return hit.value
  const value = await load()
  linearCache.set(key, { at: Date.now(), value })
  return value
}

async function linearViewer() {
  const data = await linearRequest('query { viewer { id name email } }')
  return data?.viewer ?? null
}

const PROJECT_FIELDS = 'id name description progress state targetDate url teams { nodes { id key name } }'

function mapProject(node) {
  // Linear reports project progress as a 0..1 fraction; the panel renders percent.
  const progress = typeof node.progress === 'number'
    ? Math.max(0, Math.min(100, Math.round(node.progress * 100)))
    : null
  return {
    id: node.id,
    name: node.name,
    description: node.description ?? '',
    progress,
    state: node.state ?? null,
    targetDate: node.targetDate ?? null,
    url: node.url ?? null,
    teams: Array.isArray(node.teams?.nodes)
      ? node.teams.nodes.map((team) => ({ id: team.id, key: team.key, name: team.name }))
      : [],
  }
}

async function linearProjects(teamKey) {
  const data = await linearRequest(`query { projects(first: 80, orderBy: updatedAt) { nodes { ${PROJECT_FIELDS} } } }`)
  const projects = (data?.projects?.nodes ?? []).map(mapProject)
  const wanted = String(teamKey ?? '').trim().toLowerCase()
  if (!wanted) return projects
  return projects.filter((project) => project.teams.some((team) => team.key.toLowerCase() === wanted))
}

async function linearProjectDetail(projectId) {
  const data = await linearRequest(
    `query Project($id: String!) { project(id: $id) { ${PROJECT_FIELDS} } }`,
    { id: projectId },
  )
  const project = data?.project ? mapProject(data.project) : null
  if (!project) throw new WorkflowError(404, 'project-not-found', 'That Linear project was not found.')
  const issues = await linearIssues({ projectId, first: 100 })
  const counts = {}
  for (const group of ['Backlog', 'Todo', 'In Progress', 'Done', 'Canceled']) counts[group] = 0
  for (const issue of issues) counts[issue.state.group] = (counts[issue.state.group] ?? 0) + 1
  return {
    ...project,
    counts,
    total: issues.length,
    issues: issues.map((issue) => ({
      identifier: issue.identifier,
      title: issue.title,
      priorityLabel: issue.priorityLabel,
      assignee: issue.assignee,
      url: issue.url,
      state: issue.state,
      labels: issue.labels,
    })),
  }
}

async function linearProjectDetailCached(projectId) {
  return cachedLinear(`project:${projectId}`, 20000, () => linearProjectDetail(projectId))
}

/**
 * The team a new Linear project belongs to.
 *
 * `projectCreate` requires at least one team id, so resolve one here instead of
 * letting Linear reject the mutation with a field-level error: an explicit key
 * wins, then the workspace's team, then the only team this key can see. With
 * several teams and no choice, the caller gets a message it can act on.
 */
async function resolveProjectTeam(settings, requestedTeamKey) {
  const wanted = String(requestedTeamKey ?? '').trim() || String(settings?.linearTeamKey ?? '').trim()
  if (wanted) {
    const team = await linearTeamId(wanted)
    if (!team) {
      throw new WorkflowError(404, 'linear-team-not-found', `Linear team ${wanted} was not found or is not visible to this API key.`)
    }
    return team
  }
  const teams = await cachedLinear('teams', 60000, () => linearTeams())
  if (teams.length === 1) return { id: teams[0].id, key: teams[0].key, name: teams[0].name }
  if (teams.length === 0) {
    throw new WorkflowError(400, 'linear-team-required', 'This API key cannot see any Linear team. Create a team in Linear before planning a project.')
  }
  const keys = teams.map((team) => team.key).join(', ')
  throw new WorkflowError(
    400,
    'linear-team-required',
    `Choose a Linear team before creating a project: pick one in the Architect panel, or call workflow_project with teamKey. Visible teams: ${keys}.`,
  )
}

async function linearCreateProject(input) {
  const name = String(input?.name ?? '').trim()
  if (!name) throw new WorkflowError(400, 'project-name-required', 'A project name is required.')
  const team = await resolveProjectTeam(input?.settings, input?.teamKey)
  const payload = { name: name.slice(0, 200), teamIds: [team.id] }
  if (input?.description) payload.description = String(input.description).slice(0, 4000)
  const data = await linearRequest(
    `mutation CreateProject($input: ProjectCreateInput!) {
      projectCreate(input: $input) { success project { ${PROJECT_FIELDS} } }
    }`,
    { input: payload },
  )
  const result = data?.projectCreate
  if (!result?.success || !result.project) {
    throw new WorkflowError(502, 'project-create-failed', 'Linear refused to create the project.')
  }
  linearCache.clear()
  return mapProject(result.project)
}

/* ------------------------------------------------------------------ */
/* Git adapter                                                         */
/* ------------------------------------------------------------------ */

async function git(cwd, args, maxBuffer = 8 * 1024 * 1024) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', GIT_OPTIONAL_LOCKS: '0' },
  })
  return String(stdout ?? '')
}

function githubSlug(remote) {
  if (!remote) return null
  const match = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(String(remote).trim())
  return match ? `${match[1]}/${match[2]}` : null
}

async function gitIsRepo(cwd) {
  if (!cwd) return false
  try {
    await git(cwd, ['rev-parse', '--show-toplevel'])
    return true
  } catch {
    return false
  }
}

/** Initialize the session directory as a Git repository (no commit, no remote). */
async function initRepository(cwd) {
  if (!cwd) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
  if (await gitIsRepo(cwd)) {
    throw new WorkflowError(409, 'already-repo', 'This directory is already a Git repository.')
  }
  try {
    await git(cwd, ['init'])
  } catch (error) {
    throw new WorkflowError(500, 'git-init-failed', `git init failed: ${error.message}`)
  }
  const root = (await git(cwd, ['rev-parse', '--show-toplevel']).catch(() => '')).trim() || cwd
  return { root }
}

/** Point origin at a github.com remote, adding it or replacing the existing one. */
async function setOriginRemote(cwd, url) {
  const value = String(url ?? '').trim()
  if (!/^(https:\/\/github\.com\/|git@github\.com:)/i.test(value)) {
    throw new WorkflowError(400, 'bad-remote', 'Use an https://github.com/... or git@github.com:... URL.')
  }
  if (!(await gitIsRepo(cwd))) {
    throw new WorkflowError(409, 'not-a-repo', 'Initialize the repository first.')
  }
  const remotes = (await git(cwd, ['remote']).catch(() => ''))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  try {
    if (remotes.includes('origin')) await git(cwd, ['remote', 'set-url', 'origin', value])
    else await git(cwd, ['remote', 'add', 'origin', value])
  } catch (error) {
    throw new WorkflowError(500, 'git-remote-failed', `Could not set origin: ${error.message}`)
  }
  return value
}

const gitInfoCache = new Map()
const GIT_INFO_TTL_MS = 12000

/** Drop cached checkout facts after this plugin changes the repository. */
function forgetGitInfo() {
  gitInfoCache.clear()
}

/**
 * Cached front door for the checkout facts. One refresh costs seven git
 * processes, and the Architect panel asks for them on every poll, so a short
 * cache serves concurrent readers (panel, toolbar refresh, tools) from one run.
 * The ASCII `graph` is only produced when asked for; the panel draws its own
 * graph from `commits`.
 */
async function gitInfo(workspace, options = {}) {
  const wantGraph = options.graph === true
  const key = workspace ? normalizePath(workspace) : ''
  if (!wantGraph) {
    const hit = gitInfoCache.get(key)
    if (hit && Date.now() - hit.at < GIT_INFO_TTL_MS) return hit.value
  }
  const value = await computeGitInfo(workspace, wantGraph)
  if (!wantGraph) gitInfoCache.set(key, { at: Date.now(), value })
  return value
}

async function computeGitInfo(workspace, wantGraph) {
  if (!workspace) return { isRepo: false, reason: 'This session has no working directory.' }
  let root
  try {
    root = (await git(workspace, ['rev-parse', '--show-toplevel'])).trim()
  } catch {
    return { isRepo: false, reason: 'The working directory is not a Git checkout.', workspace }
  }
  const safe = async (args, fallback = '') => {
    try {
      return await git(root, args)
    } catch {
      return fallback
    }
  }
  const [branch, head, statusText, remote, branchesText, logText, graphText] = await Promise.all([
    safe(['rev-parse', '--abbrev-ref', 'HEAD'], 'HEAD'),
    safe(['rev-parse', '--short', 'HEAD'], ''),
    safe(['status', '--porcelain=v1', '-b'], ''),
    safe(['remote', 'get-url', 'origin'], ''),
    safe(
      [
        'for-each-ref',
        '--format=%(refname)%09%(refname:short)%09%(objectname:short)%09%(committerdate:iso8601)%09%(subject)',
        'refs/heads',
        'refs/remotes',
      ],
      '',
    ),
    safe(['log', '--all', '--topo-order', '-n', '80', '--date=short', '--pretty=format:%H%x09%h%x09%P%x09%ad%x09%an%x09%d%x09%s'], ''),
    wantGraph ? safe(['log', '--all', '--graph', '-n', '60', '--date=short', '--pretty=format:%h %ad %d %s'], '') : '',
  ])
  const statusLines = statusText.split(/\r?\n/).filter(Boolean)
  const header = statusLines[0] ?? ''
  const dirtyFiles = statusLines.slice(1)
  const aheadMatch = /ahead (\d+)/.exec(header)
  const behindMatch = /behind (\d+)/.exec(header)
  const branches = branchesText
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [full, name, shortSha, date, subject] = line.split('\t')
      return {
        name,
        shortSha,
        date,
        subject: subject ?? '',
        remote: String(full).startsWith('refs/remotes/'),
        current: name === branch.trim(),
      }
    })
    .filter((item) => item.name && !item.name.endsWith('/HEAD'))
  const commits = logText
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [sha, shortSha, parents, date, author, decorations, subject] = line.split('\t')
      return {
        sha: sha ?? shortSha,
        shortSha,
        parents: String(parents ?? '').split(' ').filter(Boolean),
        date,
        author,
        decorations: decorations ?? '',
        subject: subject ?? '',
      }
    })
  return {
    isRepo: true,
    root,
    branch: branch.trim(),
    head: head.trim(),
    remote: remote.trim() || null,
    github: githubSlug(remote.trim()),
    dirty: dirtyFiles.length > 0,
    dirtyCount: dirtyFiles.length,
    status: header,
    ahead: aheadMatch ? Number(aheadMatch[1]) : 0,
    behind: behindMatch ? Number(behindMatch[1]) : 0,
    branches,
    commits,
    graph: graphText.trimEnd(),
    workspace,
  }
}

async function gitDiff(workspace, maxChars = 60000) {  if (!workspace) return { isRepo: false, diff: '', stat: '' }
  try {
    await git(workspace, ['rev-parse', '--show-toplevel'])
  } catch {
    return { isRepo: false, diff: '', stat: '' }
  }
  const [stat, diff, status] = await Promise.all([
    git(workspace, ['diff', 'HEAD', '--stat']).catch(() => git(workspace, ['diff', '--stat']).catch(() => '')),
    git(workspace, ['diff', 'HEAD', '--no-color', '--no-ext-diff']).catch(() => git(workspace, ['diff', '--no-color', '--no-ext-diff']).catch(() => '')),
    git(workspace, ['status', '--short']).catch(() => ''),
  ])
  const truncated = diff.length > maxChars
  return {
    isRepo: true,
    stat: stat.trimEnd(),
    status: status.trimEnd(),
    diff: truncated ? `${diff.slice(0, maxChars)}\n...(diff truncated at ${maxChars} characters)` : diff,
    truncated,
  }
}

const githubCache = new Map()

/**
 * Best-effort base branch for reviewing a committed feature branch.
 * Returns a git ref such as `origin/main`, or null when nothing can be guessed.
 */
async function detectGitBase(workspace) {
  const candidates = []
  try {
    const symbolic = (await git(workspace, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim()
    if (symbolic) candidates.push(symbolic)
  } catch {
    /* no origin/HEAD symbolic ref */
  }
  for (const name of ['origin/main', 'origin/master', 'main', 'master']) {
    if (!candidates.includes(name)) candidates.push(name)
  }
  for (const ref of candidates) {
    try {
      await git(workspace, ['rev-parse', '--verify', `${ref}^{commit}`])
      return ref
    } catch {
      /* try the next candidate */
    }
  }
  return null
}

/**
 * Optional GitHub metadata for the Architect panel. The branch/commit tree
 * itself is always read from the local checkout; this adds the repository's
 * default branch and open pull requests when a token is configured.
 */
async function githubSummary(remote) {
  const auth = await detectGithubAuth()
  const token = auth.token
  if (!token) {
    return { configured: false, source: null, account: null, repo: null, branches: [], pulls: [], error: null }
  }
  const slug = githubSlug(remote)
  if (!slug) {
    return { configured: true, slug: null, repo: null, branches: [], pulls: [], error: 'The origin remote is not a github.com repository.' }
  }
  const cacheKey = `${slug}:${token.slice(-10)}`
  const cached = githubCache.get(cacheKey)
  if (cached && Date.now() - cached.at < 60000) return cached.value
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'user-agent': 'dsh-ai-dev-workflow',
    'x-github-api-version': '2022-11-28',
  }
  const call = async (path) => {
    const response = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(15000) })
    if (response.status === 401) throw new WorkflowError(401, 'github-unauthorized', 'GitHub rejected the token (401). Replace it in the Architect panel.')
    if (response.status === 403) throw new WorkflowError(403, 'github-forbidden', 'GitHub refused the request (403); the token may lack repository access or the rate limit is exhausted.')
    if (response.status === 404) throw new WorkflowError(404, 'github-not-found', `GitHub repository ${slug} was not found or is not visible to this token.`)
    if (!response.ok) throw new WorkflowError(502, 'github-http-error', `GitHub returned HTTP ${response.status}.`)
    return response.json()
  }
  try {
    const [repoResult, branchesResult, pullsResult] = await Promise.allSettled([
      call(`/repos/${slug}`),
      call(`/repos/${slug}/branches?per_page=50`),
      call(`/repos/${slug}/pulls?state=open&per_page=20&sort=updated&direction=desc`),
    ])
    if (repoResult.status === 'rejected') throw repoResult.reason
    const repo = repoResult.value
    const branches = branchesResult.status === 'fulfilled' && Array.isArray(branchesResult.value)
      ? branchesResult.value.map((branch) => ({ name: branch.name, sha: branch.commit?.sha ?? null }))
      : []
    const pulls = pullsResult.status === 'fulfilled' && Array.isArray(pullsResult.value)
      ? pullsResult.value.map((pull) => ({
        number: pull.number,
        title: pull.title,
        author: pull.user?.login ?? null,
        head: pull.head?.ref ?? null,
        base: pull.base?.ref ?? null,
        draft: Boolean(pull.draft),
        url: pull.html_url ?? null,
        updatedAt: pull.updated_at ?? null,
      }))
      : []
    const value = {
      configured: true,
      source: auth.source,
      account: auth.account,
      slug,
      repo: {
        fullName: repo.full_name,
        defaultBranch: repo.default_branch,
        private: Boolean(repo.private),
        openIssues: repo.open_issues_count ?? null,
        url: repo.html_url ?? `https://github.com/${slug}`,
      },
      branches,
      pulls,
      error: null,
      checkedAt: nowIso(),
    }
    githubCache.set(cacheKey, { at: Date.now(), value })
    return value
  } catch (error) {
    const value = {
      configured: true,
      source: auth.source,
      account: auth.account,
      slug,
      repo: null,
      branches: [],
      pulls: [],
      error: error.message,
      checkedAt: nowIso(),
    }
    githubCache.set(cacheKey, { at: Date.now(), value })
    return value
  }
}

/* ------------------------------------------------------------------ */
/* GitHub delivery: PR status, PR create, CI wait and merge           */
/* ------------------------------------------------------------------ */

/**
 * Auth for the delivery tools: resolve deeply once (stored key -> environment ->
 * gh -> non-interactive git credential), then reuse the cached answer. A deep
 * probe on every poll would re-run `gh --version` and the credential helper.
 */
async function githubDeliveryAuth() {
  if (githubAuthCache.filled && githubAuthCache.value?.token) return githubAuthCache.value
  return detectGithubAuth(true)
}

/**
 * Generic GitHub REST call for the delivery tools. Credential resolution goes
 * deep (stored key -> environment -> gh -> non-interactive git credential) so a
 * token saved by Git Credential Manager is usable too.
 */
async function githubRest(path, options = {}) {
  const auth = await githubDeliveryAuth()
  const token = auth?.token
  if (!token) {
    throw new WorkflowError(400, 'github-not-configured', 'No GitHub token is available. Connect a GitHub credential in the Architect panel, or sign in with `gh auth login`.')
  }
  const method = options.method ?? 'GET'
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'user-agent': 'dsh-ai-dev-workflow',
    'x-github-api-version': '2022-11-28',
  }
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  let response
  try {
    response = await fetch(`https://api.github.com${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs ?? 20000),
    })
  } catch (error) {
    throw new WorkflowError(502, 'github-unreachable', `GitHub request failed: ${error.message}`)
  }
  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    const detail = payload?.message ? `: ${payload.message}` : ''
    if (response.status === 401) throw new WorkflowError(401, 'github-unauthorized', `GitHub rejected the token (401)${detail}. Replace it in the Architect panel.`)
    if (response.status === 403) throw new WorkflowError(403, 'github-forbidden', `GitHub refused the request (403)${detail}; the token may lack repository access or the rate limit is exhausted.`)
    if (response.status === 404) throw new WorkflowError(404, 'github-not-found', `GitHub resource not found (404)${detail}.`)
    throw new WorkflowError(response.status === 405 || response.status === 409 || response.status === 422 ? response.status : 502, 'github-http-error', `GitHub returned HTTP ${response.status}${detail}.`)
  }
  return payload
}

function mapGithubPull(pull) {
  return {
    number: pull?.number ?? null,
    url: pull?.html_url ?? null,
    title: pull?.title ?? '',
    state: pull?.state ?? null,
    draft: Boolean(pull?.draft),
    head: pull?.head?.ref ?? null,
    headSha: pull?.head?.sha ?? null,
    base: pull?.base?.ref ?? null,
    mergeable: pull?.mergeable ?? null,
    mergeableState: pull?.mergeable_state ?? null,
    author: pull?.user?.login ?? null,
    updatedAt: pull?.updated_at ?? null,
  }
}

async function githubWorkspaceContext(workspace, options = {}) {
  const info = await gitInfo(workspace, { graph: false })
  const branch = String(options.branch ?? info.branch ?? '').trim()
  let headSha = ''
  if (info.isRepo && info.root) {
    headSha = (await git(info.root, ['rev-parse', 'HEAD']).catch(() => '')).trim()
  }
  return {
    isRepo: Boolean(info.isRepo),
    root: info.root ?? null,
    remote: info.remote ?? null,
    slug: info.github || githubSlug(info.remote),
    branch,
    headSha,
  }
}

async function githubOpenPull(slug, branch) {
  if (!slug || !branch) return null
  const owner = slug.split('/')[0]
  const pulls = await githubRest(`/repos/${slug}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=10`)
  if (!Array.isArray(pulls)) return null
  const match = pulls.find((pull) => pull?.head?.ref === branch) ?? (pulls.length > 0 ? pulls[0] : null)
  return match ? mapGithubPull(match) : null
}

/**
 * Summarise GitHub check-runs and commit statuses into one verdict:
 * `failure` when anything failed, `pending` while something is still running,
 * `success` when everything completed, or `none` when the commit carries no CI.
 */
function summarizeGithubChecks(checkRuns, combined) {
  const runs = Array.isArray(checkRuns?.check_runs) ? checkRuns.check_runs : []
  const statuses = Array.isArray(combined?.statuses) ? combined.statuses : []
  const checks = []
  let passed = 0
  let failed = 0
  let pending = 0
  for (const run of runs) {
    const done = run?.status === 'completed'
    const ok = done && ['success', 'neutral', 'skipped'].includes(String(run?.conclusion))
    if (!done) pending += 1
    else if (ok) passed += 1
    else failed += 1
    checks.push({
      name: run?.name ?? 'check',
      type: 'check_run',
      status: run?.status ?? null,
      conclusion: run?.conclusion ?? null,
      url: run?.html_url ?? run?.details_url ?? null,
    })
  }
  for (const status of statuses) {
    const state = String(status?.state ?? '')
    if (state === 'success') passed += 1
    else if (state === 'pending') pending += 1
    else failed += 1
    checks.push({
      name: status?.context ?? 'status',
      type: 'status',
      status: state || null,
      conclusion: state || null,
      url: status?.target_url ?? null,
    })
  }
  const total = checks.length
  const state = total === 0 ? 'none' : failed > 0 ? 'failure' : pending > 0 ? 'pending' : 'success'
  return { state, total, passed, failed, pending, checks: checks.slice(0, 40) }
}

async function githubPullStatus(workspace, options = {}) {
  const ctx = await githubWorkspaceContext(workspace, options)
  const base = { repo: ctx.slug, branch: ctx.branch, headSha: ctx.headSha }
  if (!ctx.isRepo) return { ...base, configured: false, pr: null, ci: null, error: 'This session has no Git checkout.' }
  if (!ctx.slug) return { ...base, configured: false, pr: null, ci: null, error: 'The origin remote is not a github.com repository.' }
  const auth = await githubDeliveryAuth()
  if (!auth?.token) {
    return { ...base, configured: false, pr: null, ci: null, error: 'No GitHub token is available. Connect a GitHub credential in the Architect panel or sign in with gh.' }
  }
  try {
    const pr = await githubOpenPull(ctx.slug, ctx.branch)
    if (!pr) return { ...base, configured: true, pr: null, ci: null, error: null }
    const sha = pr.headSha || ctx.headSha
    if (!sha) return { ...base, configured: true, pr, ci: null, error: 'The pull request has no head commit SHA.' }
    const [checkRuns, combined] = await Promise.all([
      githubRest(`/repos/${ctx.slug}/commits/${sha}/check-runs?per_page=100`).catch(() => null),
      githubRest(`/repos/${ctx.slug}/commits/${sha}/status`).catch(() => null),
    ])
    return { ...base, configured: true, pr, ci: summarizeGithubChecks(checkRuns, combined), error: null }
  } catch (error) {
    return { ...base, configured: true, pr: null, ci: null, error: error.message }
  }
}

async function githubCreatePull(workspace, input = {}) {
  const ctx = await githubWorkspaceContext(workspace, input)
  if (!ctx.isRepo) throw new WorkflowError(400, 'not-a-repo', 'This session has no Git checkout.')
  if (!ctx.slug) throw new WorkflowError(400, 'no-github-remote', 'The origin remote is not a github.com repository.')
  if (!ctx.branch || ctx.branch === 'HEAD') throw new WorkflowError(400, 'no-branch', 'The checkout is not on a branch. Push a feature branch first.')
  const auth = await githubDeliveryAuth()
  if (!auth?.token) {
    throw new WorkflowError(400, 'github-not-configured', 'No GitHub token is available. Connect a GitHub credential in the Architect panel or sign in with gh.')
  }
  const identifier = String(input.identifier ?? '').trim()
  const existing = await githubOpenPull(ctx.slug, ctx.branch)
  if (existing) return { created: false, pr: existing, branch: ctx.branch, repo: ctx.slug }
  let base = String(input.base ?? '').trim()
  if (!base) {
    const repo = await githubRest(`/repos/${ctx.slug}`)
    base = String(repo?.default_branch ?? '').trim()
  }
  if (!base) throw new WorkflowError(400, 'github-base-unknown', 'Could not determine the PR base branch; pass base explicitly.')
  if (base === ctx.branch) {
    throw new WorkflowError(400, 'github-same-branch', `The current branch "${ctx.branch}" is the base branch. Commit to and push a feature branch first.`)
  }
  const title = String(input.title ?? (identifier ? `${identifier}` : '')).trim().slice(0, 200)
  if (!title) throw new WorkflowError(400, 'github-title-required', 'A pull request title is required.')
  const body = String(input.body ?? (identifier ? `Implements ${identifier}.` : '')).slice(0, 20000)
  const created = await githubRest(`/repos/${ctx.slug}/pulls`, {
    method: 'POST',
    body: { title, head: ctx.branch, base, body, draft: Boolean(input.draft) },
  })
  const pr = mapGithubPull(created)
  githubCache.clear()
  return { created: true, pr, branch: ctx.branch, repo: ctx.slug }
}

/**
 * Wait for the pull request's CI checks, then merge it. A failing check or a
 * timeout returns a structured verdict instead of merging; nothing here ever
 * bypasses the checks or force-merges.
 */
async function githubWaitAndMerge(workspace, options = {}) {
  const timeoutMs = Math.min(Math.max(Number(options.timeoutMs ?? 600000), 500), 1800000)
  const pollMs = Math.min(Math.max(Number(options.pollMs ?? 5000), 50), 60000)
  const ctx = await githubWorkspaceContext(workspace, options)
  if (!ctx.isRepo) return { merged: false, reason: 'not-a-repo', repo: ctx.slug, branch: ctx.branch }
  if (!ctx.slug) return { merged: false, reason: 'no-github-remote', repo: ctx.slug, branch: ctx.branch }
  const deadline = Date.now() + timeoutMs
  let lastMergeError = null
  while (true) {
    const status = await githubPullStatus(workspace, options)
    if (!status.configured) {
      return { merged: false, reason: 'github-not-configured', error: status.error, repo: ctx.slug, branch: ctx.branch }
    }
    if (!status.pr) {
      if (status.error) return { merged: false, reason: 'pr-status-error', error: status.error, repo: ctx.slug, branch: ctx.branch }
      return { merged: false, reason: 'no-open-pr', repo: ctx.slug, branch: ctx.branch }
    }
    if (status.error) return { merged: false, reason: 'pr-status-error', error: status.error, pr: status.pr, repo: ctx.slug, branch: ctx.branch }
    if (status.ci?.state === 'failure') {
      return { merged: false, reason: 'ci-failed', pr: status.pr, ci: status.ci }
    }
    if (status.ci?.state === 'success' || status.ci?.state === 'none') {
      try {
        const result = await githubRest(`/repos/${ctx.slug}/pulls/${status.pr.number}/merge`, {
          method: 'PUT',
          body: { merge_method: options.mergeMethod || 'squash' },
        })
        githubCache.clear()
        return { merged: true, reason: 'merged', pr: status.pr, ci: status.ci, merge: { sha: result?.sha ?? null, message: result?.message ?? null } }
      } catch (error) {
        lastMergeError = error.message
        if (![405, 409].includes(error.status)) {
          return { merged: false, reason: 'merge-failed', error: error.message, pr: status.pr, ci: status.ci }
        }
      }
    }
    if (Date.now() >= deadline) {
      return {
        merged: false,
        reason: lastMergeError ? 'merge-not-allowed' : 'timeout',
        error: lastMergeError,
        pr: status.pr,
        ci: status.ci,
        waitedMs: timeoutMs,
      }
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, Math.max(10, deadline - Date.now()))))
  }
}

/* ------------------------------------------------------------------ */
/* Workflow state helpers                                              */
/* ------------------------------------------------------------------ */

async function settingsForWorkspace(workspace) {
  if (!workspace) return defaultState().settings
  const state = await loadState(workspace)
  return state.settings
}

async function panelForSession(sessionId) {
  const info = sessionInfo(sessionId)
  if (!info) return { kind: 'none', reason: 'This session is not live.' }
  const binding = await bindSession(info)
  const workspace = info.workspace
  const roles = workspace ? await listRoles(workspace) : { planner: null, architect: null, builders: [] }
  const settings = workspace ? await settingsForWorkspace(workspace) : defaultState().settings
  const linearCredential = await credentialStatus('LINEAR_API_KEY')
  const githubCredential = await githubAuthStatus()
  const base = {
    sessionId: info.id,
    role: info.role,
    roleLabel: info.role ? ROLE_LABEL[info.role] : null,
    preset: info.preset,
    workspace,
    cwd: info.cwd,
    workspaceName: workspace ? basename(workspace.replace(/[\\/]+$/, '')) || workspace : null,
    isRoot: info.isRoot,
    roles,
    settings,
    providers: {
      linear: { ...linearCredential, teamKey: settings.linearTeamKey, projectId: settings.linearProjectId },
      github: githubCredential,
    },
    updatedAt: nowIso(),
  }
  if (info.role === 'planner') {
    const state = workspace ? await loadState(workspace) : defaultState()
    return { ...base, kind: 'planner', brainstorm: state.brainstorm[info.id] ?? emptyBrainstorm() }
  }
  if (info.role === 'architect') {
    const git = await gitInfo(info.cwd)
    const [github, linear] = await Promise.all([githubSummary(git.remote), architectLinear(settings)])
    return { ...base, kind: 'architect', git, github, linear }
  }
  if (info.role === 'builder') return { ...base, kind: 'builder', ...(await builderPanel(info, binding, settings, linearCredential)) }
  if (info.role === 'reviewer') return { ...base, kind: 'reviewer', git: await gitInfo(info.cwd), diff: await gitDiff(info.cwd, 20000) }
  if (info.role === 'viewer') return { ...base, kind: 'viewer' }
  return { ...base, kind: 'none' }
}

/**
 * Linear state for the Architect panel: the project overview is the default
 * view, so the project, its progress and its state counts lead; the issue list
 * travels with it but the Client keeps it collapsed until asked for.
 */
async function architectLinear(settings) {
  const credential = await credentialStatus('LINEAR_API_KEY')
  if (!credential.configured) {
    return {
      configured: false,
      account: null,
      teams: [],
      teamKey: settings.linearTeamKey,
      needsTeam: false,
      projects: [],
      project: null,
      projectLocked: false,
      error: null,
    }
  }
  try {
    const account = await cachedLinear('viewer', 120000, () => linearViewer().catch(() => null))
    const teams = await cachedLinear('teams', 60000, () => linearTeams())
    const teamKey = settings.linearTeamKey || (teams.length === 1 ? teams[0].key : '')
    if (!teamKey) {
      return {
        configured: true,
        account,
        teams,
        teamKey: '',
        needsTeam: true,
        projects: [],
        project: null,
        projectLocked: false,
        error: null,
      }
    }
    const projects = await cachedLinear(`projects:${teamKey}`, 30000, () => linearProjects(teamKey))
    let project = null
    let error = null
    if (settings.linearProjectId) {
      try {
        project = await linearProjectDetailCached(settings.linearProjectId)
      } catch (caught) {
        error = caught.message
      }
    }
    return {
      configured: true,
      account,
      teams,
      teamKey,
      needsTeam: false,
      projects,
      project,
      projectLocked: Boolean(settings.linearProjectLocked && project),
      error,
    }
  } catch (error) {
    return {
      configured: true,
      account: null,
      teams: [],
      teamKey: settings.linearTeamKey,
      needsTeam: false,
      projects: [],
      project: null,
      projectLocked: false,
      error: error.message,
    }
  }
}

async function builderPanel(info, binding, settings, credential) {
  const workspace = info.workspace
  const state = workspace ? await loadState(workspace) : defaultState()
  let issueId = binding?.issueId ?? null
  if (!issueId) {
    const found = Object.entries(state.builders).find(([, value]) => String(value?.sessionId) === info.id)
    issueId = found?.[0] ?? null
  }
  if (!issueId) {
    let issues = []
    let error = null
    if (credential.configured && settings.linearTeamKey) {
      try {
        issues = (await linearIssues({ settings, first: 40 })).filter((issue) => issue.state.group !== 'Done' && issue.state.group !== 'Canceled')
      } catch (caught) {
        error = caught.message
      }
    }
    return {
      issue: null,
      previous: null,
      next: null,
      issueId: null,
      linear: {
        configured: credential.configured,
        needsTeam: credential.configured && !settings.linearTeamKey,
        teamKey: settings.linearTeamKey,
        error,
        issues,
      },
    }
  }
  try {
    const detail = await linearIssueDetail(issueId)
    return { issue: detail.issue, previous: detail.previous, next: detail.next, issueId, linear: { configured: true, error: null } }
  } catch (error) {
    return {
      issue: null,
      previous: null,
      next: null,
      issueId,
      linear: { configured: credential.configured, error: error.message, teamKey: settings.linearTeamKey, issues: [] },
    }
  }
}

/* ------------------------------------------------------------------ */
/* Model-facing tools                                                  */
/* ------------------------------------------------------------------ */

function toolDefinition(spec) {
  return {
    name: spec.name,
    description: spec.description,
    parameters: {
      type: 'object',
      properties: spec.properties ?? {},
      ...(spec.required && spec.required.length ? { required: spec.required } : {}),
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args, exec) {
      return spec.run(args, exec)
    },
  }
}

function callingRole(exec) {
  if (!exec?.agent) return null
  return roleOfSession(exec.agent.session)
}

/** The turn number a new feature point belongs to, used as its chat anchor. */
function currentTurn(exec) {
  try {
    const state = ctxRef.agents.turnBoundaryOf(exec.agent.session)
    return typeof state?.lastTurn === 'number' ? state.lastTurn : null
  } catch {
    return null
  }
}

function callingWorkspace(exec) {
  if (!exec?.agent) return null
  return workspaceOfSession(exec.agent.session)
}

function requireRole(exec, allowed, tool) {
  const role = callingRole(exec)
  if (!role || !allowed.includes(role)) {
    throw new Error(`${tool} is available to ${allowed.join(' / ')} only; the current agent is ${role ?? 'outside the workflow'}.`)
  }
  return role
}

function pretty(value) {
  return JSON.stringify(value, null, 2)
}

function registerWorkflowTools(ctx) {
  const tools = [
    toolDefinition({
      name: 'workflow_status',
      description: 'Read the AI Dev Workflow state for this session: role, workspace, canonical Planner/Architect sessions, issue-scoped Builders, and whether Linear/GitHub credentials are configured.',
      properties: {},
      async run(_args, exec) {
        const info = exec?.agent ? sessionInfo(String(exec.agent.session.id)) : null
        const workspace = info?.workspace ?? null
        const roles = workspace ? await listRoles(workspace) : { planner: null, architect: null, builders: [] }
        const settings = workspace ? await settingsForWorkspace(workspace) : defaultState().settings
        return pretty({
          version: PLUGIN_VERSION,
          role: info?.role ?? null,
          workspace,
          roles,
          settings,
          credentials: {
            linear: await credentialStatus('LINEAR_API_KEY'),
            github: await githubAuthStatus(),
          },
        })
      },
    }),
    toolDefinition({
      name: 'workflow_issues',
      description: 'List Linear issues for the current team/project (read-only). Planner, Architect, Builder and Reviewer may call this.',
      properties: {
        teamKey: { type: 'string', description: 'Optional Linear team key override, such as ENG.' },
        projectId: { type: 'string', description: 'Optional Linear project id override.' },
        first: { type: 'number', description: 'Maximum issues to return (1-100, default 60).' },
      },
      async run(args, exec) {
        const workspace = callingWorkspace(exec)
        const settings = workspace ? await settingsForWorkspace(workspace) : defaultState().settings
        const issues = await linearIssues({
          workspace,
          settings,
          teamKey: args.teamKey || undefined,
          projectId: args.projectId || undefined,
          first: args.first,
        })
        return pretty({
          teamKey: args.teamKey || settings.linearTeamKey,
          projectId: args.projectId || settings.linearProjectId,
          count: issues.length,
          issues: issues.map((issue) => ({
            identifier: issue.identifier,
            title: issue.title,
            state: issue.state.name,
            group: issue.state.group,
            priority: issue.priorityLabel,
            assignee: issue.assignee,
            labels: issue.labels.map((label) => label.name),
            url: issue.url,
          })),
        })
      },
    }),
    toolDefinition({
      name: 'workflow_issue',
      description: 'Read one Linear issue by identifier (for example ENG-142), including its description, state, acceptance criteria text, and the previous and next issue in team number order.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier, such as ENG-142.' },
      },
      required: ['identifier'],
      async run(args) {
        const detail = await linearIssueDetail(args.identifier, { fresh: true })
        return pretty(detail)
      },
    }),
    toolDefinition({
      name: 'workflow_issue_create',
      description: 'Architect only: create an executable Linear issue in the configured team/project. The description should contain Goal, Context, Planning Baseline, Existing/Reuse, Change, Change Surface, Constraints, Implementation Notes, Acceptance Criteria, Dependencies and Follow-up.',
      properties: {
        title: { type: 'string', description: 'Issue title.' },
        description: { type: 'string', description: 'Full Markdown description, including testable acceptance criteria.' },
        priority: { type: 'number', description: 'Linear priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low.' },
        stateName: { type: 'string', description: 'Optional workflow state name, such as Todo.' },
      },
      required: ['title', 'description'],
      async run(args, exec) {
        requireRole(exec, ['architect'], 'workflow_issue_create')
        const workspace = callingWorkspace(exec)
        const settings = workspace ? await settingsForWorkspace(workspace) : defaultState().settings
        const issue = await linearCreateIssue({ ...args, workspace, settings })
        return pretty({ created: true, issue })
      },
    }),
    toolDefinition({
      name: 'workflow_issue_update',
      description: 'Architect only: update an existing Linear issue title, description, priority or workflow state.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier, such as ENG-142.' },
        title: { type: 'string', description: 'Replacement title.' },
        description: { type: 'string', description: 'Replacement Markdown description.' },
        priority: { type: 'number', description: 'Linear priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low.' },
        stateName: { type: 'string', description: 'Workflow state name to move the issue to.' },
      },
      required: ['identifier'],
      async run(args, exec) {
        requireRole(exec, ['architect'], 'workflow_issue_update')
        const issue = await linearUpdateIssue(args)
        return pretty({ updated: true, issue })
      },
    }),
    toolDefinition({
      name: 'workflow_git_tree',
      description: 'Read the current Git checkout: repository root, current branch, dirty state, local and remote branches, recent commits and the commit graph. Used by Architect for the GitHub branch tree.',
      properties: {},
      async run(_args, exec) {
        requireRole(exec, ['architect', 'builder', 'reviewer', 'viewer'], 'workflow_git_tree')
        const workspace = callingWorkspace(exec)
        return pretty(await gitInfo(workspace, { graph: true }))
      },
    }),
    toolDefinition({
      name: 'workflow_review_context',
      description: 'Builder/Reviewer: collect the implementation evidence for a review round — the Linear issue, Git status, working-tree diff and the committed diff of the current branch against its base (or the base you pass).',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier being reviewed.' },
        maxDiffChars: { type: 'number', description: 'Maximum diff characters to include (default 50000).' },
        base: { type: 'string', description: 'Optional base git ref for the committed diff, for example origin/main. Defaults to origin/HEAD, origin/main or origin/master when one exists.' },
      },
      required: ['identifier'],
      async run(args, exec) {
        requireRole(exec, ['builder', 'reviewer'], 'workflow_review_context')
        const workspace = callingWorkspace(exec)
        const issue = await linearIssueByIdentifier(args.identifier)
        const limit = Math.min(Math.max(Number(args.maxDiffChars ?? 50000), 2000), 120000)
        const diff = await gitDiff(workspace, limit)
        let committed = null
        if (workspace) {
          try {
            const root = (await git(workspace, ['rev-parse', '--show-toplevel'])).trim()
            const branch = (await git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '')).trim()
            const head = (await git(root, ['rev-parse', 'HEAD']).catch(() => '')).trim()
            const baseRef = String(args.base ?? '').trim() || await detectGitBase(root)
            if (baseRef) {
              try {
                const mergeBase = (await git(root, ['merge-base', baseRef, 'HEAD'])).trim()
                const [stat, committedDiff, log] = await Promise.all([
                  git(root, ['diff', `${mergeBase}..HEAD`, '--stat']).catch(() => ''),
                  git(root, ['diff', `${mergeBase}..HEAD`, '--no-color', '--no-ext-diff']).catch(() => ''),
                  git(root, ['log', '--oneline', `${mergeBase}..HEAD`]).catch(() => ''),
                ])
                const truncated = committedDiff.length > limit
                committed = {
                  base: baseRef,
                  mergeBase,
                  stat: stat.trimEnd(),
                  diff: truncated ? `${committedDiff.slice(0, limit)}\n...(diff truncated at ${limit} characters)` : committedDiff,
                  truncated,
                  commits: log.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
                }
              } catch (error) {
                committed = { base: baseRef, error: error.message }
              }
            }
            diff.branch = branch
            diff.head = head
          } catch {
            /* not a repository: the working-tree diff already says so */
          }
        }
        return pretty({ issue, git: { ...diff, committed } })
      },
    }),
    toolDefinition({
      name: 'workflow_bind_builder',
      description: 'Architect only: register a Linear issue for the next Builder session. After this tool returns, start a Builder from the workflow menu; the new Builder session binds to this issue automatically.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier to hand to the next Builder.' },
      },
      required: ['identifier'],
      async run(args, exec) {
        requireRole(exec, ['architect'], 'workflow_bind_builder')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        await withState(workspace, async (state) => {
          state.pendingBuilders = state.pendingBuilders.filter((item) => item !== args.identifier)
          state.pendingBuilders.push(args.identifier)
        })
        return pretty({
          pending: args.identifier,
          next: 'Ask the user to choose Workflow → New builder, then pick this issue (or run the Builder role from the workflow menu). The new Builder binds to it automatically.',
        })
      },
    }),
    toolDefinition({
      name: 'workflow_claim_issue',
      description: 'Builder only: bind this Builder session (including a Builder subagent started by Architect proxy mode) to the Linear issue identifier it is executing.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier, such as ENG-142.' },
      },
      required: ['identifier'],
      async run(args, exec) {
        requireRole(exec, ['builder'], 'workflow_claim_issue')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        const identifier = String(args?.identifier ?? '').trim()
        if (!parseIdentifier(identifier)) throw new WorkflowError(400, 'invalid-identifier', `"${identifier}" is not a Linear issue identifier such as ENG-142.`)
        const sessionId = String(exec.agent.session.id)
        await withState(workspace, async (state) => {
          for (const [key, value] of Object.entries(state.builders)) {
            if (key !== identifier && String(value?.sessionId) === sessionId) delete state.builders[key]
          }
          state.builders[identifier] = { sessionId, boundAt: Date.now(), title: null }
          state.pendingBuilders = state.pendingBuilders.filter((item) => item !== identifier)
        })
        return pretty({ bound: true, issueId: identifier, sessionId })
      },
    }),
    toolDefinition({
      name: 'workflow_delivery_state',
      description: 'Read the recorded delivery state of a Linear issue: the last acceptance verdict and report (from a Reviewer subagent) and the Builder session currently bound to it. Builder reads this at the start of a dispatched execution to pick up review failures.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier.' },
      },
      required: ['identifier'],
      async run(args, exec) {
        requireRole(exec, ['architect', 'builder', 'reviewer'], 'workflow_delivery_state')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        const identifier = String(args?.identifier ?? '').trim()
        const state = await loadState(workspace)
        return pretty({
          identifier,
          review: state.deliveries?.[identifier]?.review ?? null,
          builder: state.builders?.[identifier] ?? null,
        })
      },
    }),
    toolDefinition({
      name: 'workflow_record_review',
      description: 'Reviewer (or Architect after receiving a Reviewer verdict): record the acceptance verdict for an issue so Builder reads the required fixes on a retry. Records PASS, FAIL or BLOCKED plus a short report.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier.' },
        status: { type: 'string', enum: ['PASS', 'FAIL', 'BLOCKED'], description: 'Overall review verdict.' },
        report: { type: 'string', description: 'The full verdict text, including failures and required fixes.' },
      },
      required: ['identifier', 'status'],
      async run(args, exec) {
        requireRole(exec, ['reviewer', 'architect'], 'workflow_record_review')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        const identifier = String(args?.identifier ?? '').trim()
        const status = String(args?.status ?? '').toUpperCase()
        if (!['PASS', 'FAIL', 'BLOCKED'].includes(status)) throw new WorkflowError(400, 'bad-review-status', 'status must be PASS, FAIL or BLOCKED.')
        const report = String(args?.report ?? '').trim().slice(0, 20000)
        const saved = await withState(workspace, async (state) => {
          const previous = state.deliveries?.[identifier] ?? {}
          const round = (Number.isFinite(previous?.review?.round) ? previous.review.round : 0) + 1
          state.deliveries = state.deliveries || {}
          state.deliveries[identifier] = {
            ...previous,
            review: { status, report, round, recordedAt: Date.now() },
          }
          return state.deliveries[identifier].review
        })
        return pretty({ ok: true, identifier, review: saved })
      },
    }),
    toolDefinition({
      name: 'workflow_pr_status',
      description: 'Read the open GitHub pull request for the current branch (or a branch you pass) and the CI status of its head commit: check-runs plus commit statuses summarised as success, pending, failure or none.',
      properties: {
        identifier: { type: 'string', description: 'Optional Linear issue identifier, for context only.' },
        branch: { type: 'string', description: 'Optional branch name; defaults to the workspace checkout branch.' },
      },
      async run(args, exec) {
        requireRole(exec, ['architect', 'builder', 'reviewer'], 'workflow_pr_status')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        return pretty(await githubPullStatus(workspace, { branch: args?.branch }))
      },
    }),
    toolDefinition({
      name: 'workflow_pr_create',
      description: 'Builder (or Architect): create a GitHub pull request for the current branch, or return the already-open PR for it. The branch must already be pushed; the current branch must not be the base branch.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier the pull request implements.' },
        title: { type: 'string', description: 'Pull request title; defaults to the issue identifier.' },
        body: { type: 'string', description: 'Pull request body; defaults to "Implements <identifier>.".' },
        base: { type: 'string', description: 'Base branch; defaults to the repository default branch.' },
        branch: { type: 'string', description: 'Head branch; defaults to the workspace checkout branch.' },
        draft: { type: 'boolean', description: 'Open as a draft pull request.' },
      },
      required: ['identifier'],
      async run(args, exec) {
        requireRole(exec, ['architect', 'builder'], 'workflow_pr_create')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        return pretty(await githubCreatePull(workspace, args ?? {}))
      },
    }),
    toolDefinition({
      name: 'workflow_pr_merge',
      description: 'Architect only: after acceptance passed, wait for the open pull request\'s CI checks to pass and then merge it. Returns merged:true, or a structured reason (no-open-pr, ci-failed, timeout, merge-not-allowed, github-not-configured) without merging anything.',
      properties: {
        identifier: { type: 'string', description: 'Linear issue identifier being delivered.' },
        branch: { type: 'string', description: 'Optional branch name; defaults to the workspace checkout branch.' },
        timeoutMs: { type: 'number', description: 'Maximum wait for CI and mergeable state in milliseconds (default 600000, max 1800000).' },
        pollMs: { type: 'number', description: 'Polling interval in milliseconds (default 5000).' },
        mergeMethod: { type: 'string', enum: ['squash', 'merge', 'rebase'], description: 'GitHub merge method; defaults to squash.' },
      },
      required: ['identifier'],
      async run(args, exec) {
        requireRole(exec, ['architect'], 'workflow_pr_merge')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        return pretty(await githubWaitAndMerge(workspace, args ?? {}))
      },
    }),
    toolDefinition({
      name: 'workflow_brainstorm',
      description: 'Planner only: maintain the feature map shown in the workflow side panel. Call it after each substantive user turn: upsert the features, decisions, requirements, constraints and open questions you just discussed, then link the ones that relate. Keep labels to a few words and summaries to one or two sentences. Nodes are anchored to the current conversation turn automatically, so clicking one brings the user back to that part of the conversation.',
      properties: {
        op: {
          type: 'string',
          enum: ['upsert', 'link', 'drop', 'reset'],
          description: 'Default upsert: merge nodes and connect the listed edges. link adds edges only; drop removes nodes; reset clears the map.',
        },
        nodes: {
          type: 'array',
          description: 'Feature points to add or update. Match an existing node by id first, then by label.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Stable id from a previous call; omit for a new node.' },
              label: { type: 'string', description: 'Short feature name, a few words.' },
              summary: { type: 'string', description: 'One or two sentences with the substance.' },
              kind: { type: 'string', enum: ['idea', 'decision', 'requirement', 'constraint', 'question', 'out-of-scope'] },
              status: { type: 'string', enum: ['open', 'decided', 'parked', 'rejected'] },
              priority: { type: 'string', enum: ['now', 'next', 'later'] },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['label'],
          },
        },
        edges: {
          type: 'array',
          description: 'Relations between nodes, using ids or exact labels.',
          items: {
            type: 'object',
            properties: {
              from: { type: 'string' },
              to: { type: 'string' },
              kind: { type: 'string', enum: ['relates', 'blocks', 'derives', 'contradicts'] },
            },
            required: ['from', 'to'],
          },
        },
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Node ids or labels to remove when op=drop.',
        },
      },
      async run(args, exec) {
        requireRole(exec, ['planner'], 'workflow_brainstorm')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        const turn = currentTurn(exec)
        const sessionId = String(exec.agent.session.id)
        const result = await withState(workspace, async (state) => {
          const summary = applyBrainstormOperation(state, sessionId, args ?? {}, turn)
          const map = state.brainstorm[sessionId] ?? emptyBrainstorm()
          return {
            ...summary,
            map: map.nodes.slice(0, 80).map((node) => ({
              id: node.id,
              label: node.label,
              kind: node.kind,
              status: node.status,
              turn: node.turn,
            })),
          }
        })
        return pretty(result)
      },
    }),
    toolDefinition({
      name: 'workflow_project',
      description: 'Architect only: list, select, create or unlock the Linear project this workspace plans against. Selecting or creating a project locks the Architect side panel and every new issue to that project.',
      properties: {
        op: { type: 'string', enum: ['list', 'use', 'create', 'unlock'], description: 'Default list.' },
        projectId: { type: 'string', description: 'Linear project id for op=use.' },
        name: { type: 'string', description: 'Project name for op=create.' },
        description: { type: 'string', description: 'Optional project description for op=create.' },
        teamKey: { type: 'string', description: 'Team key for op=create, such as ENG. Defaults to the workspace team, then to the only visible team.' },
      },
      async run(args, exec) {
        requireRole(exec, ['architect'], 'workflow_project')
        const workspace = callingWorkspace(exec)
        if (!workspace) throw new Error('This session has no working directory.')
        const settings = await settingsForWorkspace(workspace)
        const op = String(args?.op ?? 'list')
        if (op === 'list') {
          const projects = await linearProjects(settings.linearTeamKey)
          return pretty({
            teamKey: settings.linearTeamKey,
            projectId: settings.linearProjectId,
            locked: Boolean(settings.linearProjectLocked),
            projects: projects.map((project) => ({
              id: project.id,
              name: project.name,
              progress: project.progress,
              state: project.state,
            })),
          })
        }
        if (op === 'use') {
          const projectId = String(args.projectId ?? '').trim()
          if (!projectId) throw new WorkflowError(400, 'project-id-required', 'Provide projectId for op=use.')
          const project = await linearProjectDetailCached(projectId)
          await withState(workspace, async (state) => {
            state.settings.linearProjectId = project.id
            state.settings.linearProjectName = project.name
            state.settings.linearProjectLocked = true
            if (!state.settings.linearTeamKey && project.teams[0]) state.settings.linearTeamKey = project.teams[0].key
          })
          return pretty({
            locked: true,
            project: { id: project.id, name: project.name, progress: project.progress, counts: project.counts, total: project.total },
          })
        }
        if (op === 'create') {
          const project = await linearCreateProject({
            name: args.name,
            description: args.description,
            teamKey: args.teamKey || settings.linearTeamKey,
            settings,
          })
          await withState(workspace, async (state) => {
            state.settings.linearProjectId = project.id
            state.settings.linearProjectName = project.name
            state.settings.linearProjectLocked = true
            if (!state.settings.linearTeamKey && project.teams[0]) state.settings.linearTeamKey = project.teams[0].key
          })
          return pretty({
            created: true,
            locked: true,
            project: { id: project.id, name: project.name, progress: project.progress },
            next: 'Create issues with workflow_issue_create; they land in this locked project.',
          })
        }
        if (op === 'unlock') {
          await withState(workspace, async (state) => {
            state.settings.linearProjectLocked = false
          })
          return pretty({ locked: false })
        }
        throw new WorkflowError(400, 'bad-project-op', 'op must be list, use, create or unlock.')
      },
    }),
  ]
  for (const tool of tools) {
    ctx.effect(() => ctx.tools.register(tool), `ai-dev-workflow: tool ${tool.name}`)
  }
}

/* ------------------------------------------------------------------ */
/* HTTP API                                                            */
/* ------------------------------------------------------------------ */

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(text)
}

async function readBody(req, limit = 128 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new WorkflowError(413, 'payload-too-large', 'Request body is too large.')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new WorkflowError(400, 'bad-json', 'Request body must be JSON.')
  }
}

async function handleApi(ctx, req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }
  const url = new URL(String(req.url), 'http://localhost')
  const path = url.pathname.slice(API_PREFIX.length) || '/'
  const query = url.searchParams

  try {
    if (req.method === 'GET' && path === '/health') {
      sendJson(res, 200, { ok: true, name: 'ai-dev-workflow', version: PLUGIN_VERSION, now: nowIso(), stateRoot: STATE_ROOT })
      return
    }
    if (req.method === 'GET' && path === '/session') {
      const sessionId = query.get('sessionId')
      const info = sessionInfo(sessionId)
      if (!info) {
        sendJson(res, 404, { error: { code: 'session-not-found', message: 'This session is not live.' } })
        return
      }
      const binding = await bindSession(info)
      const roles = info.workspace ? await listRoles(info.workspace) : null
      sendJson(res, 200, {
        ...info,
        binding,
        roles,
        providers: {
          linear: await credentialStatus('LINEAR_API_KEY'),
          github: await githubAuthStatus(),
        },
        updatedAt: nowIso(),
      })
      return
    }
    if (req.method === 'GET' && path === '/panel') {
      sendJson(res, 200, await panelForSession(query.get('sessionId')))
      return
    }
    if (req.method === 'GET' && path === '/roles') {
      const info = sessionInfo(query.get('sessionId'))
      if (!info?.workspace) {
        sendJson(res, 200, { planner: null, architect: null, builders: [] })
        return
      }
      sendJson(res, 200, await listRoles(info.workspace))
      return
    }
    if (req.method === 'POST' && path === '/role/prepare') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      if (!['planner', 'architect'].includes(body.role)) throw new WorkflowError(400, 'bad-role', 'role must be planner or architect.')
      const roles = await listRoles(info.workspace)
      const existing = roles[body.role]
      if (existing) {
        sendJson(res, 200, { sessionId: existing, create: false, preset: body.role })
        return
      }
      sendJson(res, 200, { sessionId: null, create: true, preset: body.role })
      return
    }
    if (req.method === 'POST' && path === '/builder/prepare') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      const identifier = String(body.issueId ?? '').trim()
      if (!parseIdentifier(identifier)) throw new WorkflowError(400, 'invalid-identifier', 'A Linear issue identifier such as ENG-142 is required.')
      const roles = await listRoles(info.workspace)
      const existing = roles.builders.find((item) => item.issueId === identifier)
      if (existing) {
        sendJson(res, 200, { sessionId: existing.sessionId, create: false, preset: 'builder', issueId: identifier })
        return
      }
      await withState(info.workspace, async (state) => {
        state.pendingBuilders = state.pendingBuilders.filter((item) => item !== identifier)
        state.pendingBuilders.push(identifier)
      })
      sendJson(res, 200, { sessionId: null, create: true, preset: 'builder', issueId: identifier })
      return
    }
    if (req.method === 'POST' && path === '/builder/bind') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      const identifier = String(body.issueId ?? '').trim()
      if (!parseIdentifier(identifier)) throw new WorkflowError(400, 'invalid-identifier', 'A Linear issue identifier is required.')
      await withState(info.workspace, async (state) => {
        state.builders[identifier] = { sessionId: info.id, boundAt: Date.now(), title: null }
        state.pendingBuilders = state.pendingBuilders.filter((item) => item !== identifier)
      })
      sendJson(res, 200, { ok: true, issueId: identifier })
      return
    }
    if (req.method === 'GET' && path === '/settings') {
      const info = sessionInfo(query.get('sessionId'))
      const workspace = info?.workspace ?? null
      const settings = workspace ? await settingsForWorkspace(workspace) : defaultState().settings
      sendJson(res, 200, {
        workspace,
        settings,
        credentials: {
          linear: await credentialStatus('LINEAR_API_KEY'),
          github: await githubAuthStatus(),
        },
        teams: await credentialStatus('LINEAR_API_KEY').configured ? await linearTeams().catch(() => []) : [],
      })
      return
    }
    if (req.method === 'POST' && path === '/settings') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      const saved = await withState(info.workspace, async (state) => {
        if (typeof body.linearTeamKey === 'string') state.settings.linearTeamKey = body.linearTeamKey.trim()
        if (typeof body.linearProjectId === 'string') state.settings.linearProjectId = body.linearProjectId.trim()
        if (typeof body.linearProjectName === 'string') state.settings.linearProjectName = body.linearProjectName.trim()
        return state.settings
      })
      sendJson(res, 200, { ok: true, settings: saved })
      return
    }
    if (req.method === 'POST' && path === '/credentials') {
      const body = await readBody(req)
      const provider = String(body.provider ?? '')
      if (provider === 'linear') await setSecret('LINEAR_API_KEY', body.token)
      else if (provider === 'github') await setSecret('GITHUB_TOKEN', body.token)
      else throw new WorkflowError(400, 'bad-provider', 'provider must be linear or github.')
      sendJson(res, 200, { ok: true, provider })
      return
    }
    if (req.method === 'DELETE' && path === '/credentials') {
      const provider = query.get('provider')
      if (provider === 'linear') await clearSecret('LINEAR_API_KEY')
      else if (provider === 'github') await clearSecret('GITHUB_TOKEN')
      else throw new WorkflowError(400, 'bad-provider', 'provider must be linear or github.')
      sendJson(res, 200, { ok: true, provider })
      return
    }
    if (req.method === 'GET' && path === '/linear/issues') {
      const info = sessionInfo(query.get('sessionId'))
      const workspace = info?.workspace ?? null
      const settings = workspace ? await settingsForWorkspace(workspace) : defaultState().settings
      const issues = await linearIssues({ settings, teamKey: query.get('teamKey') || undefined, first: Number(query.get('first') ?? 60) })
      sendJson(res, 200, { issues, teamKey: settings.linearTeamKey })
      return
    }
    if (req.method === 'GET' && path === '/linear/issue') {
      const identifier = query.get('identifier')
      if (!identifier) throw new WorkflowError(400, 'identifier-required', 'Provide identifier=ENG-142.')
      sendJson(res, 200, await linearIssueDetail(identifier))
      return
    }
    if (req.method === 'GET' && path === '/git') {
      const info = sessionInfo(query.get('sessionId'))
      sendJson(res, 200, await gitInfo(info?.cwd ?? null))
      return
    }
    if (req.method === 'GET' && path === '/git/diff') {
      const info = sessionInfo(query.get('sessionId'))
      sendJson(res, 200, await gitDiff(info?.cwd ?? null))
      return
    }
    if (req.method === 'POST' && path === '/git/init') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      const result = await initRepository(info.cwd || info.workspace)
      githubCache.clear()
      forgetGitInfo()
      sendJson(res, 200, { ok: true, root: result.root })
      return
    }
    if (req.method === 'POST' && path === '/git/remote') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      const url = await setOriginRemote(info.cwd || info.workspace, body.url)
      githubCache.clear()
      forgetGitInfo()
      sendJson(res, 200, { ok: true, url })
      return
    }
    if (req.method === 'GET' && path === '/brainstorm') {
      const sessionId = query.get('sessionId')
      const info = sessionInfo(sessionId)
      if (!info?.workspace) {
        sendJson(res, 200, { sessionId: sessionId ?? null, ...emptyBrainstorm(), hasSnapshot: false })
        return
      }
      const state = await loadState(info.workspace)
      const history = state.brainstormHistory?.[info.id]
      sendJson(res, 200, {
        sessionId: info.id,
        ...(state.brainstorm[info.id] ?? emptyBrainstorm()),
        hasSnapshot: Boolean(history && Array.isArray(history.nodes) && history.nodes.length > 0),
      })
      return
    }
    if (req.method === 'POST' && path === '/brainstorm/restore') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      const restored = await withState(info.workspace, async (state) => {
        const current = ensureBrainstorm(state, info.id)
        const snapshot = state.brainstormHistory?.[info.id]
        if (!snapshot || !Array.isArray(snapshot.nodes) || snapshot.nodes.length === 0) {
          throw new WorkflowError(409, 'no-snapshot', 'There is no previous version of this map to restore.')
        }
        const previous = JSON.parse(JSON.stringify(current))
        const next = normalizeBrainstorm(snapshot)
        next.revision = (current.revision ?? 0) + 1
        next.updatedAt = Date.now()
        state.brainstorm[info.id] = next
        state.brainstormHistory[info.id] = previous
        return { map: next, hasSnapshot: Array.isArray(previous.nodes) && previous.nodes.length > 0 }
      })
      sendJson(res, 200, { ok: true, ...restored })
      return
    }
    if (req.method === 'GET' && path === '/linear/projects') {
      const info = sessionInfo(query.get('sessionId'))
      const settings = info?.workspace ? await settingsForWorkspace(info.workspace) : defaultState().settings
      const teamKey = query.get('teamKey') || settings.linearTeamKey
      sendJson(res, 200, { teamKey, projects: await linearProjects(teamKey) })
      return
    }
    if (req.method === 'POST' && path === '/linear/project') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      if (body.unlock) {
        const saved = await withState(info.workspace, async (state) => {
          state.settings.linearProjectLocked = false
          return state.settings
        })
        sendJson(res, 200, { ok: true, settings: saved })
        return
      }
      const projectId = String(body.projectId ?? '').trim()
      if (!projectId) throw new WorkflowError(400, 'project-id-required', 'Provide projectId.')
      const project = await linearProjectDetailCached(projectId)
      const saved = await withState(info.workspace, async (state) => {
        state.settings.linearProjectId = project.id
        state.settings.linearProjectName = project.name
        state.settings.linearProjectLocked = true
        if (!state.settings.linearTeamKey && project.teams[0]) state.settings.linearTeamKey = project.teams[0].key
        return state.settings
      })
      sendJson(res, 200, { ok: true, settings: saved, project })
      return
    }
    if (req.method === 'POST' && path === '/linear/project/create') {
      const body = await readBody(req)
      const info = sessionInfo(body.sessionId)
      if (!info?.workspace) throw new WorkflowError(400, 'no-workspace', 'This session has no working directory.')
      const settings = await settingsForWorkspace(info.workspace)
      const project = await linearCreateProject({
        name: body.name,
        description: body.description,
        teamKey: body.teamKey || settings.linearTeamKey,
        settings,
      })
      const saved = await withState(info.workspace, async (state) => {
        state.settings.linearProjectId = project.id
        state.settings.linearProjectName = project.name
        state.settings.linearProjectLocked = true
        if (!state.settings.linearTeamKey && project.teams[0]) state.settings.linearTeamKey = project.teams[0].key
        return state.settings
      })
      sendJson(res, 200, { ok: true, project, settings: saved })
      return
    }
    if (req.method === 'POST' && path === '/github/detect') {
      const status = await githubAuthStatus(true)
      sendJson(res, 200, { ok: true, status })
      return
    }
    sendJson(res, 404, { error: { code: 'not-found', message: `Unknown workflow API path: ${path}` } })
  } catch (error) {
    const status = error instanceof WorkflowError ? error.status : 500
    const code = error instanceof WorkflowError ? error.code : 'workflow-error'
    sendJson(res, status, { error: { code, message: error.message } })
  }
}

/* ------------------------------------------------------------------ */
/* Plugin entry                                                        */
/* ------------------------------------------------------------------ */

let ctxRef = null

export function apply(ctx) {
  ctxRef = ctx
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: (req, res) => handleApi(ctx, req, res),
      }),
    'ai-dev-workflow: API routes',
  )
  registerWorkflowTools(ctx)
  ctx.logger?.info?.('ai-dev-workflow: host ready')
}
