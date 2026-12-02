/**
 * Client smoke test. No packages: a tiny hook runtime stands in for React, a
 * fake window/document provides timers and visibility, and fetch is stubbed.
 *
 * Run: npm test  (or node scripts/test-client.mjs)
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

// The bundle root is this script's parent directory, so the suite runs from any
// checkout instead of one hard-coded path.
const REPO = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '')

/* ---------------------------------------------------------------- */
/* Tiny hook runtime                                                 */
/* ---------------------------------------------------------------- */

let active = null
const captured = new Map()

function sameDeps(a, b) {
  if (!a || !b || a.length !== b.length) return false
  return a.every((value, index) => Object.is(value, b[index]))
}

function createElement(type, props, ...rest) {
  const children = rest.flat(Infinity)
  if (typeof type === 'function' && type.name) captured.set(type.name, type)
  return { type, props: { ...(props ?? {}), children } }
}

const React = {
  Fragment: Symbol('Fragment'),
  createElement,
  useState(initial) {
    const mount = active
    const index = mount.index++
    if (!(index in mount.hooks)) mount.hooks[index] = typeof initial === 'function' ? initial() : initial
    const set = (next) => {
      const value = typeof next === 'function' ? next(mount.hooks[index]) : next
      if (Object.is(value, mount.hooks[index])) return
      mount.hooks[index] = value
      mount.schedule()
    }
    return [mount.hooks[index], set]
  },
  useReducer(reducer, initial) {
    const mount = active
    const index = mount.index++
    if (!(index in mount.hooks)) mount.hooks[index] = initial
    const dispatch = (action) => {
      const value = reducer(mount.hooks[index], action)
      if (Object.is(value, mount.hooks[index])) return
      mount.hooks[index] = value
      mount.schedule()
    }
    return [mount.hooks[index], dispatch]
  },
  useRef(initial) {
    const mount = active
    const index = mount.index++
    if (!(index in mount.hooks)) mount.hooks[index] = { current: initial }
    return mount.hooks[index]
  },
  useCallback(fn, deps) {
    const mount = active
    const index = mount.index++
    const slot = mount.hooks[index]
    if (!slot || !sameDeps(slot.deps, deps)) mount.hooks[index] = { deps, fn }
    return mount.hooks[index].fn
  },
  useMemo(fn, deps) {
    const mount = active
    const index = mount.index++
    const slot = mount.hooks[index]
    if (!slot || !sameDeps(slot.deps, deps)) mount.hooks[index] = { deps, value: fn() }
    return mount.hooks[index].value
  },
  useEffect(fn, deps) {
    const mount = active
    const index = mount.index++
    const slot = mount.hooks[index]
    if (slot && sameDeps(slot.deps, deps)) return
    mount.hooks[index] = { deps }
    mount.pending.push({ index, fn, deps })
  },
}

function mount(Component, initialProps) {
  const inst = {
    hooks: [],
    index: 0,
    pending: [],
    cleanups: {},
    props: initialProps,
    scheduled: false,
    mounted: true,
    tree: null,
  }
  const schedule = () => {
    if (!inst.mounted || inst.scheduled) return
    inst.scheduled = true
    queueMicrotask(() => {
      inst.scheduled = false
      if (inst.mounted) inst.render()
    })
  }
  inst.schedule = schedule
  inst.render = () => {
    active = inst
    inst.index = 0
    inst.pending = []
    const previous = active
    let tree
    try {
      tree = Component(inst.props)
    } finally {
      active = previous
    }
    for (const effect of inst.pending) {
      const existing = inst.cleanups[effect.index]
      if (existing) existing()
      delete inst.cleanups[effect.index]
      const cleanup = effect.fn()
      if (typeof cleanup === 'function') inst.cleanups[effect.index] = cleanup
    }
    inst.tree = tree
    return tree
  }
  inst.render()
  return {
    get tree() {
      return inst.tree
    },
    update(nextProps) {
      Object.assign(inst.props, nextProps)
      inst.render()
    },
    rerender: () => inst.render(),
    unmount() {
      inst.mounted = false
      for (const cleanup of Object.values(inst.cleanups)) cleanup()
      inst.cleanups = {}
    },
  }
}

/* ---------------------------------------------------------------- */
/* Fake browser                                                      */
/* ---------------------------------------------------------------- */

const timers = new Map()
let timerSeq = 1
const domListeners = new Map()
const sandboxWindow = {
  setInterval(fn, ms) {
    const id = timerSeq++
    timers.set(id, { fn, ms })
    return id
  },
  clearInterval(id) {
    timers.delete(id)
  },
  setTimeout(fn, ms) {
    return setTimeout(fn, ms)
  },
  clearTimeout(id) {
    return clearTimeout(id)
  },
  requestAnimationFrame(fn) {
    return setTimeout(() => fn(Date.now()), 4)
  },
  cancelAnimationFrame(id) {
    clearTimeout(id)
  },
  localStorage: (() => {
    const store = new Map()
    return {
      getItem(key) {
        return store.has(String(key)) ? store.get(String(key)) : null
      },
      setItem(key, value) {
        store.set(String(key), String(value))
      },
      removeItem(key) {
        store.delete(String(key))
      },
      clear() {
        store.clear()
      },
    }
  })(),
  open() {},
  addEventListener() {},
  removeEventListener() {},
  __ModuleLoader__: { load: (definition) => {
    packaged.push(definition)
  } },
}
const packaged = []

// Minimal stand-in for the document root so the role tint can be driven.
const htmlElement = {
  attributes: {},
  style: {
    values: {},
    setProperty(name, value) {
      this.values[name] = String(value)
    },
    removeProperty(name) {
      delete this.values[name]
    },
  },
  setAttribute(name, value) {
    this.attributes[name] = String(value)
  },
  getAttribute(name) {
    return name in this.attributes ? this.attributes[name] : null
  },
  removeAttribute(name) {
    delete this.attributes[name]
  },
}

// Conversation regions the document exposes, newest first is irrelevant: one is
// visible at a time and `getClientRects` decides which.
let conversationNodes = []

const injectedStyles = []

const sandboxDocument = {
  visibilityState: 'visible',
  documentElement: htmlElement,
  body: { tagName: 'BODY' },
  querySelectorAll(selector) {
    return selector === '[data-conversation-content]' ? conversationNodes : []
  },
  head: {
    appendChild(node) {
      if (node && typeof node.textContent === 'string') injectedStyles.push(node.textContent)
    },
    removeChild() {},
  },
  createElement() {
    return { dataset: {}, textContent: '', remove() {} }
  },
  addEventListener(type, fn) {
    if (!domListeners.has(type)) domListeners.set(type, new Set())
    domListeners.get(type).add(fn)
  },
  removeEventListener(type, fn) {
    domListeners.get(type)?.delete(fn)
  },
}

const fetchCalls = []
let fetchImpl = async () => ({ status: 200, body: {} })

globalThis.fetch = async (url) => {
  const text = String(url)
  fetchCalls.push(text)
  const reply = await fetchImpl(text)
  return {
    ok: reply.status >= 200 && reply.status < 300,
    status: reply.status,
    async json() {
      return reply.body
    },
  }
}

function tick() {
  for (const { fn } of [...timers.values()]) fn()
}

function dispatchVisibility() {
  for (const fn of [...(domListeners.get('visibilitychange') ?? [])]) fn()
}

const source = await readFile(join(REPO, 'client.js'), 'utf8')
const sandbox = {
  window: sandboxWindow,
  requestAnimationFrame: sandboxWindow.requestAnimationFrame,
  cancelAnimationFrame: sandboxWindow.cancelAnimationFrame,
  document: sandboxDocument,
  fetch: globalThis.fetch,
  console,
  setTimeout,
  clearTimeout,
  queueMicrotask,
  Date,
  Math,
  JSON,
  Object,
  Array,
  Set,
  Map,
  WeakMap,
  Symbol,
  Promise,
  String,
  Number,
  Boolean,
  Error,
}
vm.createContext(sandbox)
vm.runInContext(source, sandbox, { filename: 'client.js' })

const definition = packaged[0]
const moduleExports = definition.factory((id) => {
  if (id === 'react') return React
  if (id === 'react-dom') return { createPortal: (node) => node }
  return {}
})

/* ---------------------------------------------------------------- */
/* Plugin context                                                    */
/* ---------------------------------------------------------------- */

const slots = new Map()
const ctx = {
  locale: {
    bind: () => (key, vars) => {
      const raw = key
      return vars ? raw.replace(/\{(\w+)\}/g, (_, name) => (vars[name] ?? '')) : raw
    },
    register: () => () => {},
  },
  effect(fn) {
    const dispose = fn()
    return typeof dispose === 'function' ? dispose : () => {}
  },
  slots: {
    inject: (_name, register) => {
      register()
      return () => {}
    },
    register: (config, Component) => {
      slots.set(`${config.name}#${config.id ?? config.key ?? ''}`, Component)
      return () => {}
    },
  },
  sidebarRightTabs: { register: () => () => {} },
  sidebarRight: { openTab() {} },
  uiWorkspace: { startSession() {}, openSession() {} },
}

moduleExports.apply(ctx)

/* ---------------------------------------------------------------- */
/* Assertions                                                        */
/* ---------------------------------------------------------------- */

const results = []
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${!condition && detail ? `  -> ${detail}` : ''}`)
}

function texts(node, out = []) {
  if (node === null || node === undefined || node === false) return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) texts(child, out)
    return out
  }
  if (node.props) texts(node.props.children, out)
  return out
}

function elements(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) elements(child, out)
    return out
  }
  if (node.type) out.push(node)
  if (node.props) elements(node.props.children, out)
  return out
}

const PanelBody = slots.get('sidebar.right.pane.tab#@local/dsh-ai-dev-workflow')
const Banner = slots.get('conversation.input.dock#ai-dev-workflow-issue-banner')
const PanelTitle = slots.get('sidebar.right.pane.tab.title#@local/dsh-ai-dev-workflow')
const Hero = slots.get('conversation.hero.options#ai-dev-workflow-launcher')
const Badge = slots.get('conversation.session.header.actions#ai-dev-workflow-role')

check('client module registers every slot', Boolean(PanelBody && Banner && PanelTitle && Hero && Badge && slots.size >= 5), [...slots.keys()].join(','))

/* ---------------------------------------------------------------- */
/* Agent glyphs: the embedded copies must be the artwork in icons/   */
/* ---------------------------------------------------------------- */

const glyphFiles = { planner: 'planner.svg', architect: 'architect.svg', builder: 'builder.svg' }
const ROLE_COLOURS = { planner: '#22d3ee', architect: '#f59e0b', builder: '#34d399' }

for (const [role, file] of Object.entries(glyphFiles)) {
  const svg = await readFile(join(REPO, 'icons', file), 'utf8')
  const paths = [...svg.matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((match) => match[1])
  check(`${role} glyph keeps every path from icons/${file}`, paths.length > 0 && paths.every((path) => source.includes(path)), `${paths.length} paths`)
}

const hero = mount(Hero, { sessionId: 's1', t: ctx.locale.bind('x'), startRole: async () => {} })
// Rendering the hero is what first reaches the shared glyph component.
const AgentIcon = captured.get('AgentIcon')
check('agent glyph component was reached', Boolean(AgentIcon))

const heroGlyphs = elements(hero.tree).filter((element) => element.type === AgentIcon)
check(
  'hero renders one glyph per workflow mode',
  heroGlyphs.length === 3 && heroGlyphs.map((element) => element.props.role).join(',') === 'planner,architect,builder',
  heroGlyphs.map((element) => element.props.role).join(','),
)
check(
  'hero glyphs are icon-sized, not dots',
  heroGlyphs.every((element) => element.props.size === 15) && !elements(hero.tree).some((element) => element.props?.className === 'adw-dot'),
  heroGlyphs.map((element) => element.props.size).join(','),
)
const heroPills = elements(hero.tree).filter((element) => element.props?.className === 'adw-hero-pill')
check(
  'hero pills carry no border or background',
  heroPills.length === 3 && heroPills.every((pill) => !('border' in (pill.props.style ?? {})) && !('borderColor' in (pill.props.style ?? {})) && !('background' in (pill.props.style ?? {}))),
  JSON.stringify(heroPills[0]?.props.style),
)
check('hero still shows the mode names', ['Planner', 'Architect', 'Builder'].every((name) => texts(hero.tree).join(' ').includes(name)))

const refusedHero = mount(Hero, {
  sessionId: 's1',
  t: ctx.locale.bind('x'),
  startRole: async () => {
    throw new Error('the host refused the start')
  },
})
const refusedPill = elements(refusedHero.tree).find((element) => element.props?.className === 'adw-hero-pill')
refusedPill.props.onClick()
await new Promise((resolve) => setTimeout(resolve, 5))
check(
  'a refused start shows its reason instead of doing nothing',
  texts(refusedHero.tree).join(' ').includes('the host refused the start'),
  texts(refusedHero.tree).join(' ').slice(0, 160),
)

/* --- starting an agent: switch the blank session, reopen, or create --- */

const startWorkflowRole = sandboxWindow.__adwStartWorkflowRole
check('start flow is reachable', typeof startWorkflowRole === 'function')
check(
  'the Host preset RPC is reached without hard-declaring it',
  source.includes("ctx.get('remote.agentPresets')") && source.includes("'uiWorkspace', 'remote'"),
  'a hard inject of the sub-service would stop the plugin activating on profiles without it',
)

if (typeof startWorkflowRole === 'function') {
  const trace = []
  const deps = (overrides = {}) => ({
    sessionId: 'cur',
    role: overrides.role ?? 'planner',
    selectPreset: async (id, role) => {
      trace.push(`select:${id}:${role}`)
      return overrides.selected !== false
    },
    prepare: async (id, role) => {
      trace.push(`prepare:${id}:${role}`)
      return overrides.prepared ?? { sessionId: 'other', create: false }
    },
    openSession: (id) => trace.push(`open:${id}`),
    createSession: (preset) => trace.push(`create:${preset}`),
  })

  trace.length = 0
  let outcome = await startWorkflowRole(deps({ selected: true }))
  check(
    'a blank session takes the preset in place (no new session)',
    outcome === 'selected' && trace.join(',') === 'select:cur:planner',
    `${outcome} ${trace.join(',')}`,
  )

  trace.length = 0
  outcome = await startWorkflowRole(deps({ selected: false, prepared: { sessionId: 'canonical', create: false } }))
  check(
    'a refused swap opens the canonical session',
    outcome === 'opened' && trace.includes('open:canonical') && !trace.some((step) => step.startsWith('create')),
    `${outcome} ${trace.join(',')}`,
  )

  trace.length = 0
  outcome = await startWorkflowRole(deps({ selected: false, prepared: { sessionId: null, create: true } }))
  check(
    'no canonical session creates one with the preset',
    outcome === 'created' && trace.includes('create:planner'),
    `${outcome} ${trace.join(',')}`,
  )

  trace.length = 0
  outcome = await startWorkflowRole(deps({ role: 'builder' }))
  check(
    'builder always opens a new issue-scoped session',
    outcome === 'created' && trace.join(',') === 'create:builder',
    `${outcome} ${trace.join(',')}`,
  )
}

if (AgentIcon) {
  for (const [role, colour] of Object.entries(ROLE_COLOURS)) {
    const glyph = mount(AgentIcon, { role, size: 14 }).tree
    const glyphPaths = elements(glyph).filter((element) => element.type === 'path')
    const [, , viewWidth, viewHeight] = glyph.props.viewBox.split(' ').map(Number)
    const expectedWidth = Math.round(((14 * viewWidth) / viewHeight) * 100) / 100
    check(
      `${role} glyph renders its paths at the right scale`,
      glyph.type === 'svg' && glyphPaths.length === 3 && glyphPaths.every((element) => element.props.fill === 'currentColor')
        && glyph.props.height === 14 && Math.abs(glyph.props.width - expectedWidth) < 0.01,
      `${glyph.props.viewBox} -> ${glyph.props.width}x${glyph.props.height}, paths=${glyphPaths.length}`,
    )
    check(`${role} glyph is tinted with the role colour`, glyph.props.style?.color === colour, glyph.props.style?.color)
  }
  const fallback = mount(AgentIcon, { role: 'reviewer', size: 14 }).tree
  check('roles without artwork fall back to the colour dot', fallback.type === 'span' && fallback.props.className === 'adw-dot', String(fallback.props?.className))
}

const builderPanel = {
  sessionId: 's1',
  role: 'builder',
  roleLabel: 'Builder',
  preset: 'builder',
  workspace: REPO,
  cwd: REPO,
  workspaceName: 'repo',
  isRoot: true,
  roles: { planner: null, architect: null, builders: [] },
  settings: {},
  providers: { linear: { configured: true }, github: { configured: true } },
  issue: {
    identifier: 'PD-137',
    title: 'Issue 137',
    description: '## Acceptance Criteria\n- [x] a\n- [ ] b',
    state: { name: 'Todo', group: 'Todo', color: '#abc' },
    priorityLabel: 'High',
    labels: [],
    url: 'https://linear.app/x',
  },
  previous: { identifier: 'PD-136', title: 'prev', url: 'https://linear.app/136' },
  next: null,
  issueId: 'PD-137',
  linear: { configured: true, error: null },
}

fetchImpl = async (url) => {
  if (url.includes('/panel?sessionId=s1')) return { status: 200, body: builderPanel }
  if (url.includes('/session?sessionId=s1')) return { status: 200, body: { id: 's1', role: 'builder', workspace: REPO } }
  return { status: 200, body: {} }
}

const body = mount(PanelBody, { sessionId: 's1', t: ctx.locale.bind('x'), saveCredential: async () => {}, clearCredential: async () => {} })
await new Promise((resolve) => setTimeout(resolve, 5))

const panelCalls = () => fetchCalls.filter((url) => url.includes('/panel')).length
const sessionCalls = () => fetchCalls.filter((url) => url.includes('/session')).length

check('panel body fetches its data once', panelCalls() === 1, String(panelCalls()))
const panelPassesIssue = () => elements(body.tree).some((element) => element.props?.data?.issue?.identifier === 'PD-137')
check('panel body hands the bound issue to its role panel', panelPassesIssue())

const banner = mount(Banner, { sessionId: 's1', t: ctx.locale.bind('x'), openPanel: () => {} })
await new Promise((resolve) => setTimeout(resolve, 5))

check('banner learns the role from /session', sessionCalls() === 1, String(sessionCalls()))
check('banner shares the panel poll instead of adding one', panelCalls() === 1, `${panelCalls()} panel calls`)
check('banner renders the issue key', texts(banner.tree).join(' ').includes('PD-137'))

/* --- the same glyph is used by the header badge and the role chip --- */

const RoleChip = captured.get('RoleChip')

const badgeView = mount(Badge, {
  sessionId: 's1',
  t: ctx.locale.bind('x'),
  openPanel: () => {},
  prepareRole: async () => ({ sessionId: null, create: false }),
  prepareBuilder: async () => ({}),
})
const badgeTrigger = elements(badgeView.tree).find((element) => element.props?.className === 'adw-badge')
check('header badge shows the glyph', Boolean(badgeTrigger) && elements(badgeTrigger).some((element) => element.type === AgentIcon), JSON.stringify(badgeTrigger?.props?.children?.length))
check(
  'header badge keeps the role colour and drops the box',
  badgeTrigger?.props?.style?.color === ROLE_COLOURS.builder && !('background' in (badgeTrigger?.props?.style ?? {})) && !('borderColor' in (badgeTrigger?.props?.style ?? {})),
  JSON.stringify(badgeTrigger?.props?.style),
)

if (RoleChip) {
  const chip = mount(RoleChip, { role: 'architect', label: 'Architect', issueId: 'PD-137' })
  const chipSvg = elements(chip.tree).some((element) => element.type === AgentIcon)
  check('role chip shows the glyph, not a dot', chipSvg && !elements(chip.tree).some((element) => element.props?.className === 'adw-dot'))
  check(
    'role chip has no background or border',
    !('background' in (chip.tree.props.style ?? {})) && !('borderColor' in (chip.tree.props.style ?? {})) && !('border' in (chip.tree.props.style ?? {})),
    JSON.stringify(chip.tree.props.style),
  )
  check('role chip keeps the role colour and the issue key', chip.tree.props.style?.color === ROLE_COLOURS.architect && texts(chip.tree).join(' ').includes('PD-137'))
} else {
  check('role chip component was reached', false, 'RoleChip never rendered')
}

tick()
await new Promise((resolve) => setTimeout(resolve, 5))
check('one timer tick makes one shared panel request', panelCalls() === 2, `${panelCalls()} panel calls`)

sandboxDocument.visibilityState = 'hidden'
tick()
await new Promise((resolve) => setTimeout(resolve, 5))
check('a hidden tab polls nothing', panelCalls() === 2, `${panelCalls()} panel calls`)

sandboxDocument.visibilityState = 'visible'
dispatchVisibility()
await new Promise((resolve) => setTimeout(resolve, 5))
check('becoming visible refreshes immediately', panelCalls() === 3, `${panelCalls()} panel calls`)

/* --- P1-2: a failed refresh is visible --- */

const beforeFail = panelCalls()
fetchImpl = async (url) => {
  if (url.includes('/panel?sessionId=s1')) return { status: 500, body: { error: { message: 'boom' } } }
  if (url.includes('/session?sessionId=s1')) return { status: 200, body: { id: 's1', role: 'builder', workspace: REPO } }
  return { status: 200, body: {} }
}
tick()
await new Promise((resolve) => setTimeout(resolve, 5))
const failedText = texts(body.tree).join(' ')
check('failed refresh was attempted', panelCalls() === beforeFail + 1, String(panelCalls()))
check('failed refresh shows an error card', failedText.includes('common.refreshFailed') && failedText.includes('boom'), failedText.slice(0, 160))
check('failed refresh marks the footer stale', failedText.includes('common.stale'))
check('failed refresh keeps the last good data', panelPassesIssue())

/* --- banner must not poll /panel for a plain conversation --- */

fetchCalls.length = 0
fetchImpl = async (url) => {
  if (url.includes('/session?sessionId=s2')) return { status: 200, body: { id: 's2', role: null, workspace: REPO } }
  return { status: 200, body: {} }
}
const plainBanner = mount(Banner, { sessionId: 's2', t: ctx.locale.bind('x'), openPanel: () => {} })
await new Promise((resolve) => setTimeout(resolve, 5))
tick()
await new Promise((resolve) => setTimeout(resolve, 5))
const plainCalls = fetchCalls.filter((url) => url.includes('s2'))
check('plain conversation polls /session only', plainCalls.length > 0 && plainCalls.every((url) => !url.includes('/panel')), plainCalls.join(','))
check('plain conversation renders no banner', plainBanner.tree === null, JSON.stringify(plainBanner.tree))

/* --- P1-1: Architect sees a Linear read failure --- */

const ArchitectPanel = (() => {
  const archPanelData = {
    sessionId: 's3',
    role: 'architect',
    roleLabel: 'Architect',
    workspace: REPO,
    cwd: REPO,
    workspaceName: 'repo',
    roles: { planner: null, architect: null, builders: [] },
    settings: {},
    providers: { linear: { configured: true }, github: { configured: true } },
    git: { isRepo: true, root: REPO, branch: 'main', head: 'abc123', branches: [], commits: [], dirty: false, dirtyCount: 0, ahead: 0, behind: 0 },
    github: { configured: true, repo: null, pulls: [], error: null },
    linear: { configured: true, teamKey: 'PD', needsTeam: false, project: null, projects: [], projectLocked: false, error: 'Linear exploded' },
  }
  fetchImpl = async (url) => {
    if (url.includes('/panel?sessionId=s3')) return { status: 200, body: archPanelData }
    if (url.includes('/session?sessionId=s3')) return { status: 200, body: { id: 's3', role: 'architect', workspace: REPO } }
    return { status: 200, body: {} }
  }
  const host = mount(PanelBody, { sessionId: 's3', t: ctx.locale.bind('x'), saveCredential: async () => {}, clearCredential: async () => {} })
  host.rerender()
  return host
})()

await new Promise((resolve) => setTimeout(resolve, 5))
const ArchitectPanelComponent = captured.get('ArchitectPanel')
check('architect panel component was reached', Boolean(ArchitectPanelComponent))

if (ArchitectPanelComponent) {
  const arch = mount(ArchitectPanelComponent, {
    sessionId: 's3',
    data: {
      linear: { configured: true, teamKey: 'PD', needsTeam: false, project: null, projects: [], projectLocked: false, error: 'Linear exploded' },
      git: { isRepo: true, root: REPO, branch: 'main', head: 'abc', branches: [], commits: [] },
      github: { configured: true, pulls: [], repo: null, error: null },
      providers: { linear: { configured: true }, github: { configured: true } },
    },
    t: ctx.locale.bind('x'),
    busy: false,
    saveSettings: async () => {},
    saveCred: async () => {},
    clearCred: async () => {},
    reload: async () => {},
  })
  const segmented = elements(arch.tree).find((element) => Array.isArray(element.props?.options))
  check(
    'architect panel renders both tabs',
    segmented?.props.options.map((option) => option.label).join(',') === 'architect.tabLinear,architect.tabGit',
    JSON.stringify(segmented?.props.options.map((option) => option.label)),
  )

  const ArchitectLinear = captured.get('ArchitectLinear')
  check('linear tab component was reached', Boolean(ArchitectLinear))
  if (ArchitectLinear) {
    const linearProps = {
      sessionId: 's3',
      data: { providers: { linear: { configured: true } } },
      t: ctx.locale.bind('x'),
      busy: false,
      saveSettings: async () => {},
      saveCred: async () => {},
      clearCred: async () => {},
      reload: async () => {},
      issuesOpen: false,
      setIssuesOpen: () => {},
    }
    const failing = mount(ArchitectLinear, {
      ...linearProps,
      linear: { configured: true, teamKey: 'PD', needsTeam: false, project: null, projects: [], projectLocked: false, error: 'Linear exploded' },
    })
    const failingText = texts(failing.tree).join(' ')
    check('Architect Linear failure is rendered', failingText.includes('linear.readFailed') && failingText.includes('Linear exploded'), failingText.slice(0, 200))

    const notConfigured = mount(ArchitectLinear, { ...linearProps, linear: { configured: false } })
    const notConfiguredText = texts(notConfigured.tree).join(' ')
    check('not-configured Linear still shows the connect card', notConfiguredText.includes('linear.connectHint'), notConfiguredText.slice(0, 160))

    /* --- P1-3: credential notice uses an explicit kind --- */

    const CredentialCard = captured.get('CredentialCard')
    check('credential card component was reached', Boolean(CredentialCard))
    if (CredentialCard) {
      const ok = mount(CredentialCard, {
        provider: 'linear',
        status: { configured: false, source: null },
        onSave: async () => {},
        onClear: async () => {},
        t: ctx.locale.bind('x'),
      })
      const input = elements(ok.tree).find((element) => element.type === 'input')
      input.props.onChange({ target: { value: 'lin_api_x' } })
      ok.rerender()
      const saveButton = elements(ok.tree).find((element) => element.type === 'button' && element.props.className?.includes('adw-btn-primary'))
      await saveButton.props.onClick()
      await new Promise((resolve) => setTimeout(resolve, 5))
      const savedClass = elements(ok.tree).find((element) => element.props?.className?.includes('adw-ok') && element.type === 'div')
      check('saved credential renders as success, not error', Boolean(savedClass), JSON.stringify(texts(ok.tree).join(' ')))

      const bad = mount(CredentialCard, {
        provider: 'linear',
        status: { configured: false, source: null },
        onSave: async () => {
          throw new Error('rejected key')
        },
        onClear: async () => {},
        t: ctx.locale.bind('x'),
      })
      const badInput = elements(bad.tree).find((element) => element.type === 'input')
      badInput.props.onChange({ target: { value: 'lin_api_x' } })
      bad.rerender()
      const badSave = elements(bad.tree).find((element) => element.type === 'button' && element.props.className?.includes('adw-btn-primary'))
      await badSave.props.onClick()
      await new Promise((resolve) => setTimeout(resolve, 5))
      const errNode = elements(bad.tree).find((element) => element.props?.className === 'adw-error')
      check('failed credential save renders as an error', Boolean(errNode), JSON.stringify(texts(bad.tree).join(' ')))
    }
  }
}

// One rendered conversation region, as the tint controller reads it.
function conversation(sessionId, visible = true, phase = 'active') {
  return {
    getAttribute: (name) => (name === 'data-conversation-session' ? sessionId : null),
    getClientRects: () => (visible ? [{}] : []),
    closest: (selector) => (selector === '[data-phase]'
      ? { getAttribute: (name) => (name === 'data-phase' ? phase : null) }
      : null),
  }
}

/* ---------------------------------------------------------------- */
/* Role tint: the agent colour on the conversation column and panel  */
/* ---------------------------------------------------------------- */

const tint = sandboxWindow.__adwTint
check('role tint controller is installed', Boolean(tint && typeof tint.sync === 'function'))

const injectedCss = injectedStyles.join('\n')
check(
  'the wash covers the conversation phases',
  injectedCss.length > 0
    && ["[data-phase='hero']", "[data-phase='settling']", "[data-phase='active']"]
      .every((selector) => injectedCss.includes(`html[data-adw-role] ${selector}`)),
  'a conversation phase selector is missing',
)
check(
  'the wash is applied once per region',
  !/\[data-sidebar-right-session\][^{]*\{[^}]*linear-gradient/.test(injectedCss)
    && !/linear-gradient[^}]*\}[^{]*\[data-sidebar-right-session\]/.test(injectedCss),
  'the panel must not get the gradient on top of its own mixed background, or it renders two shades darker',
)
check(
  'tint never targets the left sidebar',
  !/html\[data-adw-role\][^{]*\[data-sidebar-(?!right)[a-z-]+\]/.test(injectedCss),
  'a left-sidebar selector slipped in',
)
check(
  'the wash never replaces the app background colour',
  injectedCss.includes('linear-gradient(var(--adw-wash') && !/html\[data-adw-role\][^{]*\{[^}]*background-color/.test(injectedCss),
  'a background-color override can make the page translucent and reveal a neighbouring pane',
)
check(
  'the workflow panel stays opaque and takes the same tint',
  /\.adw-panel \{[^}]*background:color-mix\(in srgb, var\(--dsw-alias-bg-base\), var\(--adw-tint-color, var\(--dsw-alias-bg-base\)\) var\(--adw-tint-alpha, 0%\)\)/.test(injectedCss),
  'the panel must mix over the base, never become transparent',
)

if (tint) {
  fetchImpl = async (url) => {
    if (url.includes('/session?sessionId=s1')) return { status: 200, body: { id: 's1', role: 'builder' } }
    if (url.includes('/session?sessionId=s2')) return { status: 200, body: { id: 's2', role: 'architect' } }
    if (url.includes('/session?sessionId=s3')) return { status: 200, body: { id: 's3', role: null } }
    return { status: 200, body: {} }
  }

  conversationNodes = [conversation('s1')]
  await tint.sync()
  check(
    'a Builder conversation washes the page with the Builder colour',
    htmlElement.attributes['data-adw-role'] === 'builder'
      && htmlElement.style.values['--adw-tint-color'] === 'rgb(52 211 153)'
      && htmlElement.style.values['--adw-tint-alpha'] === '3%'
      && htmlElement.style.values['--adw-wash'] === 'rgba(52, 211, 153, 0.03)',
    JSON.stringify({ role: htmlElement.attributes['data-adw-role'], style: htmlElement.style.values }),
  )

  conversationNodes = [conversation('s2')]
  await tint.sync()
  check(
    'switching agent changes the wash',
    htmlElement.attributes['data-adw-role'] === 'architect' && htmlElement.style.values['--adw-tint-color'] === 'rgb(245 158 11)',
    JSON.stringify(htmlElement.style.values),
  )

  conversationNodes = [conversation('s3')]
  await tint.sync()
  check(
    'a plain conversation gets no wash',
    !('data-adw-role' in htmlElement.attributes) && !('--adw-tint-color' in htmlElement.style.values),
    JSON.stringify({ attributes: htmlElement.attributes, style: htmlElement.style.values }),
  )

  conversationNodes = [conversation('s1', false), conversation('s2', true)]
  await tint.sync()
  check('only the visible conversation decides the wash', htmlElement.attributes['data-adw-role'] === 'architect', JSON.stringify(htmlElement.attributes))

  let s4Calls = 0
  fetchImpl = async (url) => {
    if (!url.includes('sessionId=s4')) return { status: 200, body: {} }
    s4Calls += 1
    return s4Calls === 1
      ? { status: 404, body: { error: { code: 'session-not-found', message: 'not live yet' } } }
      : { status: 200, body: { id: 's4', role: 'planner' } }
  }
  conversationNodes = [conversation('s4')]
  await tint.sync()
  check(
    'a brand-new session retries until it is live',
    htmlElement.attributes['data-adw-role'] === 'planner' && s4Calls === 2,
    JSON.stringify({ role: htmlElement.attributes['data-adw-role'], calls: s4Calls }),
  )

  tint.dispose()
  check(
    'disposing the plugin restores the base colour',
    !('data-adw-role' in htmlElement.attributes) && !('--adw-wash' in htmlElement.style.values),
    JSON.stringify({ attributes: htmlElement.attributes, style: htmlElement.style.values }),
  )
}

/* ---------------------------------------------------------------- */
/* In-place preset switch, and feature-map label layout               */
/* ---------------------------------------------------------------- */

const createTint = sandboxWindow.__adwTest && sandboxWindow.__adwTest.createRoleTint
check('tint factory is reachable for tests', typeof createTint === 'function')

if (typeof createTint === 'function') {
  const root = {
    attributes: {},
    style: {
      values: {},
      setProperty(name, value) {
        this.values[name] = String(value)
      },
      removeProperty(name) {
        delete this.values[name]
      },
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value)
    },
    getAttribute(name) {
      return name in this.attributes ? this.attributes[name] : null
    },
    removeAttribute(name) {
      delete this.attributes[name]
    },
  }
  let roleNow = null
  const blankTint = createTint({
    document: { documentElement: root, querySelectorAll: sandboxDocument.querySelectorAll },
    request: async () => ({ role: roleNow }),
    refreshMs: 0,
  })
  conversationNodes = [conversation('s5', true, 'hero')]
  await blankTint.sync()
  check('a blank conversation with no agent stays plain', !('data-adw-role' in root.attributes), JSON.stringify(root.attributes))

  roleNow = 'planner'
  await blankTint.sync()
  check(
    'switching the preset in place repaints the wash',
    root.attributes['data-adw-role'] === 'planner' && root.style.values['--adw-tint-color'] === 'rgb(34 211 238)',
    JSON.stringify({ role: root.attributes['data-adw-role'], color: root.style.values['--adw-tint-color'] }),
  )
  blankTint.dispose()
}

const computeLabels = sandboxWindow.__adwTest && sandboxWindow.__adwTest.computeLabels
check('label layout is reachable for tests', typeof computeLabels === 'function')
const measureLabelWidth = sandboxWindow.__adwTest && sandboxWindow.__adwTest.measureLabelWidth
const computeRelationLayout = sandboxWindow.__adwTest && sandboxWindow.__adwTest.computeRelationLayout
const lodForScale = sandboxWindow.__adwTest && sandboxWindow.__adwTest.lodForScale
const groupAnchors = sandboxWindow.__adwTest && sandboxWindow.__adwTest.groupAnchors
check('label measurement is reachable for tests', typeof measureLabelWidth === 'function')

if (typeof measureLabelWidth === 'function') {
  const cjk = measureLabelWidth('受控词表与维度')
  const latin = measureLabelWidth('Add issue')
  check(
    'a CJK label reserves about one em per glyph',
    cjk >= 7 * 10 && cjk / 7 > (latin / 9) * 1.4,
    `cjk ${cjk}px, latin ${latin}px`,
  )
}

if (typeof lodForScale === 'function') {
  check(
    'the map has overview, standard and detail tiers',
    lodForScale(0.7) === 'overview' && lodForScale(1) === 'standard' && lodForScale(1.4) === 'detail',
    JSON.stringify([lodForScale(0.7), lodForScale(1), lodForScale(1.4)]),
  )
  check(
    'tier changes have hysteresis',
    lodForScale(0.9, 'overview') === 'overview' && lodForScale(0.95, 'overview') === 'standard',
    JSON.stringify([lodForScale(0.9, 'overview'), lodForScale(0.95, 'overview')]),
  )
}

if (typeof groupAnchors === 'function') {
  const counts = new Map([['idea', 7], ['requirement', 2], ['decision', 2], ['constraint', 2]])
  const four = groupAnchors(['idea', 'requirement', 'decision', 'constraint'], 502, 360, counts)
  const hub = four.get('idea')
  const orbit = ['requirement', 'decision', 'constraint'].map((key) => four.get(key))
  check(
    'the largest group holds the centre',
    four.size === 4 && Math.round(hub.x) === 251 && Math.round(hub.y) === 180,
    JSON.stringify([...four.entries()]),
  )
  check(
    'smaller groups orbit the centre',
    orbit.every((point) => Math.hypot(point.x - hub.x, point.y - hub.y) > 80),
    JSON.stringify(orbit),
  )
  const twoCounts = new Map([['idea', 1], ['decision', 3]])
  const two = groupAnchors(['idea', 'decision'], 502, 360, twoCounts)
  check(
    'the larger of two groups takes the centre',
    Math.round(two.get('decision').x) === 251
      && Math.hypot(two.get('idea').x - 251, two.get('idea').y - 180) > 80,
    JSON.stringify([...two.entries()]),
  )
}

if (typeof computeLabels === 'function') {
  const truncateForTest = (label) => (String(label).length > 18 ? `${String(label).slice(0, 17)}…` : String(label))
  const labelWidth = (node) => Math.min(188, Math.max(28, measureLabelWidth(truncateForTest(node.label)) + 2))
  const boxOf = (node, label) => ({ x: label.x, y: label.y - 9, w: labelWidth(node), h: 12.5, id: node.id })
  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

  const spread = [0, 1, 2].map((index) => ({ id: `spread-${index}`, label: `Spread node ${index}` }))
  const spreadPositions = new Map(spread.map((node, index) => [node.id, { x: 120 + index * 220, y: 90 + index * 70 }]))
  const spreadLabels = computeLabels(spread, spreadPositions, 800, 600)
  check(
    'roomy labels are all visible',
    spread.every((node) => spreadLabels.get(node.id) && spreadLabels.get(node.id).hidden === false),
    JSON.stringify([...spreadLabels.values()]),
  )

  const dense = Array.from({ length: 16 }, (_, index) => ({ id: `dense-${index}`, label: `Crowded node ${index}` }))
  const densePositions = new Map(dense.map((node, index) => [node.id, { x: 300 + (index % 4) * 20, y: 200 + Math.floor(index / 4) * 16 }]))
  const denseLabels = computeLabels(dense, densePositions, 800, 600)
  const boxes = dense
    .filter((node) => denseLabels.get(node.id) && denseLabels.get(node.id).hidden === false)
    .map((node) => boxOf(node, denseLabels.get(node.id)))
  const collisions = []
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) if (overlaps(boxes[i], boxes[j])) collisions.push(`${boxes[i].id}/${boxes[j].id}`)
  }
  check('crowded labels never overlap each other', collisions.length === 0, collisions.join(','))
  const dotHits = boxes.filter((box) => [...densePositions.values()].some((point) => box.x < point.x + 5
    && box.x + box.w > point.x - 5
    && box.y < point.y + 5
    && box.y + box.h > point.y - 5))
  check('crowded labels never cover a dot', dotHits.length === 0, dotHits.map((box) => box.id).join(','))
  check('the map still labels what fits', boxes.length >= 4, `${boxes.length} of ${dense.length} labelled`)

  const legacyNodes = [
    { id: 'L1', label: '旧决策节点', summary: 'legacy', kind: 'decision', status: 'decided', priority: 'now', tags: ['a'], turn: 2 },
    { id: 'L2', label: '旧需求节点', summary: 'legacy', kind: 'requirement', status: 'open', priority: null, tags: [], turn: 3 },
    { id: 'L3', label: '旧问题节点', summary: 'legacy', kind: 'question', status: 'open', priority: 'later', tags: ['b'], turn: 3 },
  ]
  const legacyEdges = [
    { from: 'L1', to: 'L2', kind: 'relates' },
    { from: 'L2', to: 'L3', kind: 'derives' },
  ]
  const legacyDegree = new Map(legacyNodes.map((node) => [node.id, 0]))
  for (const edge of legacyEdges) {
    legacyDegree.set(edge.from, (legacyDegree.get(edge.from) ?? 0) + 1)
    legacyDegree.set(edge.to, (legacyDegree.get(edge.to) ?? 0) + 1)
  }
  const legacyWidths = new Map(legacyNodes.map((node) => [node.id, measureLabelWidth(node.label)]))
  const legacyPositions = computeRelationLayout(legacyNodes, legacyEdges, 420, 470, {
    groupBy: 'kind', labeled: new Set(legacyNodes.map((node) => node.id)), widths: legacyWidths, degree: legacyDegree,
  })
  check('a v0.2.4 map redraws after the upgrade', legacyPositions.size === 3, String(legacyPositions.size))
  const legacyLabels = computeLabels(legacyNodes, legacyPositions, 420, 470, {
    labeled: new Set(legacyNodes.map((node) => node.id)),
    degree: legacyDegree,
    priority: new Map(legacyNodes.map((node) => [node.id, legacyDegree.get(node.id) ?? 0])),
  })
  check(
    'the redraw places labels for the old nodes',
    [...legacyLabels.values()].filter((label) => !label.hidden).length >= 2,
    JSON.stringify([...legacyLabels.values()]),
  )

  const many = Array.from({ length: 60 }, (_, index) => ({
    id: `m-${String(index).padStart(2, '0')}`,
    label: `功能点 ${index} 的数据同步与校验`,
    kind: ['idea', 'decision', 'requirement', 'constraint', 'question', 'out-of-scope'][index % 6],
    status: index % 3 === 0 ? 'decided' : 'open',
    turn: Math.floor(index / 6),
  }))
  const manyEdges = many.slice(1).map((node, index) => ({ from: many[index].id, to: node.id, kind: 'relates' }))
  const manyDegree = new Map(many.map((node, index) => [node.id, index === 0 || index === many.length - 1 ? 1 : 2]))
  const manyPriority = new Map(many.map((node, index) => [node.id, (index % 5) * 3 + (index % 2)]))
  const manyLabeled = new Set([...many]
    .sort((a, b) => ((manyPriority.get(b.id) ?? 0) - (manyPriority.get(a.id) ?? 0)) || (a.id < b.id ? -1 : 1))
    .slice(0, 24)
    .map((node) => node.id))
  const manyWidths = new Map(many.map((node) => [node.id, measureLabelWidth(truncateForTest(node.label))]))
  const manyPositions = computeRelationLayout(many, manyEdges, 420, 470, {
    groupBy: 'kind', labeled: manyLabeled, widths: manyWidths, degree: manyDegree,
  })
  check('a sixty-node layout is complete', manyPositions.size === 60, String(manyPositions.size))
  const closest = []
  const manyPoints = [...manyPositions.values()]
  for (let i = 0; i < manyPoints.length; i += 1) {
    for (let j = i + 1; j < manyPoints.length; j += 1) {
      const gap = Math.hypot(manyPoints[i].x - manyPoints[j].x, manyPoints[i].y - manyPoints[j].y)
      if (gap < 20) closest.push(`${i}/${j}:${gap.toFixed(1)}@${manyPoints[i].x.toFixed(0)},${manyPoints[i].y.toFixed(0)}`)
    }
  }
  check('sixty nodes keep their dots apart', closest.length === 0, closest.slice(0, 6).join(','))
  const manyLabels = computeLabels(many, manyPositions, 420, 470, {
    labeled: manyLabeled, degree: manyDegree, priority: manyPriority,
  })
  const manyBoxes = many
    .filter((node) => manyLabels.get(node.id) && manyLabels.get(node.id).hidden === false)
    .map((node) => boxOf(node, manyLabels.get(node.id)))
  const manyOverlaps = []
  for (let i = 0; i < manyBoxes.length; i += 1) {
    for (let j = i + 1; j < manyBoxes.length; j += 1) {
      if (overlaps(manyBoxes[i], manyBoxes[j])) manyOverlaps.push(`${manyBoxes[i].id}/${manyBoxes[j].id}`)
    }
  }
  check('a dense Chinese map never overlaps labels', manyOverlaps.length === 0, manyOverlaps.slice(0, 6).join(','))
  check('a dense map still shows a readable label budget', manyBoxes.length >= 8, `${manyBoxes.length} of ${manyLabeled.size} reserved`)

  const repeat = computeRelationLayout(many, manyEdges, 420, 470, {
    groupBy: 'kind', labeled: manyLabeled, widths: manyWidths, degree: manyDegree,
  })
  check(
    'the layout is deterministic across calls',
    many.every((node) => Math.abs(manyPositions.get(node.id).x - repeat.get(node.id).x) < 1e-6
      && Math.abs(manyPositions.get(node.id).y - repeat.get(node.id).y) < 1e-6),
  )
}

/* ---------------------------------------------------------------- */
/* Planner panel: grouping controls, version mark and restore        */
/* ---------------------------------------------------------------- */

const plannerPanel = {
  sessionId: 's-plan-1',
  role: 'planner',
  roleLabel: 'Planner',
  preset: 'planner',
  workspace: REPO,
  cwd: REPO,
  workspaceName: 'repo',
  isRoot: true,
  roles: { planner: 's-plan-1', architect: null, builders: [] },
  settings: {},
  providers: { linear: { configured: true }, github: { configured: false } },
  kind: 'planner',
  brainstorm: {
    nodes: [
      { id: 'n1', label: '受控词表与维度', kind: 'requirement', status: 'open', turn: 1 },
      { id: 'n2', label: '采集端形态未定', kind: 'question', status: 'open', turn: 2 },
      { id: 'n3', label: '默认生成抽取纠错', kind: 'decision', status: 'decided', turn: 2 },
    ],
    edges: [{ from: 'n1', to: 'n2', kind: 'relates' }],
    revision: 3,
    updatedAt: Date.now(),
  },
}

fetchImpl = async (url) => {
  if (url.includes('/panel?sessionId=s-plan-1')) return { status: 200, body: plannerPanel }
  if (url.includes('/brainstorm?sessionId=s-plan-1')) return { status: 200, body: { ...plannerPanel.brainstorm, hasSnapshot: true } }
  return { status: 200, body: {} }
}

const plannerBody = mount(PanelBody, {
  sessionId: 's-plan-1',
  t: ctx.locale.bind('x'),
  saveCredential: async () => {},
  clearCredential: async () => {},
})
await new Promise((resolve) => setTimeout(resolve, 20))
const BrainstormPanel = captured.get('BrainstormPanel')
check('the planner panel was reached', typeof BrainstormPanel === 'function')

if (typeof BrainstormPanel === 'function') {
  const mapBody = mount(BrainstormPanel, { sessionId: 's-plan-1', data: plannerPanel, t: ctx.locale.bind('x') })
  await new Promise((resolve) => setTimeout(resolve, 20))
  const plannerText = texts(mapBody.tree).join(' ')
  check('the planner map renders under the demo build', plannerText.includes('v0.2.5_DEV'), plannerText.slice(0, 160))
  const groupOptions = elements(mapBody.tree)
    .filter((element) => element.type && element.type.name === 'Segmented')
    .map((element) => (element.props.options || []).map((option) => option.value))
    .find((values) => values.includes('kind'))
  check(
    'the planner map offers kind, turn and free grouping',
    Array.isArray(groupOptions) && ['kind', 'turn', 'none'].every((value) => groupOptions.includes(value)),
    JSON.stringify(groupOptions),
  )
  check('the planner map offers restore when a snapshot exists', plannerText.includes('brainstorm.restore'))
}

/* ---------------------------------------------------------------- */
/* Graph interactions: collapse, expand, pin                         */
/* ---------------------------------------------------------------- */

const RelationGraph = captured.get('RelationGraph')
check('the relation graph was reached', typeof RelationGraph === 'function')

if (typeof RelationGraph === 'function') {
  const graphNodes = [
    { id: 'g1', label: '第一范围用途', kind: 'decision', status: 'open', turn: 1 },
    { id: 'g2', label: '服务对象与用途', kind: 'decision', status: 'open', turn: 1 },
    { id: 'g4', label: '决策记录', kind: 'decision', status: 'open', turn: 1 },
    { id: 'g3', label: '内容来源', kind: 'requirement', status: 'open', turn: 2 },
  ]
  const graphEdges = [
    { from: 'g1', to: 'g2', kind: 'relates' },
    { from: 'g2', to: 'g3', kind: 'relates' },
    { from: 'g1', to: 'g4', kind: 'relates' },
  ]
  const graph = mount(RelationGraph, {
    sessionId: 's-graph-test',
    nodes: graphNodes,
    edges: graphEdges,
    allIds: graphNodes.map((node) => node.id).join('|'),
    groupBy: 'kind',
    t: ctx.locale.bind('x'),
    onLocate: () => {},
  })
  await new Promise((resolve) => setTimeout(resolve, 900))

  const byClass = (name) => elements(graph.tree).filter((element) => (
    typeof element.props?.className === 'string' && element.props.className.split(' ').includes(name)
  ))
  const byClassPart = (part) => elements(graph.tree).filter((element) => (
    typeof element.props?.className === 'string' && element.props.className.includes(part)
  ))
  const nodeCount = () => elements(graph.tree).filter((element) => (
    element.props?.role === 'button'
    && typeof element.props?.className === 'string'
    && element.props.className.startsWith('adw-gnode')
  )).length

  check('the graph renders its nodes', nodeCount() === 4, String(nodeCount()))
  check('the graph renders one chip per group', byClass('adw-group-chip').length === 2, String(byClass('adw-group-chip').length))
  check('a multi-node group gets a soft hull', byClass('adw-hull').length === 1, String(byClass('adw-hull').length))

  byClass('adw-group-chip')[0].props.onClick({ stopPropagation() {} })
  await new Promise((resolve) => setTimeout(resolve, 900))
  const foldedChip = () => byClass('adw-group-chip').find((element) => element.props.className.split(' ').includes('collapsed'))
  check('collapsing a group hides its members', nodeCount() < 3, String(nodeCount()))
  check('collapsing a group marks its chip', Boolean(foldedChip()), String(byClass('adw-group-chip').length))
  check('the folded hull leaves the map', byClass('adw-hull').length === 0, String(byClass('adw-hull').length))
  check('a collapsed map offers expand all', byClass('adw-group-expand').length === 1, String(byClass('adw-group-expand').length))

  foldedChip().props.onClick({ stopPropagation() {} })
  await new Promise((resolve) => setTimeout(resolve, 900))
  check(
    'clicking the folded chip restores the group',
    nodeCount() === 4 && byClass('adw-hull').length === 1,
    `${nodeCount()} nodes`,
  )

  byClass('adw-gnode')[0].props.onClick({ stopPropagation() {} })
  await new Promise((resolve) => setTimeout(resolve, 30))
  const pinButton = byClassPart('adw-pin-btn')[0]
  check('focusing a node opens the pin action', Boolean(pinButton))

  if (pinButton) {
    pinButton.props.onClick({ stopPropagation() {} })
    await new Promise((resolve) => setTimeout(resolve, 30))
    const pinnedLabel = byClassPart('pinned')[0]
    check('pinning marks the label', Boolean(pinnedLabel), pinnedLabel?.props?.className)
    const counter = elements(graph.tree).find((element) => element.props?.className === 'adw-pin-count')
    check('the pin counter is shown', Boolean(counter) && texts(counter).join('') === '1/12', JSON.stringify(texts(counter)))

    const unpinButton = byClassPart('adw-pin-btn')[0]
    unpinButton.props.onClick({ stopPropagation() {} })
    await new Promise((resolve) => setTimeout(resolve, 30))
    check('unpinning removes the mark', byClassPart('pinned').length === 0)
  }
}

/* ---------------------------------------------------------------- */
/* Wash fade, and Linear labels in the Builder panel                  */
/* ---------------------------------------------------------------- */

const makeRoot = () => ({
  attributes: {},
  style: {
    values: {},
    setProperty(name, value) {
      this.values[name] = String(value)
    },
    removeProperty(name) {
      delete this.values[name]
    },
  },
  setAttribute(name, value) {
    this.attributes[name] = String(value)
  },
  getAttribute(name) {
    return name in this.attributes ? this.attributes[name] : null
  },
  removeAttribute(name) {
    delete this.attributes[name]
  },
})

const fadeRoot = makeRoot()
const fadeDoc = {
  documentElement: fadeRoot,
  querySelectorAll: sandboxDocument.querySelectorAll,
  defaultView: {
    requestAnimationFrame: (callback) => setTimeout(() => callback(Date.now()), 8),
    cancelAnimationFrame: (id) => clearTimeout(id),
  },
}
const fader = createTint({
  document: fadeDoc,
  request: async () => ({ role: 'builder' }),
  fadeMs: 40,
  refreshMs: 0,
})
conversationNodes = [conversation('s6', true, 'active')]
await fader.sync()
const alphaAtStart = fadeRoot.style.values['--adw-tint-alpha']
check('the wash starts a frame late instead of jumping', alphaAtStart !== '3%', String(alphaAtStart))
await new Promise((resolve) => setTimeout(resolve, 200))
check(
  'the wash fades in to the target alpha',
  fadeRoot.style.values['--adw-tint-alpha'] === '3%' && /rgba\(52, 211, 153, 0\.03\)/.test(String(fadeRoot.style.values['--adw-wash'])),
  JSON.stringify(fadeRoot.style.values),
)
fader.dispose()
check('disposing the fader clears the wash at once', !('data-adw-role' in fadeRoot.attributes) && !('--adw-wash' in fadeRoot.style.values))

// The blank conversation is re-read on a timer so an in-place preset switch is
// noticed; that must not restart the animation, or the page pulses non-stop.
const steadyRoot = makeRoot()
let steadyFrames = 0
const steadyDoc = {
  documentElement: steadyRoot,
  querySelectorAll: sandboxDocument.querySelectorAll,
  defaultView: {
    requestAnimationFrame: (callback) => {
      steadyFrames += 1
      return setTimeout(() => callback(Date.now()), 8)
    },
    cancelAnimationFrame: (id) => clearTimeout(id),
  },
}
const steady = createTint({
  document: steadyDoc,
  request: async () => ({ role: 'planner' }),
  fadeMs: 40,
  refreshMs: 0,
})
conversationNodes = [conversation('s7', true, 'hero')]
await steady.sync()
await new Promise((resolve) => setTimeout(resolve, 200))
const framesForFirstFade = steadyFrames
check('the first wash fades in and settles', steadyRoot.style.values['--adw-tint-alpha'] === '3%', String(steadyRoot.style.values['--adw-tint-alpha']))

steadyFrames = 0
await steady.sync()
await steady.sync()
await new Promise((resolve) => setTimeout(resolve, 80))
check(
  're-reading the same role does not restart the fade',
  steadyFrames === 0 && steadyRoot.style.values['--adw-tint-alpha'] === '3%',
  `${steadyFrames} frames after the first fade used ${framesForFirstFade}`,
)
steady.dispose()

const BuilderPanel = captured.get('BuilderPanel')
check('builder panel component was reached', Boolean(BuilderPanel))
if (BuilderPanel) {
  const builderView = mount(BuilderPanel, {
    data: {
      issue: {
        identifier: 'PD-12',
        title: 'Prove staging',
        description: '## Acceptance Criteria\n- [ ] one',
        state: { name: 'Todo', group: 'Todo', color: '#abc' },
        priorityLabel: 'Urgent',
        url: null,
        labels: [{ name: 'gate/online-e2e', color: '#4EA7FC' }, { name: 'Improvement', color: null }],
      },
      previous: null,
      next: null,
      linear: { configured: true },
    },
    t: ctx.locale.bind('x'),
    busy: false,
    bindIssue: async () => {},
    saveCred: async () => {},
    clearCred: async () => {},
    saveSettings: async () => {},
    reload: async () => {},
  })
  const joined = texts(builderView.tree).join('|')
  check(
    'labels show the Linear group separately from the name',
    joined.includes('gate/') && joined.includes('online-e2e') && !joined.includes('gate/online-e2e'),
    joined.slice(0, 120),
  )
  const pill = elements(builderView.tree).find((element) => element.props?.title === 'gate/online-e2e')
  check(
    'labels render as a pill tinted with the label colour',
    Boolean(pill) && pill.props.style.borderRadius === 999 && String(pill.props.style.background).includes('78, 167, 252'),
    JSON.stringify(pill?.props?.style),
  )
  const plain = elements(builderView.tree).find((element) => element.props?.title === 'Improvement')
  check('a label without a colour still renders', Boolean(plain), JSON.stringify(plain?.props?.style))
}

/* ---------------------------------------------------------------- */

const failed = results.filter((entry) => !entry.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
console.log(`timers left: ${timers.size}, dom listeners: ${[...domListeners.values()].reduce((sum, set) => sum + set.size, 0)}`)
process.exit(failed.length === 0 ? 0 : 1)
