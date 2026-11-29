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
  open() {},
  __ModuleLoader__: { load: (definition) => {
    packaged.push(definition)
  } },
}
const packaged = []

const sandboxDocument = {
  visibilityState: 'visible',
  head: { appendChild() {}, removeChild() {} },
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

/* ---------------------------------------------------------------- */

const failed = results.filter((entry) => !entry.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
console.log(`timers left: ${timers.size}, dom listeners: ${[...domListeners.values()].reduce((sum, set) => sum + set.size, 0)}`)
process.exit(failed.length === 0 ? 0 : 1)
