/**
 * AI Dev Workflow — Web client half.
 *
 * Three surfaces:
 *  - a role badge + switcher in the conversation header (which agent am I in);
 *  - an issue banner above the composer for Builder sessions;
 *  - a right-sidebar tab whose body is role-aware: Linear status for Planner,
 *    Git/GitHub branch tree for Architect, the bound Linear issue and its
 *    previous/next issues for Builder, review evidence for Reviewer.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-ai-dev-workflow',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    const NS = 'aiDevWorkflow'
    const PANEL_KIND = 'ai-dev-workflow'
    const PANEL_ID = '@local/dsh-ai-dev-workflow'
    const API = '/workflow/api'

    const ROLE_COLOR = {
      planner: { fg: '#22d3ee', bg: 'rgba(34, 211, 238, 0.13)', border: 'rgba(34, 211, 238, 0.35)' },
      architect: { fg: '#f59e0b', bg: 'rgba(245, 158, 11, 0.13)', border: 'rgba(245, 158, 11, 0.35)' },
      builder: { fg: '#34d399', bg: 'rgba(52, 211, 153, 0.13)', border: 'rgba(52, 211, 153, 0.35)' },
      reviewer: { fg: '#a78bfa', bg: 'rgba(167, 139, 250, 0.15)', border: 'rgba(167, 139, 250, 0.38)' },
      viewer: { fg: '#94a3b8', bg: 'rgba(148, 163, 184, 0.13)', border: 'rgba(148, 163, 184, 0.35)' },
    }

    const ROLE_LABEL = {
      planner: 'Planner',
      architect: 'Architect',
      builder: 'Builder',
      reviewer: 'Reviewer',
      viewer: 'Repo viewer',
    }

    /** How much of the agent colour is mixed into the page background, in percent. */
    const ROLE_TINT_ALPHA = 3

    /** Demo build marker, shown in the Planner map footer. */
    const PLUGIN_VERSION = '0.2.5-dev'

    /**
     * Agent glyphs, verbatim from `icons/*.svg` (regenerate with `npm run icons`).
     * They are not square (86x67, 86x66, 85x66) and are filled with one flat
     * colour, so each call site sets a height and `currentColor` supplies the
     * role colour.
     */
    const AGENT_GLYPH = {
      planner: {
        viewBox: '0 0 86 67',
        width: 86,
        height: 67,
        paths: [
          'M43.0131 14.6328C43.0122 4.45917 42.7794 3.99894 44.3133 2.13285C46.2974 -0.280391 46.7975 0.0110282 62.7944 0.0110282C80.9589 0.0105708 81.0532 -0.0891615 82.3529 0.659287C85.7236 2.6004 85.1637 6.45656 85.1641 6.85549C85.1747 16.2591 85.4803 17.5341 83.2345 19.4963C81.5999 20.9241 81.3578 20.7562 65.9964 20.7503C47.4384 20.7439 47.3446 20.861 45.8985 20.0636C42.6856 18.2917 43.0227 14.8414 43.0131 14.6328Z',
          'M0.0287879 55.1411C0.0324478 51.9355 -0.305177 49.8388 1.57281 47.8263C3.38171 45.888 3.94899 46.0069 18.0373 46.0088C38.8987 46.0115 38.9994 45.8692 40.3521 46.636C43.5852 48.4696 43.0943 52.2567 43.0948 52.3966C43.109 61.8296 43.3038 62.8781 41.6514 64.5772C39.7478 66.5344 39.2148 66.2123 25.3571 66.2416C4.48974 66.2855 4.33511 66.5778 2.58477 65.489C-0.474906 63.5859 0.0338203 60.8258 0.0287879 55.1411Z',
          'M23.5714 39.7977C23.2877 38.5277 23.285 38.5218 23.2928 31.9578C23.2937 30.8502 22.4286 25.2062 27.4687 23.9156C29.0727 23.5052 58.6185 23.567 59.8771 23.852C65.011 25.014 64.1697 30.2852 64.1692 33.7877C64.1688 36.7769 64.9689 41.9086 60.3099 43.2046C58.6917 43.6548 58.6588 43.4233 39.3163 43.4096C27.6014 43.4018 25.3926 44.2079 23.5714 39.7977Z',
        ],
      },
      architect: {
        viewBox: '0 0 86 66',
        width: 86,
        height: 66,
        paths: [
          'M59.0038 0.00272994C80.3247 0.0146845 80.458 -0.143945 82.077 0.856556C85.8151 3.16654 85.2638 5.24479 85.2711 15.2539C85.2776 23.9991 85.7286 26.1753 82.4089 28.523C80.6751 29.7493 80.498 29.552 60.843 29.5727C35.8764 29.5994 35.8801 29.6601 33.7135 29.5341C30.8546 29.3672 28.1174 26.9262 27.9915 23.5435C27.9836 23.3274 27.8949 12.6037 27.9745 8.35756C27.9754 8.30147 27.1128 2.26443 31.8514 0.479529C33.3834 -0.0975065 33.4312 0.0174432 59.0038 0.00272994Z',
          'M23.9832 3.34329C24.9156 5.30107 24.7878 5.39441 24.792 20.3118C24.7929 23.4384 24.803 58.8413 24.7892 59.3916C24.7727 60.0625 24.6471 65.0765 19.4676 65.8714C19.423 65.8783 6.46659 66.2659 4.3396 65.6618C0.104022 64.458 0.0244838 60.005 0.0139086 59.3958C-0.00310359 58.4458 0.0221889 41.7628 0.00655603 8.3573C0.00563645 6.15996 -0.478064 0.202468 7.04777 0.146374C19.4685 0.0539563 19.7991 0.177641 20.8318 0.565703C22.6291 1.24021 23.8011 3.06052 23.9832 3.34329Z',
          'M33.5158 44.1791C33.5273 44.1405 33.7572 42.5468 35.1457 41.0493C36.0713 40.0511 37.1729 39.6424 37.3739 39.5679C38.7275 39.0658 38.7767 39.189 74.637 39.1771C78.1783 39.1757 82.9376 38.3963 84.8586 43.2604C85.3331 44.4614 85.4122 44.6619 85.2669 59.394C85.2609 59.9977 85.2182 64.3354 81.0079 65.6237C79.7752 66.0007 79.7508 65.9589 51.1878 65.9584C37.812 65.9579 37.0552 66.3147 34.8731 63.7211C33.3838 61.9513 33.3811 60.3876 33.3686 58.9328C33.2601 46.1447 33.3636 45.3497 33.5158 44.1791Z',
        ],
      },
      builder: {
        viewBox: '0 0 85 66',
        width: 85,
        height: 66,
        paths: [
          'M69.9324 7.20325C74.2866 11.945 76.8488 15.0077 70.6429 20.0733C68.6502 21.7005 47.0195 40.5642 45.7456 41.1868C40.6119 43.6941 38.6407 39.6748 33.4876 33.9822C29.9789 30.1056 27.8829 27.3175 33.1735 22.5631C43.371 13.3981 43.6012 13.6767 53.7496 4.46085C58.7822 -0.109078 61.7157 -2.08997 66.2343 3.02001C69.6389 6.87061 69.6345 6.87017 69.9324 7.20325Z',
          'M0.0238766 50.6203C0.0489234 47.9451 -0.198029 45.3086 3.15472 43.434C4.6483 42.5987 4.75068 42.6884 26.5238 42.6919C35.6913 42.6936 39.5397 42.0481 41.1278 46.6317C41.7772 48.5058 41.4156 60.7862 41.3361 61.1421C40.1039 66.6796 35.8192 65.9726 28.2814 65.9691C4.83769 65.9577 4.72212 66.1145 3.17406 65.2454C-0.462115 63.203 0.0181642 61.2093 0.0238766 50.6203Z',
          'M84.8531 60.7145C84.7797 61.1513 84.6448 64.0826 81.4058 65.4492C79.8986 66.085 79.8327 65.9589 52.889 65.9695C49.7635 65.9708 43.6327 66.7332 43.5295 59.4103C43.3612 47.4683 43.7004 46.8012 44.1938 45.8319C46.046 42.1913 48.8723 42.6892 59.9197 42.6918C80.3934 42.6962 80.5512 42.5341 82.2834 43.6629C84.0542 44.8173 84.6909 46.266 84.8645 47.9947C84.9111 48.4605 85.0561 56.2074 84.8531 60.7145Z',
        ],
      },
    }

    const GROUP_ORDER = ['Backlog', 'Todo', 'In Progress', 'Done', 'Canceled']
    const GROUP_COLOR = {
      Backlog: '#94a3b8',
      Todo: '#60a5fa',
      'In Progress': '#f59e0b',
      Done: '#34d399',
      Canceled: '#64748b',
    }

    const CSS = `
      .adw-root { color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13, 13px/1.45 var(--dsw-font-family, system-ui)); }
      .adw-badge { display:inline-flex; align-items:center; gap:6px; height:26px; padding:0 6px; border-radius:8px; border:0; background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; font-size:12px; line-height:1; transition: background .12s ease, color .12s ease; }
      .adw-badge:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
      .adw-agent-icon { display:block; }
      .adw-badge-code { font: 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color:var(--dsw-alias-label-tertiary); }
      .adw-menu { position:fixed; z-index:1000; width:330px; max-height:min(520px, calc(100vh - 90px)); overflow:auto; box-sizing:border-box; padding:6px; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); box-shadow:0 18px 50px rgba(0,0,0,.28); }
      .adw-menu-head { display:flex; align-items:center; justify-content:space-between; padding:7px 9px 6px; color:var(--dsw-alias-label-tertiary); font-size:11px; letter-spacing:.02em; text-transform:uppercase; }
      .adw-menu-section { padding:5px 9px 3px; color:var(--dsw-alias-label-tertiary); font-size:11px; }
      .adw-menu-row { display:flex; align-items:center; gap:9px; width:100%; padding:7px 9px; border:0; border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); cursor:pointer; text-align:left; font-size:12.5px; }
      .adw-menu-row:hover { background:var(--dsw-alias-interactive-bg-hover); }
      .adw-menu-row[disabled] { opacity:.5; cursor:default; }
      .adw-menu-row .adw-grow { flex:1; min-width:0; }
      .adw-menu-row .adw-sub { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary); font-size:11px; margin-top:2px; }
      .adw-menu-sep { height:0.5px; margin:5px 9px; background:var(--dsw-alias-border-l1); }
      .adw-menu-empty { padding:8px 9px 10px; color:var(--dsw-alias-label-tertiary); font-size:12px; }
      .adw-panel { display:flex; flex-direction:column; height:100%; min-height:0; background:var(--dsw-alias-bg-base); background:color-mix(in srgb, var(--dsw-alias-bg-base), var(--adw-tint-color, var(--dsw-alias-bg-base)) var(--adw-tint-alpha, 0%)); color:var(--dsw-alias-label-primary); }
      .adw-panel-head { display:flex; align-items:center; gap:8px; padding:11px 12px; border-bottom:0.5px solid var(--dsw-alias-border-l1); flex:none; }
      .adw-panel-head .adw-grow { flex:1; min-width:0; }
      .adw-panel-title { font-size:13px; font-weight:600; }
      .adw-panel-sub { color:var(--dsw-alias-label-tertiary); font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .adw-panel-body { flex:1; min-height:0; overflow:auto; padding:12px; display:flex; flex-direction:column; gap:12px; }
      .adw-card { border:0.5px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); padding:10px 11px; }
      .adw-card-title { display:flex; align-items:center; gap:7px; justify-content:space-between; font-size:12px; font-weight:600; color:var(--dsw-alias-label-secondary); margin-bottom:8px; }
      .adw-role-chip { display:inline-flex; align-items:center; gap:6px; padding:1px 0; border-radius:0; border:0; background:transparent; font-size:11px; line-height:1.2; font-weight:600; }
      .adw-dot { width:7px; height:7px; border-radius:50%; flex:none; }
      .adw-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:26px; padding:0 9px; border-radius:7px; border:0.5px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-secondary); cursor:pointer; font-size:12px; white-space:nowrap; flex:none; }
      .adw-btn:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
      .adw-btn[disabled] { opacity:.5; cursor:default; }
      .adw-btn-primary { border-color:transparent; background:var(--dsw-alias-accent-primary, #4f8cff); color:#fff; }
      .adw-btn-primary:hover { background:var(--dsw-alias-accent-primary, #4f8cff); color:#fff; opacity:.9; }
      .adw-icon-btn { width:26px; height:26px; padding:0; }
      .adw-kv { display:flex; align-items:center; gap:6px; flex-wrap:wrap; color:var(--dsw-alias-label-tertiary); font-size:11px; }
      .adw-kv b { color:var(--dsw-alias-label-secondary); font-weight:600; }
      .adw-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      .adw-issue-key { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:11px; letter-spacing:.02em; color:var(--dsw-alias-label-tertiary); background:var(--dsw-alias-fill-l1); border-radius:5px; padding:2px 5px; }
      .adw-counts { display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:6px; }
      .adw-count { border:0.5px solid var(--dsw-alias-border-l1); border-radius:8px; padding:7px 6px; background:var(--dsw-alias-bg-base); text-align:center; }
      .adw-count b { display:block; font-size:16px; line-height:1.1; color:var(--dsw-alias-label-primary); }
      .adw-count span { display:block; font-size:10px; color:var(--dsw-alias-label-tertiary); margin-top:3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .adw-issue-list { display:flex; flex-direction:column; gap:1px; }
      .adw-issue-row { display:flex; align-items:flex-start; gap:8px; padding:6px 4px; border-radius:6px; border:0; background:transparent; text-align:left; color:inherit; cursor:pointer; width:100%; }
      .adw-issue-row:hover { background:var(--dsw-alias-interactive-bg-hover); }
      .adw-issue-row .adw-issue-main { flex:1; min-width:0; }
      .adw-issue-row .adw-issue-title { font-size:12px; line-height:1.35; overflow:hidden; text-overflow:ellipsis; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
      .adw-issue-row .adw-issue-meta { display:flex; align-items:center; gap:6px; margin-top:2px; color:var(--dsw-alias-label-tertiary); font-size:10.5px; }
      .adw-state { display:inline-flex; align-items:center; gap:4px; font-size:10.5px; color:var(--dsw-alias-label-tertiary); white-space:nowrap; }
      .adw-group-head { display:flex; align-items:center; gap:6px; margin:9px 2px 3px; color:var(--dsw-alias-label-tertiary); font-size:10.5px; text-transform:uppercase; letter-spacing:.04em; }
      .adw-input { width:100%; box-sizing:border-box; height:28px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:7px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); padding:0 8px; font-size:12px; }
      .adw-textarea { width:100%; box-sizing:border-box; min-height:64px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:7px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); padding:6px 8px; font-size:12px; resize:vertical; }
      .adw-form-row { display:flex; gap:6px; align-items:center; margin-top:7px; }
      .adw-form-row .adw-input { flex:1 1 auto; width:auto; min-width:0; }
      .adw-form-row .adw-btn { flex:none; }
      .adw-hint { color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:1.45; }
      .adw-error { color:var(--dsw-alias-state-error-primary, #f87171); font-size:11.5px; line-height:1.45; white-space:pre-wrap; }
      .adw-warn { color:#fbbf24; }
      .adw-ok { color:#34d399; }
      .adw-empty { padding:18px 10px; text-align:center; color:var(--dsw-alias-label-tertiary); font-size:12px; line-height:1.55; }
      .adw-branch { display:flex; align-items:flex-start; gap:7px; padding:5px 4px; border-radius:6px; }
      .adw-branch:hover { background:var(--dsw-alias-interactive-bg-hover); }
      .adw-branch .adw-grow { flex:1; min-width:0; }
      .adw-branch-name { font-size:11.5px; font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .adw-branch-sub { color:var(--dsw-alias-label-tertiary); font-size:10.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .adw-graph { margin:0; padding:8px; border-radius:8px; background:var(--dsw-alias-bg-base); border:0.5px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-secondary); font:10.5px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space:pre; overflow:auto; max-height:340px; }
      .adw-banner { margin:0 auto 6px; width:100%; max-width:var(--dsh-conversation-max-width, 760px); box-sizing:border-box; display:flex; align-items:stretch; gap:0; border:0.5px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); overflow:hidden; user-select:none; }
      .adw-banner-accent { width:3px; flex:none; background:#34d399; }
      .adw-banner-main { flex:1; min-width:0; padding:7px 10px; }
      .adw-banner-top { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
      .adw-banner-title { font-size:12.5px; font-weight:600; margin-top:2px; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow-wrap:anywhere; }
      .adw-banner-actions { display:flex; align-items:center; gap:5px; padding:6px 8px; flex:none; }
      .adw-neighbor { display:inline-flex; align-items:center; gap:4px; max-width:130px; height:24px; padding:0 7px; border-radius:6px; border:0.5px solid var(--dsw-alias-border-l1); background:transparent; color:var(--dsw-alias-label-tertiary); font-size:10.5px; cursor:pointer; }
      .adw-neighbor:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-secondary); }
      .adw-neighbor span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .adw-issue-hero { border:0.5px solid var(--dsw-alias-border-l1); border-left:3px solid #34d399; border-radius:10px; padding:11px 12px; background:var(--dsw-alias-bg-layer-1); }
      .adw-issue-hero h2 { margin:5px 0 4px; font-size:15px; line-height:1.35; }
      .adw-issue-desc { margin-top:9px; padding-top:9px; border-top:0.5px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-secondary); font-size:12px; line-height:1.55; white-space:pre-wrap; overflow-wrap:anywhere; }
      .adw-desc-clip { max-height:230px; overflow:hidden; position:relative; }
      .adw-desc-clip:after { content:""; position:absolute; left:0; right:0; bottom:0; height:42px; background:linear-gradient(transparent, var(--dsw-alias-bg-layer-1)); }
      .adw-ac { display:flex; align-items:flex-start; gap:7px; padding:3px 0; font-size:12px; line-height:1.45; }
      .adw-ac-box { width:13px; height:13px; border-radius:4px; border:1px solid var(--dsw-alias-border-l2); margin-top:2px; flex:none; display:flex; align-items:center; justify-content:center; font-size:9px; color:#0b1220; background:var(--dsw-alias-bg-base); }
      .adw-ac-box.done { background:#34d399; border-color:#34d399; }
      .adw-neighbors { display:grid; grid-template-columns:1fr 1fr; gap:7px; }
      .adw-neighbor-card { display:flex; flex-direction:column; gap:3px; padding:7px 8px; border:0.5px solid var(--dsw-alias-border-l1); border-radius:8px; background:var(--dsw-alias-bg-layer-1); cursor:pointer; text-align:left; color:inherit; min-width:0; }
      .adw-neighbor-card:hover { background:var(--dsw-alias-interactive-bg-hover); }
      .adw-neighbor-card .adw-issue-title { font-size:11.5px; line-height:1.35; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .adw-connect { display:flex; flex-direction:column; gap:8px; }
      .adw-skeleton { height:13px; border-radius:4px; background:var(--dsw-alias-fill-l1); animation:adw-pulse 1.4s ease-in-out infinite; }
      @keyframes adw-pulse { 0%,100% { opacity:.45 } 50% { opacity:.9 } }
      .adw-footer { color:var(--dsw-alias-label-quaternary); font-size:10.5px; text-align:center; padding:2px 0 6px; }
      .adw-hero { display:flex; align-items:center; gap:6px; }
      .adw-hero-label { color:var(--dsw-alias-label-tertiary); font-size:11px; margin-right:1px; }
      .adw-hero-pill { display:inline-flex; align-items:center; gap:5px; height:24px; padding:0 6px; border-radius:0; border:0; background:transparent; cursor:pointer; font-size:11px; line-height:1; }
      .adw-hero-pill:hover { filter:brightness(1.15); }
      .adw-hero-pill[disabled] { opacity:.5; cursor:default; }
      .adw-collapse { border:0; background:transparent; color:var(--dsw-alias-label-tertiary); cursor:pointer; font-size:11px; padding:2px 0; }
      .adw-collapse:hover { color:var(--dsw-alias-label-secondary); }
    `

    /* Shared visual language: segmented control, project cards, graph canvas. */
    const CSS_EXTRA = `
      .adw-seg { display:flex; gap:2px; padding:2px; border-radius:9px; border:0.5px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); }
      .adw-seg-btn { flex:1; display:inline-flex; align-items:center; justify-content:center; gap:5px; height:26px; border:0; border-radius:7px; background:transparent; color:var(--dsw-alias-label-tertiary); font:inherit; font-size:11.5px; cursor:pointer; transition:background .14s ease, color .14s ease; }
      .adw-seg-btn:hover { color:var(--dsw-alias-label-secondary); background:var(--dsw-alias-interactive-bg-hover); }
      .adw-seg-btn.active { background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); box-shadow:inset 0 0 0 0.5px var(--dsw-alias-border-l2); }
      .adw-seg-btn:focus-visible, .adw-icon-btn:focus-visible, .adw-btn:focus-visible { outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color); outline-offset:1px; }

      .adw-chip { display:inline-flex; align-items:center; gap:4px; height:20px; padding:0 7px; border-radius:999px; border:0.5px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-tertiary); font-size:10.5px; }
      .adw-chip.lock { border-color:var(--dsw-alias-state-warn-primary); color:var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }

      .adw-project { border:0.5px solid var(--dsw-alias-border-l1); border-radius:12px; background:var(--dsw-alias-bg-layer-1); padding:11px 12px; }
      .adw-project-head { display:flex; align-items:flex-start; gap:9px; }
      .adw-project-title { font-size:13px; font-weight:600; line-height:1.35; color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
      .adw-project-sub { color:var(--dsw-alias-label-tertiary); font-size:10.5px; margin-top:1px; }
      .adw-ring { flex:none; }
      .adw-ring-text { font-size:10px; font-weight:600; fill:var(--dsw-alias-label-primary); }
      .adw-kpis { display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:4px; margin-top:10px; }
      .adw-kpi { display:flex; flex-direction:column; gap:1px; align-items:center; padding:5px 2px; border-radius:7px; background:var(--dsw-alias-bg-layer-2); }
      .adw-kpi b { font-size:13px; line-height:1.1; font-weight:600; }
      .adw-kpi span { font-size:9px; color:var(--dsw-alias-label-quaternary); letter-spacing:.01em; }

      .adw-issues-toggle { display:flex; align-items:center; gap:6px; width:100%; height:28px; padding:0 2px; border:0; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:11.5px; cursor:pointer; }
      .adw-issues-toggle:hover { color:var(--dsw-alias-label-primary); }
      .adw-issues-toggle svg { transition:transform .14s ease; }
      .adw-issues-toggle.open svg { transform:rotate(180deg); }

      .adw-search { display:flex; align-items:center; gap:6px; height:28px; padding:0 8px; border-radius:8px; border:0.5px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-tertiary); }
      .adw-search input { flex:1; min-width:0; border:0; outline:0; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:11.5px; }
      .adw-search input::placeholder { color:var(--dsw-alias-label-quaternary); }

      .adw-graph-wrap { position:relative; border:0.5px solid var(--dsw-alias-border-l1); border-radius:12px; background:
        radial-gradient(circle at 1px 1px, var(--dsw-alias-border-l1) 1px, transparent 0) 0 0/16px 16px,
        var(--dsw-alias-bg-layer-1); overflow:hidden; }
      .adw-graph-svg { display:block; width:100%; height:auto; touch-action:none; cursor:grab; }
      .adw-graph-svg.dragging { cursor:grabbing; }
      .adw-gedge { fill:none; stroke:var(--dsw-alias-border-l3); stroke-width:1.2; }
      .adw-gedge.blocks { stroke:var(--dsw-alias-state-warn-primary); stroke-dasharray:4 3; opacity:.75; }
      .adw-gedge.contradicts { stroke:var(--dsw-alias-state-error-primary); stroke-dasharray:2 3; opacity:.8; }
      .adw-gnode { cursor:pointer; }
      .adw-gnode rect { transition:filter .14s ease, opacity .14s ease; }
      .adw-gnode:hover rect { filter:brightness(1.12); }
      .adw-gnode text { fill:var(--dsw-alias-label-primary); font-size:10.5px; font-weight:500; pointer-events:none; }
      .adw-gnode.sel rect { stroke-width:1.6; }
      .adw-gnode.dim { opacity:.28; }
      .adw-graph-tools { position:absolute; right:8px; bottom:8px; display:flex; gap:4px; padding:3px; border-radius:9px; background:var(--dsw-alias-bg-layer-2); border:0.5px solid var(--dsw-alias-border-l1); box-shadow:var(--dsw-elevation-panel, none); }
      .adw-graph-tools button { width:24px; height:24px; display:flex; align-items:center; justify-content:center; border:0; border-radius:6px; background:transparent; color:var(--dsw-alias-label-tertiary); cursor:pointer; }
      .adw-graph-tools button:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
      .adw-legend { display:flex; flex-wrap:wrap; gap:4px 9px; padding:6px 2px 0; }
      .adw-legend-item { display:inline-flex; align-items:center; gap:4px; color:var(--dsw-alias-label-quaternary); font-size:9.5px; }

      .adw-tip { position:absolute; z-index:20; max-width:230px; padding:8px 9px; border-radius:9px; border:0.5px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-2); box-shadow:0 12px 28px rgba(0,0,0,.28); pointer-events:none; }
      .adw-tip-title { font-size:11.5px; font-weight:600; color:var(--dsw-alias-label-primary); line-height:1.35; }
      .adw-tip-sum { margin-top:3px; font-size:10.5px; line-height:1.45; color:var(--dsw-alias-label-secondary); display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; }
      .adw-tip-meta { margin-top:5px; display:flex; gap:5px; flex-wrap:wrap; }

      .adw-drawer-backdrop { position:fixed; inset:0; z-index:80; display:flex; align-items:center; justify-content:center; padding:24px; background:rgba(6,10,18,.42); backdrop-filter:blur(2px); }
      .adw-drawer { width:min(440px, 100%); max-height:78vh; overflow:auto; border-radius:14px; border:0.5px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-1); box-shadow:0 24px 70px rgba(0,0,0,.4); padding:14px 15px 12px; }
      .adw-drawer-head { display:flex; align-items:flex-start; gap:10px; }
      .adw-drawer-title { font-size:14px; font-weight:600; line-height:1.35; color:var(--dsw-alias-label-primary); }
      .adw-drawer-body { margin-top:10px; font-size:12px; line-height:1.6; color:var(--dsw-alias-label-secondary); white-space:pre-wrap; overflow-wrap:anywhere; }
      .adw-drawer-actions { display:flex; gap:6px; margin-top:12px; flex-wrap:wrap; }

      .adw-empty-state { display:flex; flex-direction:column; align-items:center; gap:6px; padding:26px 16px; text-align:center; border:0.5px dashed var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-layer-1); }
      .adw-empty-title { font-size:12.5px; font-weight:600; color:var(--dsw-alias-label-secondary); }
      .adw-empty-body { font-size:11px; line-height:1.5; color:var(--dsw-alias-label-tertiary); max-width:280px; }

      .adw-auth { border:0.5px solid var(--dsw-alias-border-l1); border-radius:12px; background:var(--dsw-alias-bg-layer-1); padding:11px 12px; display:flex; flex-direction:column; gap:8px; }
      .adw-auth-head { display:flex; align-items:center; gap:7px; font-size:12px; font-weight:600; color:var(--dsw-alias-label-primary); }
      .adw-auth-status { margin-left:auto; font-size:10.5px; font-weight:500; }
      .adw-step { display:flex; gap:7px; font-size:11px; line-height:1.5; color:var(--dsw-alias-label-secondary); }
      .adw-step-num { flex:none; width:16px; height:16px; margin-top:1px; border-radius:50%; background:var(--dsw-alias-bg-layer-3); color:var(--dsw-alias-label-tertiary); font-size:9.5px; display:flex; align-items:center; justify-content:center; }
      .adw-code { display:inline-flex; align-items:center; gap:5px; font-family:var(--dsw-font-mono, ui-monospace, monospace); font-size:10.5px; padding:1px 5px; border-radius:5px; background:var(--dsw-alias-markdown-code-block, var(--dsw-alias-bg-layer-3)); color:var(--dsw-alias-label-secondary); }
      .adw-link { border:0; background:transparent; padding:0; color:var(--dsw-alias-link, var(--dsw-alias-state-business-primary)); font:inherit; font-size:11px; cursor:pointer; text-decoration:underline; text-underline-offset:2px; }

      .adw-flash { animation:adw-flash 1.5s ease-out; border-radius:10px; }
      @keyframes adw-flash { 0% { box-shadow:0 0 0 2px rgba(34,211,238,.75); background:rgba(34,211,238,.12); } 100% { box-shadow:0 0 0 2px rgba(34,211,238,0); background:transparent; } }
      /* Obsidian-like canvas: no grid, no frame, dots with labels. */
      .adw-graph-wrap { border:0; border-radius:0; background:transparent; overflow:visible; }
      .adw-graph-svg { cursor:grab; }
      .adw-graph-svg:active { cursor:grabbing; }
      .adw-gedge { stroke:var(--dsw-alias-border-l3); stroke-width:1.05; opacity:.4; }
      .adw-gedge.blocks { stroke-dasharray:3 3; opacity:.5; }
      .adw-gedge.contradicts { stroke-dasharray:2 3; opacity:.58; }
      .adw-gedge.cross { opacity:.16; }
      .adw-gedge { pointer-events:none; }
      .adw-gedge.dim { opacity:.05; }
      .adw-gedge.lit { opacity:.8; }
      .adw-hull { fill-opacity:.05; stroke-opacity:.22; stroke-width:.8; }
      .adw-hull.hub { fill-opacity:.075; stroke-opacity:.3; }
      .adw-orbit { fill:none; stroke:var(--dsw-alias-border-l2); stroke-width:.7; stroke-dasharray:2 6; opacity:.45; }
      .adw-halo { pointer-events:none; }
      .adw-label-bg { pointer-events:none; }
      .adw-label-bg.hide { opacity:0; }
      .adw-gnode.focus-dim { opacity:.12; }
      .adw-gnode-label.pinned { opacity:1; font-weight:600; }
      .adw-pin-ring { stroke:var(--dsw-alias-label-primary); opacity:.55; }
      .adw-graph-head { flex:none; display:flex; flex-wrap:wrap; gap:4px; padding:0 0 7px; }
      .adw-group-chip { display:inline-flex; align-items:center; gap:5px; height:22px; padding:0 7px; border:0; border-radius:999px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); font:inherit; font-size:10.5px; cursor:pointer; }
      .adw-group-chip:hover { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover); }
      .adw-group-chip.collapsed { color:var(--dsw-alias-label-tertiary); background:transparent; box-shadow:inset 0 0 0 0.5px var(--dsw-alias-border-l1); }
      .adw-group-dot { width:6px; height:6px; border-radius:50%; flex:none; opacity:.9; }
      .adw-group-chip.collapsed .adw-group-dot { opacity:.4; }
      .adw-group-chip-name { max-width:86px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .adw-group-chip-count { color:var(--dsw-alias-label-tertiary); font-variant-numeric:tabular-nums; }
      .adw-group-chevron { stroke:currentColor; stroke-width:1.2; stroke-linecap:round; stroke-linejoin:round; opacity:.65; flex:none; }
      .adw-group-expand { color:var(--dsw-alias-label-tertiary); background:transparent; }
      .adw-group-expand:hover { color:var(--dsw-alias-label-primary); }
      .adw-graph-empty { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:24px; text-align:center; color:var(--dsw-alias-label-tertiary); font-size:11px; pointer-events:none; }
      .adw-focusbar { position:absolute; left:8px; bottom:8px; z-index:16; display:flex; align-items:center; gap:3px; max-width:calc(100% - 92px); padding:4px; border-radius:10px; background:var(--dsw-alias-bg-layer-2); box-shadow:0 8px 20px rgba(0,0,0,.18); }
      .adw-focusbar-name { flex:1 1 auto; min-width:0; max-width:110px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11px; font-weight:600; color:var(--dsw-alias-label-primary); padding:0 4px; }
      .adw-focusbar .adw-btn { height:22px; font-size:10.5px; padding:0 6px; }
      .adw-focusbar .adw-btn:disabled { opacity:.45; cursor:not-allowed; }
      .adw-pin-btn.active { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-3); }
      .adw-pin-count { font-size:9.5px; color:var(--dsw-alias-label-tertiary); padding:0 2px; }
      .adw-gnode-label { opacity:.8; }
      .adw-gnode-dot { transform-box:fill-box; transform-origin:center; transition:transform .26s cubic-bezier(.34,1.56,.64,1), opacity .16s ease, filter .16s ease; }
      .adw-gnode:hover .adw-gnode-dot { opacity:1; filter:brightness(1.2); transform:scale(1.6); }
      .adw-gnode-label { fill:var(--dsw-alias-label-secondary); font-size:8.4px; opacity:.62; pointer-events:none; }
      .adw-gnode:hover .adw-gnode-label { fill:var(--dsw-alias-label-primary); opacity:1; }
      .adw-gnode.dim .adw-gnode-label { opacity:.22; }
      .adw-gnode.dim .adw-gnode-dot { opacity:.18; }
      .adw-gnode { outline:none; }
      .adw-gnode:focus-visible .adw-gnode-dot { filter:brightness(1.4); }

      /* Borderless components: separation comes from background layers. */
      .adw-card, .adw-project, .adw-auth, .adw-connect { border:0; }
      .adw-panel-head { border-bottom:0; }
      .adw-timeline { user-select:none; -webkit-user-select:none; }
      .adw-issue-hero { border:0; }
      .adw-banner { border:0; }
      .adw-seg { border:0; }
      .adw-seg-btn.active { box-shadow:none; background:var(--dsw-alias-bg-layer-3); }
      .adw-chip { border:0; }
      .adw-chip.lock { border:0; background:var(--dsw-alias-state-warn-tertiary); }
      .adw-search { border:0; }
      .adw-empty-state { border:0; background:var(--dsw-alias-bg-layer-1); }
      .adw-drawer { border:0; }
      .adw-tip { border:0; }
      .adw-btn { border:0; }
      .adw-input { border:0; background:var(--dsw-alias-bg-layer-2); }
      .adw-issue-row:hover, .adw-branch:hover { background:var(--dsw-alias-interactive-bg-hover); }

      .adw-pill { height:22px; padding:0 9px; border:0; border-radius:999px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-tertiary); font:inherit; font-size:10.5px; cursor:pointer; }
      .adw-pill:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-secondary); }
      .adw-pill.active { background:var(--dsw-alias-bg-layer-3); color:var(--dsw-alias-label-primary); }

      .adw-graph-svg, .adw-gnode { user-select:none; -webkit-user-select:none; }
      .adw-gnode text { pointer-events:auto; user-select:none; -webkit-user-select:none; }

      /* Horizontal turn timeline: one stop per turn, the open stop becomes a
         large fading circle and its features fan out in a shallow arc. */
      .adw-timeline { overflow-x:auto; overflow-y:hidden; padding:0; user-select:none; -webkit-user-select:none; scrollbar-width:thin; }
      .adw-timeline-track { position:relative; height:264px; }
      .adw-timeline-line { position:absolute; left:0; right:0; height:1px; background:var(--dsw-alias-border-l2); }
      .adw-tl-stop { position:absolute; left:0; top:0; height:264px; cursor:pointer; outline:none; transition:transform .26s cubic-bezier(.2,.7,.3,1), width .26s cubic-bezier(.2,.7,.3,1); }
      .adw-tl-dot { position:absolute; left:50%; top:132px; width:11px; height:11px; margin:-5.5px 0 0 -5.5px; border-radius:50%; background:var(--dsw-alias-label-tertiary); transition:transform .26s ease, opacity .26s ease, background .26s ease; }
      .adw-tl-stop:hover .adw-tl-dot { background:var(--dsw-alias-state-business-primary); }
      .adw-tl-stop.open .adw-tl-dot { transform:scale(1.7); opacity:.45; background:var(--dsw-alias-label-secondary); }
      .adw-tl-stop:focus-visible .adw-tl-dot { box-shadow:0 0 0 3px var(--dsw-focus-ring-color, rgba(34,211,238,.4)); }
      .adw-tl-halo { position:absolute; left:50%; top:132px; width:118px; height:118px; margin:-59px 0 0 -59px; border-radius:50%; background:color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); opacity:0; transform:scale(.4); transition:opacity .26s ease, transform .26s ease; pointer-events:none; }
      .adw-tl-stop.open .adw-tl-halo { opacity:1; transform:scale(1); }
      .adw-tl-label { position:absolute; left:0; right:0; top:152px; text-align:center; color:var(--dsw-alias-label-quaternary); font-size:9.5px; white-space:nowrap; }
      .adw-tl-stop.open .adw-tl-label { color:var(--dsw-alias-label-secondary); }
      .adw-tl-feature-slot { position:absolute; transform:translateY(-50%); animation:adw-tl-pop .24s cubic-bezier(.2,.8,.3,1) both; }
      @keyframes adw-tl-pop { from { opacity:0; transform:translateY(-50%) scale(.35); } to { opacity:1; transform:translateY(-50%) scale(1); } }
      .adw-tl-feature { display:flex; align-items:center; gap:6px; border:0; background:transparent; padding:2px 4px 2px 0; color:var(--dsw-alias-label-secondary); font:inherit; font-size:10px; text-align:left; cursor:pointer; max-width:116px; }
      .adw-tl-feature:hover { color:var(--dsw-alias-label-primary); }
      .adw-tl-feature-dot { width:7px; height:7px; border-radius:50%; flex:none; }
      .adw-tl-feature-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

      /* Commit graph: lane lines, merge curves and colored commit dots. */
      .adw-gitgraph { display:flex; flex-direction:column; max-height:320px; overflow:auto; padding-top:2px; }
      .adw-git-row { display:flex; align-items:center; gap:7px; height:34px; flex:none; min-width:0; }
      .adw-git-row svg { flex:none; }
      .adw-git-main { min-width:0; flex:1; overflow:hidden; }
      .adw-git-subject { font-size:11.5px; line-height:1.3; color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .adw-git-meta { font-size:9.5px; line-height:1.3; color:var(--dsw-alias-label-quaternary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:var(--dsw-font-mono, monospace); }

      .adw-gedge.dim { opacity:.05; }
      .adw-gedge.lit { opacity:.5; }
      .adw-gnode-label.hide { opacity:0; }

      /* The relation canvas fills the panel and zooms instead of scrolling. */
      .adw-planner { display:flex; flex-direction:column; flex:1; min-height:0; }
      .adw-panel-body:has(.adw-planner-fit) { overflow:hidden; }
      .adw-planner-graph { flex:1; min-height:200px; display:flex; flex-direction:column; margin-top:10px; }
      .adw-planner-graph .adw-graph-wrap { flex:1; min-height:0; display:flex; flex-direction:column; }
      .adw-planner-graph .adw-graph-svg { flex:1; min-height:0; width:100%; height:100%; }

      /* Whole-page role tint. The conversation publishes its phase on
         [data-phase] (hero / settling / active), which the left sidebar never
         carries, so the wash stays off it.

         The right panel is deliberately absent here: the workflow panel already
         mixes the tint into its own opaque background (.adw-panel), and a wash on
         the panel element as well would be applied twice — visibly darker than
         the conversation beside it.

         It is a background *image* on purpose: a background-color here would
         replace the app's own opaque base, and a translucent replacement lets a
         neighbouring pane (or an inactive tab that stays mounted) show through.
         A gradient layered over the untouched background-color cannot do that. */
      html[data-adw-role] [data-phase='hero'],
      html[data-adw-role] [data-phase='settling'],
      html[data-adw-role] [data-phase='active'] {
        background-image: linear-gradient(var(--adw-wash, rgba(0, 0, 0, 0)), var(--adw-wash, rgba(0, 0, 0, 0)));
      }

      @media (prefers-reduced-motion: reduce) { .adw-seg-btn, .adw-gnode-dot, .adw-tl-features, .adw-issues-toggle svg { transition:none; } .adw-flash { animation:none; } html[data-adw-role] [data-phase], html[data-adw-role] [data-sidebar-right-session] { transition:none; } }
    `

    /* ---------------------------------------------------------------- */
    /* API helpers                                                       */
    /* ---------------------------------------------------------------- */

    async function requestJson(path, options) {
      const response = await fetch(`${API}${path}`, {
        cache: 'no-store',
        ...options,
        headers: {
          'content-type': 'application/json',
          ...(options && options.headers ? options.headers : {}),
        },
      })
      let body = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      if (!response.ok) {
        const message = body?.error?.message || body?.message || `HTTP ${response.status}`
        const error = new Error(message)
        error.status = response.status
        throw error
      }
      return body
    }

    function getJson(path) {
      return requestJson(path, { method: 'GET' })
    }

    function postJson(path, body) {
      return requestJson(path, { method: 'POST', body: JSON.stringify(body ?? {}) })
    }

    /**
     * Shared polling.
     *
     * The role badge, the panel title, the panel body and the Builder banner all
     * read the same two endpoints. Giving each its own timer meant four timers
     * per conversation, several requests every 15s, and — because the banner
     * lives in the composer dock of every session — a `/panel` request in
     * sessions that have no workflow role at all.
     *
     * Mounts that name the same key now share one request and one timer, a
     * hidden tab does no work, and a disabled poller stays quiet until enabled.
     */
    const pollers = new Map()

    function pollerEntry(key, path) {
      let entry = pollers.get(key)
      if (!entry || entry.path !== path) {
        entry = {
          key,
          path,
          state: { loading: true, data: null, error: null, updatedAt: 0 },
          listeners: new Set(),
          intervals: new Map(),
          timer: null,
          retryTimer: 0,
          intervalMs: 0,
          onVisible: null,
          generation: 0,
        }
        pollers.set(key, entry)
      }
      return entry
    }

    function pollPublish(entry) {
      for (const listener of [...entry.listeners]) listener()
    }

    async function pollLoad(entry) {
      const generation = ++entry.generation
      try {
        const data = await getJson(entry.path)
        if (generation !== entry.generation) return
        entry.state = { loading: false, data, error: null, updatedAt: Date.now() }
      } catch (error) {
        if (generation !== entry.generation) return
        const current = entry.state
        entry.state = { loading: false, data: current.data, error: error.message, updatedAt: current.updatedAt }
        // A session that is not live yet answers 404; waiting a full interval
        // would leave the shell (banner, role badge) looking empty for 15-30s.
        if (entry.listeners.size > 0 && !entry.retryTimer) {
          entry.retryTimer = window.setTimeout(() => {
            entry.retryTimer = 0
            if (entry.listeners.size > 0) void pollLoad(entry)
          }, 2000)
        }
      }
      if (entry.retryTimer && !entry.state.error) {
        window.clearTimeout(entry.retryTimer)
        entry.retryTimer = 0
      }
      pollPublish(entry)
    }

    /** Refresh one shared poll now, e.g. right after the Host changed a role. */
    function refreshPoll(key) {
      const entry = pollers.get(key)
      if (entry && entry.listeners.size > 0) void pollLoad(entry)
    }

    function pollStop(entry) {
      if (entry.timer) window.clearInterval(entry.timer)
      entry.timer = null
      entry.intervalMs = 0
      if (entry.retryTimer) window.clearTimeout(entry.retryTimer)
      entry.retryTimer = 0
      if (entry.onVisible) document.removeEventListener('visibilitychange', entry.onVisible)
      entry.onVisible = null
    }

    function pollSchedule(entry) {
      const wanted = [...entry.intervals.values()]
      const interval = wanted.length > 0 ? Math.min(...wanted) : 0
      if (interval <= 0) {
        pollStop(entry)
        return
      }
      if (entry.timer && entry.intervalMs === interval) return
      if (entry.timer) window.clearInterval(entry.timer)
      entry.intervalMs = interval
      entry.timer = window.setInterval(() => {
        if (document.visibilityState === 'hidden') return
        void pollLoad(entry)
      }, interval)
      if (!entry.onVisible) {
        entry.onVisible = () => {
          if (document.visibilityState === 'visible') void pollLoad(entry)
        }
        document.addEventListener('visibilitychange', entry.onVisible)
      }
    }

    function usePolling(path, intervalMs, options) {
      const enabled = !options || options.enabled !== false
      const key = (options && options.key) || path
      const interval = intervalMs ?? 20000
      const [, bump] = React.useReducer((value) => value + 1, 0)
      const entry = enabled ? pollerEntry(key, path) : null

      React.useEffect(() => {
        if (!entry) return undefined
        const listener = () => bump()
        entry.listeners.add(listener)
        entry.intervals.set(listener, interval)
        if (entry.listeners.size === 1) void pollLoad(entry)
        pollSchedule(entry)
        return () => {
          entry.listeners.delete(listener)
          entry.intervals.delete(listener)
          if (entry.listeners.size === 0) pollStop(entry)
          else pollSchedule(entry)
        }
      }, [entry, interval])

      const reload = React.useCallback(async () => {
        if (entry) await pollLoad(entry)
      }, [entry])

      const state = entry ? entry.state : { loading: false, data: null, error: null, updatedAt: 0 }
      return [state, reload]
    }

    function shortRelative(iso) {
      if (!iso) return ''
      const then = new Date(iso).getTime()
      if (!Number.isFinite(then)) return ''
      const seconds = Math.max(1, Math.round((Date.now() - then) / 1000))
      if (seconds < 60) return `${seconds}s`
      if (seconds < 3600) return `${Math.round(seconds / 60)}m`
      if (seconds < 86400) return `${Math.round(seconds / 3600)}h`
      return `${Math.round(seconds / 86400)}d`
    }

    function openExternal(url) {
      if (!url) return
      try {
        window.open(url, '_blank', 'noopener,noreferrer')
      } catch {
        /* ignore */
      }
    }

    function extractCriteria(description) {
      const text = String(description ?? '')
      const items = []
      for (const line of text.split(/\r?\n/)) {
        const checked = /^\s*[-*]\s*\[( |x|X)\]\s+(.+)$/.exec(line)
        if (checked && checked[2]) {
          items.push({ done: checked[1].toLowerCase() === 'x', text: checked[2].trim() })
        }
      }
      if (items.length > 0) return items
      const lines = text.split(/\r?\n/)
      let collecting = false
      for (const line of lines) {
        if (/^\s*#{1,6}\s+/.test(line)) {
          collecting = /acceptance criteria|验收标准/i.test(line)
          continue
        }
        if (!collecting) continue
        const bullet = /^\s*(?:[-*]|\d+[.)])\s+(.+)$/.exec(line)
        if (bullet && bullet[1]) items.push({ done: false, text: bullet[1].trim() })
        if (items.length > 0 && /^\s*#{1,6}\s+/.test(line)) break
      }
      return items
    }

    /* ---------------------------------------------------------------- */
    /* Icons                                                             */
    /* ---------------------------------------------------------------- */

    function Svg({ size = 14, viewBox = '0 0 16 16', children, ...rest }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox,
        fill: 'none',
        'aria-hidden': true,
        style: { flex: 'none', display: 'block' },
        ...rest,
      }, children)
    }

    function WorkflowIcon(props) {
      return h(Svg, { viewBox: '0 0 24 24', ...props },
        h('path', { d: 'M5 6.5h6M13 6.5h6M5 17.5h6M13 17.5h6M8 9.5v5M16 9.5v5', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round' }),
        h('circle', { cx: '5', cy: '6.5', r: '2', fill: 'currentColor' }),
        h('circle', { cx: '19', cy: '6.5', r: '2', fill: 'currentColor' }),
        h('circle', { cx: '5', cy: '17.5', r: '2', fill: 'currentColor' }),
        h('circle', { cx: '19', cy: '17.5', r: '2', fill: 'currentColor' }),
      )
    }

    function ChevronDown({ size = 10 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' }, h('path', { d: 'M4 6l4 4 4-4', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function Refresh({ size = 13 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('path', { d: 'M13 8a5 5 0 1 1-1.5-3.55', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round' }),
        h('path', { d: 'M13 2.8v3.4H9.6', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function External({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('path', { d: 'M9 3h4v4M13 3L7 9', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M12 9.5V13H3V4h3.5', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function ArrowLeft({ size = 11 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' }, h('path', { d: 'M10 3L5 8l5 5', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function ArrowRight({ size = 11 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' }, h('path', { d: 'M6 3l5 5-5 5', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function Check({ size = 9 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' }, h('path', { d: 'M3 8.5l3 3 7-7', stroke: 'currentColor', strokeWidth: '2.2', strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function GitBranch({ size = 13 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('circle', { cx: '4', cy: '3.5', r: '1.6', stroke: 'currentColor', strokeWidth: '1.3' }),
        h('circle', { cx: '4', cy: '12.5', r: '1.6', stroke: 'currentColor', strokeWidth: '1.3' }),
        h('circle', { cx: '12', cy: '5.5', r: '1.6', stroke: 'currentColor', strokeWidth: '1.3' }),
        h('path', { d: 'M4 5.1v5.8M12 7.1c0 2.1-1.8 3.1-4 3.4', stroke: 'currentColor', strokeWidth: '1.3', strokeLinecap: 'round' }),
      )
    }

    function LinearMark({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('path', { d: 'M3 8a5 5 0 0 1 5-5', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round' }),
        h('path', { d: 'M3 10.6L5.4 13M3.2 8.2l4.6 4.6M6.2 3.4l6.4 6.4M8.9 3.2l3.9 3.9', stroke: 'currentColor', strokeWidth: '1.3', strokeLinecap: 'round' }),
      )
    }

    function Lock({ size = 11 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('rect', { x: '3.4', y: '7', width: '9.2', height: '6.4', rx: '1.6', stroke: 'currentColor', strokeWidth: '1.4' }),
        h('path', { d: 'M5.6 7V5.4a2.4 2.4 0 0 1 4.8 0V7', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round' }),
      )
    }

    function GraphIcon({ size = 13 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('path', { d: 'M4.5 5.5l3.5 2.4M11.5 10.1L8 7.9', stroke: 'currentColor', strokeWidth: '1.2', strokeLinecap: 'round' }),
        h('circle', { cx: '3.6', cy: '4.6', r: '1.7', stroke: 'currentColor', strokeWidth: '1.2' }),
        h('circle', { cx: '12.2', cy: '10.9', r: '1.7', stroke: 'currentColor', strokeWidth: '1.2' }),
        h('circle', { cx: '6.6', cy: '9.4', r: '1.4', stroke: 'currentColor', strokeWidth: '1.2' }),
      )
    }

    function Search({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('circle', { cx: '7', cy: '7', r: '3.8', stroke: 'currentColor', strokeWidth: '1.4' }),
        h('path', { d: 'M10 10l3 3', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round' }),
      )
    }

    function Plus({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' }, h('path', { d: 'M8 3.5v9M3.5 8h9', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round' }))
    }

    function Minus({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' }, h('path', { d: 'M3.5 8h9', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round' }))
    }

    function Fit({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('path', { d: 'M6 3H3v3M10 3h3v3M13 10v3h-3M3 10v3h3', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function Close({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' }, h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round' }))
    }

    function Locate({ size = 12 }) {
      return h(Svg, { size, viewBox: '0 0 16 16' },
        h('circle', { cx: '8', cy: '8', r: '3', stroke: 'currentColor', strokeWidth: '1.3' }),
        h('path', { d: 'M8 1.6v2M8 12.4v2M1.6 8h2M12.4 8h2', stroke: 'currentColor', strokeWidth: '1.3', strokeLinecap: 'round' }),
      )
    }

    /**
     * The role mark used by every workflow surface: hero launcher, header badge,
     * role menu, panel header and the panel tab title. Roles without artwork
     * (reviewer, viewer) keep the plain colour dot.
     */
    function AgentIcon({ role, size = 14 }) {
      const glyph = AGENT_GLYPH[role]
      const color = ROLE_COLOR[role] || ROLE_COLOR.viewer
      if (!glyph) return h('span', { className: 'adw-dot', style: { background: color.fg } })
      const width = Math.round(((size * glyph.width) / glyph.height) * 100) / 100
      return h('svg', {
        className: 'adw-agent-icon',
        width,
        height: size,
        viewBox: glyph.viewBox,
        fill: 'none',
        style: { color: color.fg, flex: 'none' },
        'aria-hidden': 'true',
        focusable: 'false',
      }, glyph.paths.map((path, index) => h('path', {
        key: index,
        d: path,
        fill: 'currentColor',
        fillRule: 'evenodd',
        clipRule: 'evenodd',
      })))
    }

    /**
     * Whole-page role tint.
     *
     * DSH paints the conversation column and the right panel itself, so the role
     * colour travels through custom properties on <html> plus stylesheet rules
     * that match those two regions by their own data attributes (the conversation
     * root carries `data-phase`, the right panel carries
     * `data-sidebar-right-session`). The left sidebar matches neither, which is
     * what keeps it untinted. The alpha itself lives at the top of the module,
     * where the stylesheet can interpolate it.
     */

    function roleTintRgb(hex) {
      const value = String(hex || '').replace('#', '')
      const full = value.length === 3 ? value.split('').map((part) => part + part).join('') : value
      return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16) || 0)
    }

    /**
     * Follow whichever conversation is on screen and paint its role colour.
     * Kept apart from the DOM wiring so it can be driven directly in tests:
     * `sync()` reads the visible conversation's session, asks the Host for its
     * role, and updates the custom properties; `dispose()` restores the base.
     */
    function createRoleTint(options) {
      const doc = options.document
      const request = options.request
      const retryDelay = options.retryDelay ?? 700
      // A blank conversation can have its agent preset switched in place (the
      // preset chip beside the workspace picker), which keeps the session id —
      // so the role has to be re-read while the conversation is still blank.
      const refreshMs = options.refreshMs ?? 1200
      const fadeMs = options.fadeMs ?? 420
      const targetAlpha = ROLE_TINT_ALPHA / 100
      let sessionId = null
      let role = null
      let resolvedAt = 0
      let disposed = false
      let washAlpha = 0
      let washRgb = null
      let frame = 0

      const rootOf = () => (doc ? doc.documentElement : null)
      const viewOf = () => (doc ? doc.defaultView : null)

      const writeWash = (alpha) => {
        const root = rootOf()
        if (!root || !root.style) return
        washAlpha = alpha
        const rgb = washRgb || [0, 0, 0]
        root.style.setProperty('--adw-tint-color', `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`)
        root.style.setProperty('--adw-wash', `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.round(alpha * 1000) / 1000})`)
        // The panel mixes its own opaque background with the same alpha, so both
        // regions fade on one curve instead of one lagging behind the other.
        root.style.setProperty('--adw-tint-alpha', `${Math.round(alpha * 10000) / 100}%`)
      }

      const stopFade = () => {
        const view = viewOf()
        if (frame && view && typeof view.cancelAnimationFrame === 'function') view.cancelAnimationFrame(frame)
        frame = 0
      }

      /**
       * Fade the old colour out, swap at the bottom, then fade the new one in.
       * A gradient cannot transition, so the value is interpolated per frame;
       * doing it here also keeps the panel and the conversation on one curve.
       */
      const fadeTo = (rgb, endAlpha, done) => {
        const view = viewOf()
        stopFade()
        const raf = view && typeof view.requestAnimationFrame === 'function' ? view.requestAnimationFrame.bind(view) : null
        if (!raf) {
          washRgb = rgb
          writeWash(endAlpha)
          if (done) done()
          return
        }
        const startAlpha = washAlpha
        const startRgb = washRgb
        const started = Date.now()
        const half = Math.max(60, fadeMs / 2)
        const step = () => {
          const elapsed = Date.now() - started
          if (elapsed < half) {
            washRgb = startRgb
            writeWash(startAlpha * (1 - elapsed / half))
          } else {
            washRgb = rgb
            const progress = Math.min(1, (elapsed - half) / half)
            writeWash(endAlpha * progress)
            if (progress >= 1) {
              frame = 0
              if (done) done()
              return
            }
          }
          frame = raf(step)
        }
        frame = raf(step)
      }

      const paint = () => {
        const root = rootOf()
        if (!root) return
        if (disposed || !role) {
          const clear = () => {
            const node = rootOf()
            if (!node) return
            node.removeAttribute('data-adw-role')
            if (node.style) {
              node.style.removeProperty('--adw-tint-color')
              node.style.removeProperty('--adw-wash')
              node.style.removeProperty('--adw-tint-alpha')
            }
            washRgb = null
            washAlpha = 0
          }
          if (washAlpha <= 0.0001 && !frame) {
            clear()
            return
          }
          fadeTo(washRgb, 0, clear)
          return
        }
        const [red, green, blue] = roleTintRgb((ROLE_COLOR[role] || ROLE_COLOR.viewer).fg)
        // The attribute comes first so the rule matches while the wash is still
        // transparent; writeWash supplies the colour as the fade runs.
        root.setAttribute('data-adw-role', role)
        fadeTo([red, green, blue], targetAlpha)
      }

      const commit = (nextRole) => {
        const changed = nextRole !== role
        role = nextRole
        // Only a real change repaints. Re-reading the same role (the blank
        // conversation is polled so an in-place preset switch is noticed) must not
        // restart the fade, or the background pulses every refresh.
        if (changed) paint()
        if (changed && typeof options.onRoleChange === 'function') {
          try {
            options.onRoleChange(sessionId, role)
          } catch {
            /* a listener must not break the tint */
          }
        }
      }

      const visibleConversation = () => {
        const nodes = doc && doc.querySelectorAll ? [...doc.querySelectorAll('[data-conversation-content]')] : []
        if (nodes.length <= 1) return nodes[0] ?? null
        // Measuring forces layout, and this runs while the answer streams in;
        // only embedded occurrences make the choice ambiguous.
        return nodes.find((node) => {
          if (typeof node.getClientRects === 'function') return node.getClientRects().length > 0
          return node.offsetParent !== null
        }) ?? nodes[0]
      }

      // A session created by the hero launcher is not live for a moment, so the
      // first read can fail before its preset is registered. Retry a few times
      // rather than leaving a brand-new conversation untinted.
      const resolveRole = async (id, tries) => {
        try {
          const info = await request(id)
          if (disposed || sessionId !== id) return undefined
          return (info && info.role) || null
        } catch {
          if (disposed || sessionId !== id) return undefined
          if (tries <= 1) return null
          await new Promise((resolve) => setTimeout(resolve, retryDelay))
          if (disposed || sessionId !== id) return undefined
          return resolveRole(id, tries - 1)
        }
      }

      const sync = async () => {
        if (disposed) return null
        const node = visibleConversation()
        const next = node && typeof node.getAttribute === 'function' ? node.getAttribute('data-conversation-session') : null
        const phaseNode = node && typeof node.closest === 'function' ? node.closest('[data-phase]') : null
        const phase = phaseNode && typeof phaseNode.getAttribute === 'function' ? phaseNode.getAttribute('data-phase') : null
        const blank = phase === 'hero' || phase === 'settling'
        const switched = next !== sessionId
        if (!switched && !(blank && Date.now() - resolvedAt >= refreshMs)) return role
        if (switched) {
          sessionId = next
          if (!next) {
            commit(null)
            return null
          }
          // Leave the previous wash in place until the new role is known: clearing
          // here would fade out and back in on every session switch.
        }
        resolvedAt = Date.now()
        const previous = sessionId
        const resolved = await resolveRole(next, 3)
        if (resolved === undefined || disposed || sessionId !== previous) return role
        commit(resolved)
        return role
      }

      const dispose = () => {
        disposed = true
        stopFade()
        role = null
        washAlpha = 0
        washRgb = null
        const root = rootOf()
        if (root) {
          root.removeAttribute('data-adw-role')
          if (root.style) {
            root.style.removeProperty('--adw-tint-color')
            root.style.removeProperty('--adw-wash')
            root.style.removeProperty('--adw-tint-alpha')
          }
        }
      }

      return { sync, dispose }
    }

    function RoleChip({ role, label, issueId }) {
      const color = ROLE_COLOR[role] || ROLE_COLOR.viewer
      return h('span', {
        className: 'adw-role-chip',
        style: { color: color.fg },
      }, h(AgentIcon, { role, size: 13 }), label || ROLE_LABEL[role] || role, issueId ? h('span', { className: 'adw-badge-code', style: { color: color.fg } }, issueId) : null)
    }

    /* ---------------------------------------------------------------- */
    /* Role badge and switcher                                           */
    /* ---------------------------------------------------------------- */

    function RoleBadge({ sessionId, t, openPanel, openRole, startBuilder, prepareRole, prepareBuilder }) {
      const [state, refresh] = usePolling(`/session?sessionId=${encodeURIComponent(sessionId)}`, 30000, { key: `session:${sessionId}` })
      const [open, setOpen] = React.useState(false)
      const [position, setPosition] = React.useState(null)
      const [busy, setBusy] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [builderIssues, setBuilderIssues] = React.useState(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const info = state.data
      const role = info?.role ?? null
      const issueId = info?.binding?.issueId ?? (info?.roles?.builders ?? []).find((item) => item.sessionId === sessionId)?.issueId ?? null

      React.useEffect(() => {
        if (!open) return
        const close = (event) => {
          if (menuRef.current && menuRef.current.contains(event.target)) return
          if (triggerRef.current && triggerRef.current.contains(event.target)) return
          setOpen(false)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('mousedown', close)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', close)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])

      React.useEffect(() => {
        if (!role) return
        // A Builder with no issue yet has nothing to show: opening the panel would
        // drop the user on an empty picker. It opens once an issue is bound (the
        // dependency below re-runs) or when they open it themselves.
        if (role === 'builder' && !issueId) return
        const key = `adw:auto-open:${sessionId}`
        try {
          if (window.localStorage.getItem(key)) return
          window.localStorage.setItem(key, '1')
        } catch {
          return
        }
        const timer = window.setTimeout(() => {
          openPanel()
        }, 650)
        return () => window.clearTimeout(timer)
      }, [role, sessionId, issueId, openPanel])

      if (!role) return null

      const color = ROLE_COLOR[role] || ROLE_COLOR.viewer
      const label = info?.roleLabel || ROLE_LABEL[role] || role

      const toggle = () => {
        if (!open && triggerRef.current) {
          const rect = triggerRef.current.getBoundingClientRect()
          setPosition({ top: rect.bottom + 6, right: Math.max(12, window.innerWidth - rect.right) })
        }
        setOpen((value) => !value)
      }

      const run = async (key, action) => {
        setBusy(key)
        setNotice(null)
        try {
          await action()
          setOpen(false)
          void refresh()
        } catch (error) {
          setNotice(error.message)
        } finally {
          setBusy(null)
        }
      }

      const doRole = (target) => run(`role:${target}`, async () => {
        const prepared = await prepareRole(sessionId, target)
        if (prepared.sessionId && prepared.sessionId !== sessionId) {
          if (window.__adwOpenSession) window.__adwOpenSession(prepared.sessionId)
        } else if (prepared.create) {
          if (window.__adwStartSession) window.__adwStartSession(target)
        }
      })

      const doBuilder = (identifier) => run(`builder:${identifier}`, async () => {
        const prepared = await prepareBuilder(sessionId, identifier)
        if (prepared.sessionId && prepared.sessionId !== sessionId) {
          if (window.__adwOpenSession) window.__adwOpenSession(prepared.sessionId)
        } else {
          if (window.__adwStartSession) window.__adwStartSession('builder')
        }
      })

      const loadBuilderIssues = async () => {
        if (builderIssues) return
        setBusy('issues')
        setNotice(null)
        try {
          const data = await getJson(`/linear/issues?sessionId=${encodeURIComponent(sessionId)}`)
          setBuilderIssues((data.issues || []).filter((issue) => issue.state?.group !== 'Done' && issue.state?.group !== 'Canceled'))
        } catch (error) {
          setNotice(error.message)
        } finally {
          setBusy(null)
        }
      }

      const knownIssueIds = new Set((info?.roles?.builders ?? []).map((item) => item.issueId))
      const pickerIssues = (builderIssues || []).filter((issue) => !knownIssueIds.has(issue.identifier))
      const roles = info?.roles ?? { planner: null, architect: null, builders: [] }
      const workspaceLabel = info?.workspaceName || (info?.workspace ? info.workspace.split(/[\\/]/).filter(Boolean).slice(-1)[0] : '') || 'workspace'

      return h(React.Fragment, null,
        h('button', {
          ref: triggerRef,
          type: 'button',
          className: 'adw-badge',
          style: { color: color.fg },
          title: t('badge.title', { role: label }),
          onClick: toggle,
        },
          h(AgentIcon, { role, size: 14 }),
          h('span', null, label),
          issueId ? h('span', { className: 'adw-badge-code', style: { color: color.fg } }, issueId) : null,
          h(ChevronDown, { size: 9 }),
        ),
        open && position ? ReactDOM.createPortal(
          h('div', {
            ref: menuRef,
            className: 'adw-menu adw-root',
            style: { top: position.top, right: position.right },
          },
            h('div', { className: 'adw-menu-head' },
              h('span', null, t('menu.title')),
              h('span', { className: 'adw-mono', style: { textTransform: 'none', letterSpacing: 0 } }, workspaceLabel),
            ),
            notice ? h('div', { className: 'adw-menu-empty adw-error' }, notice) : null,

            h('div', { className: 'adw-menu-section' }, t('menu.roles')),
            h('button', {
              type: 'button',
              className: 'adw-menu-row',
              disabled: busy !== null,
              onClick: () => doRole('planner'),
            },
              h(RoleChip, { role: 'planner', label: 'Planner' }),
              h('span', { className: 'adw-grow' },
                h('div', null, roles.planner ? t('menu.openPlanner') : t('menu.startPlanner')),
                h('div', { className: 'adw-sub' }, roles.planner ? t('menu.onePerWorkspace') : t('menu.productDiscovery')),
              ),
            ),
            h('button', {
              type: 'button',
              className: 'adw-menu-row',
              disabled: busy !== null,
              onClick: () => doRole('architect'),
            },
              h(RoleChip, { role: 'architect', label: 'Architect' }),
              h('span', { className: 'adw-grow' },
                h('div', null, roles.architect ? t('menu.openArchitect') : t('menu.startArchitect')),
                h('div', { className: 'adw-sub' }, roles.architect ? t('menu.onePerWorkspace') : t('menu.linearPlanning')),
              ),
            ),

            h('div', { className: 'adw-menu-sep' }),
            h('div', { className: 'adw-menu-section' }, t('menu.builders')),
            (roles.builders || []).map((builder) =>
              h('button', {
                key: builder.issueId,
                type: 'button',
                className: 'adw-menu-row',
                disabled: busy !== null,
                onClick: () => {
                  setOpen(false)
                  if (builder.sessionId && builder.sessionId !== sessionId && window.__adwOpenSession) window.__adwOpenSession(builder.sessionId)
                },
              },
                h(RoleChip, { role: 'builder', label: 'Builder', issueId: builder.issueId }),
                h('span', { className: 'adw-grow' }, h('div', null, t('menu.openBuilder', { issue: builder.issueId }))),
              ),
            ),
            h('button', {
              type: 'button',
              className: 'adw-menu-row',
              disabled: busy !== null,
              onClick: () => {
                void loadBuilderIssues()
              },
            },
              h('span', { style: { width: 18, textAlign: 'center', color: '#34d399', fontWeight: 700 } }, '+'),
              h('span', { className: 'adw-grow' }, h('div', null, t('menu.newBuilder')), h('div', { className: 'adw-sub' }, t('menu.newBuilderHint'))),
            ),
            builderIssues ? h('div', { style: { padding: '0 6px 6px' } },
              h('input', {
                className: 'adw-input',
                placeholder: t('menu.filterIssues'),
                onChange: (event) => {
                  const query = event.target.value.toLowerCase()
                  const list = document.getElementById('adw-builder-issue-list')
                  if (list) {
                    for (const child of list.children) {
                      const text = child.textContent.toLowerCase()
                      child.style.display = query === '' || text.includes(query) ? 'flex' : 'none'
                    }
                  }
                },
              }),
              h('div', { id: 'adw-builder-issue-list', style: { marginTop: 4 } },
                pickerIssues.length === 0
                  ? h('div', { className: 'adw-menu-empty' }, t('menu.noIssues'))
                  : pickerIssues.slice(0, 30).map((issue) =>
                    h('button', {
                      key: issue.identifier,
                      type: 'button',
                      className: 'adw-menu-row',
                      disabled: busy !== null,
                      onClick: () => doBuilder(issue.identifier),
                    },
                      h('span', { className: 'adw-issue-key' }, issue.identifier),
                      h('span', { className: 'adw-grow' },
                        h('div', { className: 'adw-sub', style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12 } }, issue.title),
                        h('div', { className: 'adw-sub' }, `${issue.state?.name || ''}${issue.priorityLabel ? ' · ' + issue.priorityLabel : ''}`),
                      ),
                    ),
                  ),
              ),
            ) : null,

            h('div', { className: 'adw-menu-sep' }),
            h('button', {
              type: 'button',
              className: 'adw-menu-row',
              onClick: () => {
                setOpen(false)
                openPanel()
              },
            },
              h(WorkflowIcon, { size: 15 }),
              h('span', { className: 'adw-grow' }, h('div', null, t('menu.openPanel')), h('div', { className: 'adw-sub' }, t('menu.openPanelHint'))),
            ),
            h('div', { className: 'adw-menu-sep' }),
            h('div', { className: 'adw-menu-section', style: { display: 'flex', gap: 12 } },
              h('span', { className: info?.providers?.linear?.configured ? 'adw-ok' : 'adw-warn' }, `Linear ${info?.providers?.linear?.configured ? '✓' : '—'}`),
              h('span', { className: info?.providers?.github?.configured ? 'adw-ok' : 'adw-warn' }, `GitHub ${info?.providers?.github?.configured ? '✓' : '—'}`),
              h('span', { style: { marginLeft: 'auto' } }, info?.updatedAt ? shortRelative(info.updatedAt) : ''),
            ),
          ),
          document.body,
        ) : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* Bind issue button (Builder panel)                                 */
    /* ---------------------------------------------------------------- */

    function IssuePicker({ issues, onBind, busy, t }) {
      const [query, setQuery] = React.useState('')
      const filtered = (issues || []).filter((issue) => {
        if (!query) return true
        const haystack = `${issue.identifier} ${issue.title}`.toLowerCase()
        return haystack.includes(query.toLowerCase())
      })
      return h('div', { className: 'adw-card' },
        h('div', { className: 'adw-card-title' }, t('builder.bindTitle')),
        h('div', { className: 'adw-hint' }, t('builder.bindHint')),
        h('input', {
          className: 'adw-input',
          style: { marginTop: 8 },
          placeholder: t('builder.bindSearch'),
          value: query,
          onChange: (event) => setQuery(event.target.value),
        }),
        h('div', { className: 'adw-issue-list', style: { marginTop: 6 } },
          filtered.slice(0, 25).map((issue) =>
            h('div', { key: issue.identifier, className: 'adw-issue-row', style: { cursor: 'default' } },
              h('span', { className: 'adw-issue-key' }, issue.identifier),
              h('span', { className: 'adw-issue-main' },
                h('div', { className: 'adw-issue-title' }, issue.title),
                h('div', { className: 'adw-issue-meta' }, issue.state?.name || '', issue.priorityLabel ? ` · ${issue.priorityLabel}` : ''),
              ),
              h('button', { type: 'button', className: 'adw-btn', disabled: busy, onClick: () => onBind(issue.identifier) }, t('builder.bind')),
            ),
          ),
          filtered.length === 0 ? h('div', { className: 'adw-empty' }, t('builder.noIssues')) : null,
        ),
      )
    }

    /* ---------------------------------------------------------------- */
    /* Credential card                                                   */
    /* ---------------------------------------------------------------- */

    function DescriptionBlock({ text }) {
      const lines = String(text ?? '').split(/\r?\n/)
      const nodes = []
      lines.forEach((line, index) => {
        if (/^\s*[-*]\s*\[[ xX]\]\s+/.test(line)) return
        const heading = /^\s*(#{1,6})\s+(.+)$/.exec(line)
        if (heading) {
          nodes.push(h('div', {
            key: index,
            style: { fontWeight: 600, fontSize: 12.5, marginTop: index === 0 ? 0 : 10, marginBottom: 3, color: 'var(--dsw-alias-label-primary)' },
          }, heading[2]))
          return
        }
        const bullet = /^\s*[-*]\s+(.+)$/.exec(line)
        if (bullet) {
          nodes.push(h('div', { key: index, style: { display: 'flex', gap: 6, padding: '1px 0' } },
            h('span', { style: { color: 'var(--dsw-alias-label-quaternary)' } }, '•'),
            h('span', null, bullet[1]),
          ))
          return
        }
        if (!line.trim()) {
          nodes.push(h('div', { key: index, style: { height: 5 } }))
          return
        }
        nodes.push(h('div', { key: index, style: { padding: '1px 0' } }, line))
      })
      return h('div', { className: 'adw-issue-desc', style: { borderTop: 0, paddingTop: 0, marginTop: 0 } }, nodes)
    }

    /* ---------------------------------------------------------------- */
    /* Hero workflow launcher                                            */
    /* ---------------------------------------------------------------- */

    function HeroLauncher({ sessionId, t, startRole }) {
      const [busy, setBusy] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const roles = ['planner', 'architect', 'builder']
      const go = async (role) => {
        setBusy(role)
        setNotice(null)
        try {
          await startRole(sessionId, role)
        } catch (error) {
          // Swallowing this made a refused start look like a dead button.
          setNotice(error.message)
        } finally {
          setBusy(null)
        }
      }
      return h('div', { className: 'adw-hero adw-root' },
        h('span', { className: 'adw-hero-label' }, t('hero.label')),
        roles.map((role) => {
          const color = ROLE_COLOR[role]
          return h('button', {
            key: role,
            type: 'button',
            className: 'adw-hero-pill',
            disabled: busy !== null,
            title: t('hero.start', { role: ROLE_LABEL[role] }),
            style: { color: color.fg },
            onClick: () => void go(role),
          },
            h(AgentIcon, { role, size: 15 }),
            ROLE_LABEL[role],
          )
        }),
        notice ? h('span', { className: 'adw-error', style: { fontSize: 11, marginLeft: 4 }, title: notice }, notice) : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* Credential card                                                   */
    /* ---------------------------------------------------------------- */

    function CredentialCard({ provider, status, onSave, onClear, t, hint }) {
      const [value, setValue] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const configured = Boolean(status?.configured)
      const save = async () => {
        if (!value.trim()) return
        setBusy(true)
        setNotice(null)
        try {
          await onSave(provider, value.trim())
          setValue('')
          setNotice({ kind: 'ok', text: t('credentials.saved') })
        } catch (error) {
          setNotice({ kind: 'error', text: error.message })
        } finally {
          setBusy(false)
        }
      }
      const clear = async () => {
        setBusy(true)
        setNotice(null)
        try {
          await onClear(provider)
          setNotice({ kind: 'ok', text: t('credentials.removed') })
        } catch (error) {
          setNotice({ kind: 'error', text: error.message })
        } finally {
          setBusy(false)
        }
      }
      return h('div', { className: 'adw-card adw-connect' },
        h('div', { className: 'adw-card-title' },
          h('span', null, provider === 'linear' ? 'Linear' : 'GitHub'),
          h('span', { className: configured ? 'adw-ok' : 'adw-warn', style: { fontSize: 11, fontWeight: 500 } },
            configured ? t('credentials.configured', { source: status?.source ?? 'store' }) : t('credentials.missing')),
        ),
        hint ? h('div', { className: 'adw-hint' }, hint) : null,
        h('div', { className: 'adw-form-row' },
          h('input', {
            className: 'adw-input',
            type: 'password',
            autoComplete: 'off',
            spellCheck: false,
            placeholder: provider === 'linear' ? 'lin_api_...' : 'ghp_...',
            value,
            onChange: (event) => setValue(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter') void save()
            },
          }),
          h('button', { type: 'button', className: 'adw-btn adw-btn-primary', disabled: busy || !value.trim(), onClick: () => void save() }, t('credentials.save')),
          configured ? h('button', { type: 'button', className: 'adw-btn', disabled: busy, onClick: () => void clear() }, t('credentials.remove')) : null,
        ),
        notice ? h('div', { className: notice.kind === 'ok' ? 'adw-hint adw-ok' : 'adw-error' }, notice.text) : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* Panel body                                                        */
    /* ---------------------------------------------------------------- */

    function PanelBody({ sessionId, t, saveCredential, clearCredential }) {
      const [state, reload] = usePolling(`/panel?sessionId=${encodeURIComponent(sessionId)}`, 20000, { key: `panel:${sessionId}` })
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const data = state.data
      const role = data?.role ?? null

      const call = async (action) => {
        setBusy(true)
        setNotice(null)
        try {
          await action()
          await reload()
        } catch (error) {
          setNotice(error.message)
        } finally {
          setBusy(false)
        }
      }

      const saveSettings = (patch) => call(async () => {
        await postJson('/settings', { sessionId, ...patch })
      })

      const saveCred = async (provider, token) => {
        await saveCredential(provider, token)
        await reload()
      }

      const clearCred = async (provider) => {
        await clearCredential(provider)
        await reload()
      }

      const bindIssue = (identifier) => call(async () => {
        await postJson('/builder/bind', { sessionId, issueId: identifier })
      })

      if (state.loading && !data) {
        return h('div', { className: 'adw-panel adw-root' },
          h('div', { className: 'adw-panel-head' }, h('div', { className: 'adw-skeleton', style: { width: 120 } })),
          h('div', { className: 'adw-panel-body' },
            h('div', { className: 'adw-skeleton', style: { width: '80%' } }),
            h('div', { className: 'adw-skeleton', style: { width: '60%' } }),
            h('div', { className: 'adw-skeleton', style: { width: '70%' } }),
          ),
        )
      }

      if (state.error && !data) {
        return h('div', { className: 'adw-panel adw-root' },
          h('div', { className: 'adw-panel-body' },
            h('div', { className: 'adw-error' }, state.error),
            h('button', { type: 'button', className: 'adw-btn', onClick: () => void reload() }, t('common.retry')),
          ),
        )
      }

      if (!role) {
        return h('div', { className: 'adw-panel adw-root' },
          h('div', { className: 'adw-panel-body' },
            h('div', { className: 'adw-empty' }, t('panel.noRole')),
          ),
        )
      }

      const roleTitle = role === 'planner'
        ? t('panel.brainstorm')
        : role === 'architect'
          ? t('panel.planning')
          : role === 'builder'
            ? t('panel.issue')
            : role === 'reviewer'
              ? t('panel.review')
              : t('panel.title')

      return h('div', { className: 'adw-panel adw-root' },
        h('div', { className: 'adw-panel-head' },
          h(RoleChip, { role, label: data.roleLabel, issueId: data.issue?.identifier || data.issueId }),
          h('div', { className: 'adw-grow' },
            h('div', { className: 'adw-panel-title' }, roleTitle),
            h('div', { className: 'adw-panel-sub' }, data.workspaceName || data.workspace || ''),
          ),
          h('button', {
            type: 'button',
            className: 'adw-btn adw-icon-btn',
            title: t('common.refresh'),
            onClick: () => void reload(),
          }, h(Refresh)),
        ),
        h('div', { className: 'adw-panel-body' },
          state.error && data
            ? h('div', { className: 'adw-card adw-error', style: { display: 'flex', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between' } },
              h('span', null, `${t('common.refreshFailed')}: ${state.error}`),
              h('button', { type: 'button', className: 'adw-btn adw-icon-btn', title: t('common.retry'), onClick: () => void reload() }, h(Refresh)),
            )
            : null,
          notice ? h('div', { className: 'adw-card adw-error' }, notice) : null,
          role === 'planner' ? h(BrainstormPanel, { sessionId, data, t }) : null,
          role === 'architect' ? h(ArchitectPanel, { sessionId, data, t, busy, saveSettings, saveCred, clearCred, reload }) : null,
          role === 'builder' ? h(BuilderPanel, { data, t, busy, bindIssue, saveCred, clearCred, saveSettings, reload }) : null,
          role === 'reviewer' ? h(ReviewerPanel, { data, t }) : null,
          role === 'viewer' ? h('div', { className: 'adw-empty' }, t('panel.viewer')) : null,
          h('div', { className: 'adw-footer' },
            `${t('common.updated')} ${state.updatedAt ? shortRelative(new Date(state.updatedAt).toISOString()) : '—'}`,
            state.error && data ? h('span', { className: 'adw-warn' }, ` · ${t('common.stale')}`) : null,
          ),
        ),
      )
    }

    /* ---------------------------------------------------------------- */
    /* Shared panel pieces                                               */
    /* ---------------------------------------------------------------- */

    function Segmented({ value, options, onChange }) {
      return h('div', { className: 'adw-seg', role: 'tablist' },
        options.map((option) =>
          h('button', {
            key: option.value,
            type: 'button',
            role: 'tab',
            'aria-selected': value === option.value,
            className: `adw-seg-btn${value === option.value ? ' active' : ''}`,
            onClick: () => onChange(option.value),
          }, option.icon ? option.icon() : null, option.label),
        ),
      )
    }

    function EmptyState({ title, body }) {
      return h('div', { className: 'adw-empty-state' },
        h('div', { className: 'adw-empty-title' }, title),
        body ? h('div', { className: 'adw-empty-body' }, body) : null,
      )
    }

    function ProgressRing({ value, size = 42 }) {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
      const radius = (size - 7) / 2
      const circumference = 2 * Math.PI * radius
      const dash = (clamped / 100) * circumference
      return h('svg', { className: 'adw-ring', width: size, height: size, viewBox: `0 0 ${size} ${size}`, 'aria-hidden': true },
        h('circle', { cx: size / 2, cy: size / 2, r: radius, fill: 'none', stroke: 'var(--dsw-alias-border-l2)', strokeWidth: 3.5 }),
        h('circle', {
          cx: size / 2,
          cy: size / 2,
          r: radius,
          fill: 'none',
          stroke: 'var(--dsw-alias-state-business-primary)',
          strokeWidth: 3.5,
          strokeLinecap: 'round',
          strokeDasharray: `${dash} ${Math.max(0, circumference - dash)}`,
          transform: `rotate(-90 ${size / 2} ${size / 2})`,
        }),
        h('text', { x: '50%', y: '50%', textAnchor: 'middle', dominantBaseline: 'central', className: 'adw-ring-text' }, `${clamped}%`),
      )
    }

    /* ---------------------------------------------------------------- */
    /* Feature map (Planner brainstorm)                                  */
    /* ---------------------------------------------------------------- */

    const KIND_COLOR = {
      idea: '#38bdf8',
      decision: '#34d399',
      requirement: '#f59e0b',
      constraint: '#a78bfa',
      question: '#fbbf24',
      'out-of-scope': '#94a3b8',
    }
    const KIND_ORDER = ['idea', 'requirement', 'decision', 'constraint', 'question', 'out-of-scope']
    const GRAPH_W = 360
    const GRAPH_H = 420

    function kindColor(kind) {
      return KIND_COLOR[kind] || '#94a3b8'
    }

    function truncateLabel(label, max) {
      const value = String(label ?? '')
      return value.length > max ? `${value.slice(0, max - 1)}…` : value
    }

    /**
     * Label metrics.
     *
     * The old box estimate assumed a ~5px advance per character, but a
     * full-width CJK glyph is about one em (10.5px), so a Chinese label painted
     * roughly twice the width it reserved and overlapped its neighbours. Measure
     * the real string once per label; without a canvas (the browserless test
     * runtime) fall back to a character-class estimate.
     */
    const LABEL_FONT_SIZE = 10.5
    const LABEL_LINE = 12.5
    const LABEL_GAP = 9

    function isFullWidth(code) {
      return (code >= 0x1100 && code <= 0x115f)
        || (code >= 0x2e80 && code <= 0xa4cf)
        || (code >= 0xac00 && code <= 0xd7a3)
        || (code >= 0xf900 && code <= 0xfaff)
        || (code >= 0xfe30 && code <= 0xfe4f)
        || (code >= 0xff00 && code <= 0xff60)
        || (code >= 0xffe0 && code <= 0xffe6)
    }

    function estimateLabelWidth(text, fontSize = LABEL_FONT_SIZE) {
      let width = 0
      for (const char of String(text ?? '')) {
        width += isFullWidth(char.codePointAt(0)) ? fontSize : fontSize * 0.56
      }
      return Math.ceil(width)
    }

    const labelWidthCache = new Map()
    let measureContext = null

    function measureLabelWidth(text, fontSize = LABEL_FONT_SIZE) {
      const key = `${fontSize}:${text}`
      const cached = labelWidthCache.get(key)
      if (cached !== undefined) return cached
      let width = 0
      try {
        if (measureContext === null) {
          const canvas = typeof document !== 'undefined' && typeof document.createElement === 'function'
            ? document.createElement('canvas')
            : null
          measureContext = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : false
        }
        if (measureContext) {
          measureContext.font = `500 ${fontSize}px "Segoe UI", system-ui, -apple-system, sans-serif`
          width = measureContext.measureText(String(text ?? '')).width
        }
      } catch {
        width = 0
      }
      if (!width || !Number.isFinite(width)) width = estimateLabelWidth(text, fontSize)
      const value = Math.ceil(width) + 2
      if (labelWidthCache.size > 2000) labelWidthCache.clear()
      labelWidthCache.set(key, value)
      return value
    }

    function groupKeyOf(node, groupBy) {
      if (groupBy === 'turn') return `turn:${node.turn ?? 0}`
      if (groupBy === 'kind') return node.kind || 'idea'
      return 'all'
    }

    function groupLabelOf(key, t) {
      if (key === 'all') return t('brainstorm.groupFree')
      if (key.startsWith('turn:')) return t('brainstorm.turn', { turn: key.slice(5) })
      return t(`brainstorm.kind.${key}`)
    }

    function groupColorOf(key) {
      if (key.startsWith('turn:')) return '#7c8aa0'
      return kindColor(key)
    }

    function groupSortKey(key) {
      if (key === 'all') return 0
      if (key.startsWith('turn:')) return 1000 + Number(key.slice(5))
      const index = KIND_ORDER.indexOf(key)
      return index >= 0 ? index : 99
    }

    /**
     * Constellation anchors: the largest group holds the centre, the others
     * orbit it on an ellipse. This gives the big cluster the room it needs and
     * reads as one hub with satellites instead of a grid of boxes.
     */
    function groupAnchors(groupKeys, width, height, counts) {
      const anchors = new Map()
      const keys = [...groupKeys]
      if (keys.length === 0) return anchors
      keys.sort((a, b) => ((counts?.get(b) ?? 1) - (counts?.get(a) ?? 1)) || (groupSortKey(a) - groupSortKey(b)))
      const cx = width / 2
      const cy = height / 2
      anchors.set(keys[0], { x: cx, y: cy, w: width, h: height })
      const satellites = keys.slice(1)
      const rx = Math.min(width * 0.37, 190)
      const ry = Math.min(height * 0.31, 102)
      satellites.forEach((key, index) => {
        const angle = -Math.PI / 2 + (index * Math.PI * 2) / Math.max(satellites.length, 1)
        anchors.set(key, {
          x: Math.max(30, Math.min(width - 30, cx + Math.cos(angle) * rx)),
          y: Math.max(24, Math.min(height - 24, cy + Math.sin(angle) * ry)),
        })
      })
      return anchors
    }

    /**
     * Semantic zoom tiers. The thresholds have a small hysteresis band so a
     * two-finger wheel resting near a boundary does not strobe labels on/off.
     */
    const LOD_OVERVIEW = 0.88
    const LOD_DETAIL = 1.22

    function lodForScale(scale, previous) {
      if (previous === 'overview') return scale > LOD_OVERVIEW + 0.06 ? 'standard' : 'overview'
      if (previous === 'detail') return scale < LOD_DETAIL - 0.06 ? 'standard' : 'detail'
      if (previous === 'standard') {
        if (scale < LOD_OVERVIEW - 0.04) return 'overview'
        if (scale > LOD_DETAIL + 0.06) return 'detail'
        return 'standard'
      }
      return scale <= LOD_OVERVIEW ? 'overview' : scale >= LOD_DETAIL ? 'detail' : 'standard'
    }

    function nodeDegree(nodes, edges) {
      const degree = new Map(nodes.map((node) => [node.id, 0]))
      for (const edge of edges) {
        if (degree.has(edge.from)) degree.set(edge.from, degree.get(edge.from) + 1)
        if (degree.has(edge.to)) degree.set(edge.to, degree.get(edge.to) + 1)
      }
      return degree
    }

    function hashString(value) {
      let hash = 2166136261
      const text = String(value ?? '')
      for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index)
        hash = Math.imul(hash, 16777619)
      }
      return Math.abs(hash)
    }

    function convexHull(points) {
      if (points.length <= 2) return points.slice()
      const sorted = [...points].sort((a, b) => (a.x - b.x) || (a.y - b.y))
      const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
      const lower = []
      for (const point of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop()
        lower.push(point)
      }
      const upper = []
      for (let index = sorted.length - 1; index >= 0; index -= 1) {
        const point = sorted[index]
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop()
        upper.push(point)
      }
      lower.pop()
      upper.pop()
      return lower.concat(upper)
    }

    function smoothClosedPath(points) {
      if (points.length < 3) return ''
      const count = points.length
      let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
      for (let index = 0; index < count; index += 1) {
        const p0 = points[(index - 1 + count) % count]
        const p1 = points[index]
        const p2 = points[(index + 1) % count]
        const p3 = points[(index + 2) % count]
        const c1x = p1.x + (p2.x - p0.x) / 6
        const c1y = p1.y + (p2.y - p0.y) / 6
        const c2x = p2.x - (p3.x - p1.x) / 6
        const c2y = p2.y - (p3.y - p1.y) / 6
        path += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
      }
      return `${path} Z`
    }

    /**
     * Deterministic constellation layout.
     *
     * The largest group holds the centre anchor and the others orbit it. A
     * capped repulsion plus label-aware rectangle separation keeps points from
     * stacking; anchors keep each island around its own orbit instead of
     * collapsing into one blob. The same nodes always produce the same picture.
     */
    function computeRelationLayout(nodes, edges, width, height, options = {}) {
      const positions = new Map()
      if (nodes.length === 0) return positions
      const groupBy = options.groupBy || 'none'
      const groupOf = new Map(nodes.map((node) => [node.id, groupKeyOf(node, groupBy)]))
      const groups = new Map()
      for (const node of nodes) {
        const key = groupOf.get(node.id)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(node)
      }
      const keys = [...groups.keys()]
      const counts = new Map(keys.map((key) => [key, groups.get(key).length]))
      const anchors = options.anchors instanceof Map ? options.anchors : groupAnchors(keys, width, height, counts)
      const labeled = options.labeled instanceof Set ? options.labeled : null
      const degree = options.degree
      const widths = options.widths
      const radiusOf = (id) => 3.4 + Math.min(5.2, (degree?.get(id) ?? 0) * 0.85)
      const boxOf = (node, point) => {
        const radius = radiusOf(node.id)
        const labelWidth = labeled && labeled.has(node.id) ? (widths?.get(node.id) ?? 0) + LABEL_GAP : 0
        return { x: point.x - radius - 2, y: point.y - 7, w: radius * 2 + 4 + labelWidth, h: 14 }
      }
      const order = [...nodes].sort((a, b) => {
        const groupA = groupKeyOf(a, groupBy)
        const groupB = groupKeyOf(b, groupBy)
        const sizeA = counts.get(groupA) ?? 0
        const sizeB = counts.get(groupB) ?? 0
        if (sizeA !== sizeB) return sizeB - sizeA
        const byTurn = (a.turn ?? 0) - (b.turn ?? 0)
        if (byTurn !== 0) return byTurn
        const byKind = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
        if (byKind !== 0) return byKind
        return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0
      })
      const golden = Math.PI * (3 - Math.sqrt(5))
      const seats = new Map()
      for (const node of order) {
        const key = groupOf.get(node.id)
        const anchor = anchors.get(key) ?? { x: width / 2, y: height / 2 }
        const seat = seats.get(key) ?? 0
        seats.set(key, seat + 1)
        const radius = seat === 0 ? 0 : 8 + Math.sqrt(seat) * 11
        const angle = seat * golden + ((hashString(node.id) % 100) / 100) * 0.08
        positions.set(node.id, {
          x: anchor.x + Math.cos(angle) * radius,
          y: anchor.y + Math.sin(angle) * radius,
          vx: 0,
          vy: 0,
        })
      }

      const iterations = 300
      for (let step = 0; step < iterations; step += 1) {
        const alpha = 1 - step / iterations
        for (let i = 0; i < order.length; i += 1) {
          const a = positions.get(order[i].id)
          for (let j = i + 1; j < order.length; j += 1) {
            const b = positions.get(order[j].id)
            let dx = b.x - a.x
            let dy = b.y - a.y
            let d2 = dx * dx + dy * dy
            if (d2 < 0.01) {
              dx = 0.4
              dy = 0.3
              d2 = 0.25
            }
            const d = Math.sqrt(d2)
            const sameGroup = groupOf.get(order[i].id) === groupOf.get(order[j].id)
            const force = Math.min(5, (sameGroup ? 600 : 960) / d2) * alpha
            const fx = (dx / d) * force
            const fy = (dy / d) * force
            a.vx -= fx
            a.vy -= fy
            b.vx += fx
            b.vy += fy
          }
        }
        for (const edge of edges) {
          const a = positions.get(edge.from)
          const b = positions.get(edge.to)
          if (!a || !b) continue
          const dx = b.x - a.x
          const dy = b.y - a.y
          const d = Math.max(1, Math.hypot(dx, dy))
          const sameGroup = groupOf.get(edge.from) === groupOf.get(edge.to)
          const force = (d - 60) * (sameGroup ? 0.03 : 0.009) * alpha
          const fx = (dx / d) * force
          const fy = (dy / d) * force
          a.vx += fx
          a.vy += fy
          b.vx -= fx
          b.vy -= fy
        }
        for (const node of order) {
          const point = positions.get(node.id)
          const anchor = anchors.get(groupOf.get(node.id)) ?? { x: width / 2, y: height / 2 }
          point.vx += (anchor.x - point.x) * 0.055 * alpha
          point.vy += (anchor.y - point.y) * 0.055 * alpha
          point.vx += (width / 2 - point.x) * 0.002 * alpha
          point.vy += (height / 2 - point.y) * 0.002 * alpha
          point.vx *= 0.82
          point.vy *= 0.82
          point.x = Math.max(12, Math.min(width - 12, point.x + point.vx))
          point.y = Math.max(12, Math.min(height - 12, point.y + point.vy))
        }
        if (step % 2 === 0) {
          for (let i = 0; i < order.length; i += 1) {
            for (let j = i + 1; j < order.length; j += 1) {
              const a = positions.get(order[i].id)
              const b = positions.get(order[j].id)
              const boxA = boxOf(order[i], a)
              const boxB = boxOf(order[j], b)
              const overlapX = Math.min(boxA.x + boxA.w, boxB.x + boxB.w) - Math.max(boxA.x, boxB.x)
              const overlapY = Math.min(boxA.y + boxA.h, boxB.y + boxB.h) - Math.max(boxA.y, boxB.y)
              if (overlapX <= 0 || overlapY <= 0) continue
              if (overlapX < overlapY) {
                const push = Math.min(overlapX / 2 + 0.4, 4)
                const direction = a.x <= b.x ? -1 : 1
                a.x += direction * push
                b.x -= direction * push
              } else {
                const push = Math.min(overlapY / 2 + 0.4, 4)
                const direction = a.y <= b.y ? -1 : 1
                a.y += direction * push
                b.y -= direction * push
              }
            }
          }
        }
      }
      for (let pass = 0; pass < 260; pass += 1) {
        let moved = 0
        for (let i = 0; i < order.length; i += 1) {
          const a = positions.get(order[i].id)
          for (let j = i + 1; j < order.length; j += 1) {
            const b = positions.get(order[j].id)
            const dx = b.x - a.x
            const dy = b.y - a.y
            const distance = Math.max(0.01, Math.hypot(dx, dy))
            const minimum = radiusOf(order[i].id) + radiusOf(order[j].id) + 12
            if (distance >= minimum) continue
            const push = Math.min((minimum - distance) / 2, 3)
            const ux = dx / distance
            const uy = dy / distance
            a.x = Math.max(10, Math.min(width - 10, a.x - ux * push))
            a.y = Math.max(10, Math.min(height - 10, a.y - uy * push))
            b.x = Math.max(10, Math.min(width - 10, b.x + ux * push))
            b.y = Math.max(10, Math.min(height - 10, b.y + uy * push))
            moved += 1
          }
        }
        if (moved === 0) break
      }
      for (const point of positions.values()) {
        delete point.vx
        delete point.vy
      }
      return positions
    }

    /**
     * Place labels in priority order: beside the dot on whichever side is free,
     * then above or below. Widths come from real text measurement, so a Chinese
     * label reserves the space it actually paints. A label that cannot be
     * placed without covering another label or a dot is hidden; hovering the
     * dot still shows its full text in the tooltip.
     */
    function computeLabels(nodes, positions, width, height, options = {}) {
      const placed = []
      const dots = []
      const roomy = options.labeled instanceof Set ? options.labeled : null
      const degree = options.degree
      const priority = options.priority
      const bounds = options.bounds instanceof Map ? options.bounds : null
      const bias = options.bias instanceof Map ? options.bias : null
      const info = new Map()
      for (const node of nodes) {
        const point = positions.get(node.id)
        if (!point) continue
        const radius = 3.4 + Math.min(5.2, (degree?.get(node.id) ?? 0) * 0.85)
        dots.push({ x: point.x - radius - 2, y: point.y - radius - 2, w: radius * 2 + 4, h: radius * 2 + 4 })
      }
      const overlapsBox = (box) => placed.some((other) => box.x < other.x + other.w + 2
        && box.x + box.w + 2 > other.x
        && box.y < other.y + other.h + 1
        && box.y + box.h + 1 > other.y)
      const overlapsDot = (box) => dots.some((dot) => box.x < dot.x + dot.w
        && box.x + box.w > dot.x
        && box.y < dot.y + dot.h
        && box.y + box.h > dot.y)
      const ordered = [...nodes].sort((a, b) => {
        const pa = priority?.get(a.id) ?? 0
        const pb = priority?.get(b.id) ?? 0
        if (pa !== pb) return pb - pa
        const ya = positions.get(a.id)?.y ?? 0
        const yb = positions.get(b.id)?.y ?? 0
        if (ya !== yb) return ya - yb
        return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0
      })
      for (const node of ordered) {
        const point = positions.get(node.id)
        if (!point) continue
        if (roomy && !roomy.has(node.id)) {
          info.set(node.id, { x: point.x + LABEL_GAP, y: point.y + 3, hidden: true })
          continue
        }
        const text = truncateLabel(node.label, 18)
        const boxWidth = Math.min(188, Math.max(28, measureLabelWidth(text) + 2))
        const fits = (candidate) => {
          const box = { x: candidate.x, y: candidate.y, w: boxWidth, h: LABEL_LINE }
          if (box.x < 2 || box.x + box.w > width - 2) return false
          if (box.y < 2 || box.y + box.h > height - 2) return false
          const limit = bounds?.get(node.id)
          if (limit && (box.x < limit.x0 || box.x + box.w > limit.x1
            || box.y < limit.y0 || box.y + box.h > limit.y1)) return false
          return !overlapsBox(box) && !overlapsDot(box)
        }
        const candidates = []
        const sideBias = bias?.get(node.id)
        for (const side of [1, -1]) {
          for (const row of [0, -1, 1]) {
            for (const gap of [LABEL_GAP, LABEL_GAP + 9, LABEL_GAP + 18]) {
              candidates.push({
                side: side > 0 ? 'right' : 'left',
                x: side > 0 ? point.x + gap + 4 : point.x - gap - boxWidth,
                y: point.y - 6.5 + row * LABEL_LINE,
              })
            }
          }
        }
        for (const direction of [-1, 1]) {
          for (const shift of [-18, 0, 18]) {
            candidates.push({
              side: direction < 0 ? 'top' : 'bottom',
              x: point.x - boxWidth / 2 + shift,
              y: direction < 0 ? point.y - LABEL_LINE - 8 : point.y + 8,
            })
          }
        }
        // A satellite label points away from the hub so it does not fight the
        // centre cluster for the same gutter.
        if (sideBias) {
          candidates.sort((a, b) => (a.side === sideBias ? 0 : 1) - (b.side === sideBias ? 0 : 1))
        }
        let chosen = candidates.find(fits)
        for (let step = 1; step <= 8 && !chosen; step += 1) {
          for (const direction of [-1, 1]) {
            const candidate = { x: point.x + LABEL_GAP + 4, y: point.y - 6.5 + direction * step * LABEL_LINE }
            if (fits(candidate)) {
              chosen = candidate
              break
            }
          }
        }
        if (!chosen) {
          info.set(node.id, { x: point.x + LABEL_GAP, y: point.y + 3, hidden: true })
          continue
        }
        placed.push({ x: chosen.x, y: chosen.y, w: boxWidth, h: LABEL_LINE })
        info.set(node.id, { x: chosen.x, y: chosen.y + 9, hidden: false, width: boxWidth })
      }
      return info
    }

    /**
     * Scroll the conversation so the head of a turn sits near the top of the
     * chat viewport. Uses the chat's own scroll container when available, an
     * instant jump (smooth scrolling is reverted by the follow-tail logic) and
     * two corrections once layout settles. Returns { ok, exact, targetTurn }.
     */
    function chatScrollContainer(row) {
      try {
        const explicit = row.closest('[data-conversation-scroll]')
        if (explicit) return explicit
      } catch {
        /* fall through to the ancestor walk */
      }
      let node = row.parentElement
      while (node && node !== document.body && node !== document.documentElement) {
        const style = window.getComputedStyle(node)
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) return node
        node = node.parentElement
      }
      return document.scrollingElement || document.documentElement
    }

    function alignTurn(row) {
      try {
        const container = chatScrollContainer(row)
        if (!container) return false
        const containerRect = container.getBoundingClientRect()
        const rowRect = row.getBoundingClientRect()
        const target = Math.max(0, container.scrollTop + (rowRect.top - containerRect.top) - 10)
        if (typeof container.scrollTo === 'function') container.scrollTo({ top: target, behavior: 'instant' })
        else container.scrollTop = target
        return true
      } catch {
        return false
      }
    }

    function scrollConversationToTurn(turn) {
      try {
        const rows = [...document.querySelectorAll('[data-chat-turn]')]
        const items = rows
          .map((row) => ({ row, value: Number(row.getAttribute('data-chat-turn')) }))
          .filter((item) => Number.isSafeInteger(item.value))
        if (items.length === 0) return { ok: false, exact: false, targetTurn: null }
        const exact = items.find((item) => item.value === turn)
        const target = exact ?? items.reduce((best, item) => (
          Math.abs(item.value - turn) < Math.abs(best.value - turn) ? item : best
        ), items[0])
        const row = target.row
        alignTurn(row)
        window.requestAnimationFrame(() => alignTurn(row))
        window.setTimeout(() => alignTurn(row), 240)
        row.classList.add('adw-flash')
        window.setTimeout(() => row.classList.remove('adw-flash'), 1500)
        return { ok: true, exact: Boolean(exact), targetTurn: target.value }
      } catch {
        return { ok: false, exact: false, targetTurn: null }
      }
    }

    function neighborPoint(id, edges, display) {
      for (const edge of edges) {
        const other = edge.from === id ? edge.to : edge.to === id ? edge.from : null
        if (other === null) continue
        const point = display.get(other)
        if (point) return point
      }
      return null
    }

    /* ---------------------------------------------------------------- */
    /* Relations: deterministic dot graph                                */
    /* ---------------------------------------------------------------- */

    /** Pinned labels are a deliberate override of the label budget. */
    const PIN_LIMIT = 12
    /**
     * Text and dots stop growing past this multiple of their base size. Beyond
     * it the camera keeps spreading positions, so labels drift apart while the
     * type stays at roughly the conversation font size.
     */
    const NODE_MAX_SCALE = 1.24

    function readStored(key, fallback) {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return fallback
        const raw = window.localStorage.getItem(key)
        return raw ? JSON.parse(raw) : fallback
      } catch {
        return fallback
      }
    }

    function writeStored(key, value) {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch {
        /* a restricted storage keeps the in-memory choice */
      }
    }


    function RelationGraph({ sessionId, nodes, edges, allIds, groupBy = 'kind', t, onLocate }) {
      const [selected, setSelected] = React.useState(null)
      const [hovered, setHovered] = React.useState(null)
      const [tip, setTip] = React.useState(null)
      const [animating, setAnimating] = React.useState(false)
      const [size, setSize] = React.useState({ w: GRAPH_W, h: GRAPH_H })
      const [view, setView] = React.useState({ scale: 1, x: 0, y: 0 })
      const [pins, setPins] = React.useState(() => {
        const stored = readStored(`adw:pins:${sessionId}`, [])
        return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'string').slice(0, PIN_LIMIT) : [])
      })
      const [collapsedByMode, setCollapsedByMode] = React.useState(() => {
        const stored = readStored(`adw:collapsed:${sessionId}`, {})
        return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
      })
      const uiSessionRef = React.useRef(sessionId)
      const wrapRef = React.useRef(null)
      const svgRef = React.useRef(null)
      const dragRef = React.useRef(null)
      const draggedRef = React.useRef(false)
      const displayRef = React.useRef(new Map())
      const rafRef = React.useRef(0)
      const offsetsRef = React.useRef(new Map())
      const pointerRef = React.useRef(null)
      const pointerRafRef = React.useRef(0)
      const hoverInRef = React.useRef(0)
      const hoverOutRef = React.useRef(0)
      const tierRef = React.useRef(null)
      const [, setFrame] = React.useState(0)

      const width = size.w
      const height = size.h

      React.useEffect(() => {
        const wrap = wrapRef.current
        if (!wrap) return undefined
        const measure = () => {
          let nextWidth = GRAPH_W
          let nextHeight = GRAPH_H
          try {
            // Measure the SVG, not the wrapper: the group bar sits above it and
            // must not be counted as drawable canvas.
            const target = svgRef.current ?? wrap
            const rect = target.getBoundingClientRect()
            if (rect && rect.width > 0) nextWidth = Math.round(rect.width)
            if (rect && rect.height > 0) nextHeight = Math.round(rect.height)
            else nextHeight = Math.round(nextWidth * 1.12)
          } catch {
            nextWidth = GRAPH_W
            nextHeight = GRAPH_H
          }
          nextWidth = Math.max(260, nextWidth)
          nextHeight = Math.max(220, nextHeight)
          setSize((current) => (current.w === nextWidth && current.h === nextHeight ? current : { w: nextWidth, h: nextHeight }))
        }
        measure()
        let observer = null
        const observed = svgRef.current ?? wrap
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(measure)
          observer.observe(observed)
        } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', measure)
        }
        return () => {
          if (observer) observer.disconnect()
          else if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('resize', measure)
        }
      }, [])

      React.useEffect(() => {
        setView({ scale: 1, x: 0, y: 0 })
      }, [width, height])

      // A different Planner session owns a different pin/collapse preference set.
      React.useEffect(() => {
        if (uiSessionRef.current === sessionId) return
        uiSessionRef.current = sessionId
        const storedPins = readStored(`adw:pins:${sessionId}`, [])
        setPins(new Set(Array.isArray(storedPins) ? storedPins.filter((id) => typeof id === 'string').slice(0, PIN_LIMIT) : []))
        const storedCollapsed = readStored(`adw:collapsed:${sessionId}`, {})
        setCollapsedByMode(storedCollapsed && typeof storedCollapsed === 'object' && !Array.isArray(storedCollapsed) ? storedCollapsed : {})
        setSelected(null)
        setHovered(null)
        setTip(null)
      }, [sessionId])

      // A restore or a Planner reset can remove nodes; drop pins that no longer
      // exist so the counter never counts phantom labels. `allIds` is the
      // unfiltered map, so a search filter never deletes a pin.
      React.useEffect(() => {
        if (pins.size === 0 || !allIds) return
        const known = new Set(String(allIds).split('|'))
        const stale = [...pins].filter((id) => !known.has(id))
        if (stale.length === 0) return
        const next = new Set(pins)
        for (const id of stale) next.delete(id)
        setPins(next)
        writeStored(`adw:pins:${sessionId}`, [...next])
      }, [allIds])

      const tier = React.useMemo(() => {
        const next = lodForScale(view.scale, tierRef.current)
        tierRef.current = next
        return next
      }, [view.scale])

      const degree = React.useMemo(() => nodeDegree(nodes, edges), [nodes, edges])
      const nodesKey = nodes.map((node) => node.id).join('|')
      const edgesKey = edges.map((edge) => `${edge.from}>${edge.to}`).join('|')
      const pinKey = [...pins].sort().join('|')

      const collapsedList = groupBy === 'none' ? [] : (Array.isArray(collapsedByMode[groupBy]) ? collapsedByMode[groupBy] : [])
      const collapsedKey = collapsedList.slice().sort().join('|')
      const collapsed = new Set(collapsedList)

      const visibleNodes = React.useMemo(
        () => nodes.filter((node) => !collapsed.has(groupKeyOf(node, groupBy))),
        [nodesKey, groupBy, collapsedKey],
      )
      const visibleNodesKey = visibleNodes.map((node) => node.id).join('|')
      const visibleIdsKey = visibleNodesKey
      const visibleIds = React.useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodesKey])
      const visibleEdges = React.useMemo(
        () => edges.filter((edge) => visibleIds.has(edge.from) && visibleIds.has(edge.to)),
        [edgesKey, visibleIds],
      )

      const priority = React.useMemo(() => {
        const lastTurn = nodes.reduce((max, node) => Math.max(max, node.turn ?? 0), 0)
        const map = new Map()
        for (const node of nodes) {
          map.set(node.id, (degree.get(node.id) ?? 0) * 10
            + (node.status === 'decided' ? 3 : 0)
            + ((node.turn ?? 0) === lastTurn ? 1 : 0)
            + (pins.has(node.id) ? 1000 : 0))
        }
        return map
      }, [nodesKey, edgesKey, degree, pinKey])

      const groups = React.useMemo(() => {
        const map = new Map()
        for (const node of nodes) {
          const key = groupKeyOf(node, groupBy)
          if (!map.has(key)) map.set(key, [])
          map.get(key).push(node)
        }
        const keys = [...map.keys()]
        // Folded groups leave the constellation; the group bar is their handle,
        // so the largest remaining group becomes the new centre.
        const expanded = keys.filter((key) => !collapsed.has(key))
        const counts = new Map(keys.map((key) => [key, (map.get(key) ?? []).length]))
        return { map, keys, anchors: groupAnchors(expanded, width, height, counts) }
      }, [nodesKey, groupBy, width, height, collapsedKey])

      const widths = React.useMemo(() => {
        const map = new Map()
        for (const node of nodes) map.set(node.id, measureLabelWidth(truncateLabel(node.label, 18)))
        return map
      }, [nodesKey])

      const nodeGroup = React.useMemo(() => {
        const map = new Map()
        for (const node of nodes) map.set(node.id, groupKeyOf(node, groupBy))
        return map
      }, [nodesKey, groupBy])

      const reserve = React.useMemo(() => {
        const limit = Math.max(8, Math.min(28, Math.round((width * height) / 9000)))
        const top = [...visibleNodes]
          .sort((a, b) => ((priority.get(b.id) ?? 0) - (priority.get(a.id) ?? 0)) || (String(a.id) < String(b.id) ? -1 : 1))
          .slice(0, limit)
          .map((node) => node.id)
        const pinned = [...pins].filter((id) => visibleIds.has(id))
        return new Set([...top, ...pinned])
      }, [visibleNodesKey, width, height, priority, pinKey, visibleIds])

      const reserveKey = [...reserve].sort().join('|')

      const target = React.useMemo(
        () => computeRelationLayout(visibleNodes, visibleEdges, width, height, {
          groupBy,
          labeled: reserve,
          widths,
          degree,
          anchors: groups.anchors,
        }),
        [visibleNodesKey, edgesKey, width, height, groupBy, reserveKey, widths, degree, groups],
      )
      const targetRef = React.useRef(target)
      targetRef.current = target

      React.useEffect(() => {
        const display = displayRef.current
        for (const id of [...display.keys()]) if (!target.has(id)) display.delete(id)
        for (const id of [...offsetsRef.current.keys()]) if (!target.has(id)) offsetsRef.current.delete(id)
        const from = new Map(display)
        for (const [id, goal] of target) {
          if (from.has(id)) continue
          const anchor = neighborPoint(id, edges, display) ?? goal
          from.set(id, { x: anchor.x, y: anchor.y })
        }
        let step = 0
        const total = 24
        setAnimating(true)
        const animate = () => {
          step += 1
          const ratio = Math.min(1, step / total)
          const back = 0.9
          const inverse = ratio - 1
          const ease = 1 + (back + 1) * inverse * inverse * inverse + back * inverse * inverse
          for (const [id, goal] of target) {
            const start = from.get(id) ?? goal
            display.set(id, {
              x: start.x + (goal.x - start.x) * ease,
              y: start.y + (goal.y - start.y) * ease,
            })
          }
          setFrame((value) => value + 1)
          if (ratio < 1) rafRef.current = requestAnimationFrame(animate)
          else {
            setAnimating(false)
            for (const [id, goal] of target) display.set(id, { x: goal.x, y: goal.y })
            setFrame((value) => value + 1)
          }
        }
        cancelAnimationFrame(rafRef.current)
        rafRef.current = requestAnimationFrame(animate)
        return () => cancelAnimationFrame(rafRef.current)
      }, [target])

      React.useEffect(() => {
        if (!selected || visibleIds.has(selected)) return
        setSelected(null)
        setHovered(null)
        setTip(null)
      }, [selected, visibleIdsKey])

      // The focused ego network keeps every one of its labels; the rest of the
      // map is dimmed, so the label budget would only hide the trail being read.
      const ego = React.useMemo(() => {
        if (!selected) return null
        const set = new Set([selected])
        for (const edge of edges) {
          if (edge.from === selected) set.add(edge.to)
          else if (edge.to === selected) set.add(edge.from)
        }
        return set
      }, [selected, edgesKey])

      const labeledForTier = React.useMemo(() => {
        if (selected && ego) return new Set(ego)
        if (tier === 'detail') return new Set(visibleNodes.map((node) => node.id))
        return reserve
      }, [tier, visibleNodesKey, reserve, selected, ego])

      const bias = React.useMemo(() => {
        if (groupBy === 'none') return null
        const map = new Map()
        for (const node of visibleNodes) {
          const anchor = groups.anchors.get(groupKeyOf(node, groupBy))
          // `w` marks the hub anchor; only satellites get an outward bias.
          if (!anchor || anchor.w) continue
          const dx = anchor.x - width / 2
          const dy = anchor.y - height / 2
          map.set(node.id, Math.abs(dx) >= Math.abs(dy)
            ? (dx < 0 ? 'left' : 'right')
            : (dy < 0 ? 'top' : 'bottom'))
        }
        return map
      }, [visibleNodesKey, groups, width, height, groupBy])

      const positions = new Map(displayRef.current)
      const labels = computeLabels(visibleNodes, positions, width, height, { labeled: labeledForTier, degree, priority, bias })
      const activeId = hovered ?? selected

      const runPointer = () => {
        if (pointerRafRef.current) return
        const step = () => {
          let moving = false
          for (const [id, goal] of targetRef.current) {
            const offset = offsetsRef.current.get(id) ?? { x: 0, y: 0 }
            let tx = 0
            let ty = 0
            const pointer = pointerRef.current
            if (pointer) {
              const dx = goal.x - pointer.x
              const dy = goal.y - pointer.y
              const distance = Math.hypot(dx, dy)
              if (distance < 72 && distance > 0.01) {
                const push = ((72 - distance) / 72) * 12
                tx = (dx / distance) * push
                ty = (dy / distance) * push
              }
            }
            offset.x += (tx - offset.x) * 0.16
            offset.y += (ty - offset.y) * 0.16
            offsetsRef.current.set(id, offset)
            if (Math.abs(tx - offset.x) > 0.02 || Math.abs(ty - offset.y) > 0.02) moving = true
          }
          setFrame((value) => value + 1)
          pointerRafRef.current = moving ? requestAnimationFrame(step) : 0
        }
        pointerRafRef.current = requestAnimationFrame(step)
      }

      React.useEffect(() => () => {
        if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current)
        pointerRafRef.current = 0
        window.clearTimeout(hoverInRef.current)
        window.clearTimeout(hoverOutRef.current)
      }, [])

      React.useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          setSelected(null)
          setHovered(null)
          setTip(null)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [])

      const offsetOf = (id) => offsetsRef.current.get(id) ?? { x: 0, y: 0 }

      const zoomBy = (factor, originX, originY) => {
        setView((current) => {
          const scale = Math.max(0.55, Math.min(2.3, current.scale * factor))
          const ratio = scale / current.scale
          return {
            scale,
            x: originX - (originX - current.x) * ratio,
            y: originY - (originY - current.y) * ratio,
          }
        })
      }

      const viewRef = React.useRef(view)
      viewRef.current = view
      React.useEffect(() => {
        const wrap = wrapRef.current
        if (!wrap) return undefined
        const onWheel = (event) => {
          event.preventDefault()
          const rect = wrap.getBoundingClientRect()
          const px = ((event.clientX - rect.left) / rect.width) * width
          const py = ((event.clientY - rect.top) / rect.height) * height
          const current = viewRef.current
          const scale = Math.max(0.55, Math.min(2.3, current.scale * (event.deltaY < 0 ? 1.09 : 1 / 1.09)))
          const ratio = scale / current.scale
          setView({
            scale,
            x: px - (px - current.x) * ratio,
            y: py - (py - current.y) * ratio,
          })
        }
        wrap.addEventListener('wheel', onWheel, { passive: false })
        return () => wrap.removeEventListener('wheel', onWheel)
      }, [width, height])

      const onPointerDown = (event) => {
        if (event.button !== 0) return
        dragRef.current = { x: event.clientX, y: event.clientY, start: view }
        draggedRef.current = false
      }

      const onPointerMove = (event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const drag = dragRef.current
        if (drag) {
          const dx = event.clientX - drag.x
          const dy = event.clientY - drag.y
          if (!draggedRef.current && Math.hypot(dx, dy) < 4) return
          draggedRef.current = true
          setView({
            scale: drag.start.scale,
            x: drag.start.x + (dx / rect.width) * width,
            y: drag.start.y + (dy / rect.height) * height,
          })
          return
        }
        const px = ((event.clientX - rect.left) / rect.width) * width
        const py = ((event.clientY - rect.top) / rect.height) * height
        pointerRef.current = { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale }
        runPointer()
      }

      const endDrag = () => {
        dragRef.current = null
      }

      const focusNode = (node) => {
        setSelected(node.id)
        setTip(null)
      }

      const jumpToNode = (node) => {
        if (!node || node.turn === null || node.turn === undefined) return
        const result = scrollConversationToTurn(node.turn)
        onLocate(result, node.turn)
      }

      const togglePin = (id) => {
        const next = new Set(pins)
        if (next.has(id)) next.delete(id)
        else {
          if (next.size >= PIN_LIMIT) return
          next.add(id)
        }
        setPins(next)
        writeStored(`adw:pins:${sessionId}`, [...next])
      }

      const collapseGroup = (key) => {
        const members = groups.map.get(key) ?? []
        const memberIds = new Set(members.map((node) => node.id))
        if (selected && memberIds.has(selected)) {
          setSelected(null)
          setTip(null)
        }
        if (hovered && memberIds.has(hovered)) {
          setHovered(null)
          setTip(null)
        }
        const currentList = Array.isArray(collapsedByMode[groupBy]) ? collapsedByMode[groupBy] : []
        const nextList = currentList.includes(key) ? currentList.filter((item) => item !== key) : [...currentList, key]
        const nextState = { ...collapsedByMode, [groupBy]: nextList }
        setCollapsedByMode(nextState)
        writeStored(`adw:collapsed:${sessionId}`, nextState)
      }

      const expandAll = () => {
        const nextState = { ...collapsedByMode, [groupBy]: [] }
        setCollapsedByMode(nextState)
        writeStored(`adw:collapsed:${sessionId}`, nextState)
      }

      const hoverNode = (node, event) => {
        const wrap = wrapRef.current
        if (!wrap) return
        window.clearTimeout(hoverOutRef.current)
        if (hovered === node.id) return
        const rect = wrap.getBoundingClientRect()
        const x = Math.max(8, Math.min(rect.width - 200, event.clientX - rect.left + 12))
        const y = Math.max(6, event.clientY - rect.top - 12)
        window.clearTimeout(hoverInRef.current)
        hoverInRef.current = window.setTimeout(() => {
          setHovered(node.id)
          setTip({ node, x, y })
        }, 70)
      }

      const leaveNode = () => {
        window.clearTimeout(hoverInRef.current)
        window.clearTimeout(hoverOutRef.current)
        hoverOutRef.current = window.setTimeout(() => {
          setHovered(null)
          setTip(null)
        }, 150)
      }

      const edgePath = (from, to, edge) => {
        const fromOffset = offsetOf(edge.from)
        const toOffset = offsetOf(edge.to)
        const x1 = from.x + fromOffset.x
        const y1 = from.y + fromOffset.y
        const x2 = to.x + toOffset.x
        const y2 = to.y + toOffset.y
        const dx = x2 - x1
        const dy = y2 - y1
        const length = Math.hypot(dx, dy) || 1
        const bend = Math.min(26, length * 0.13) * ((hashString(`${edge.from}>${edge.to}`) % 2 === 0) ? 1 : -1)
        return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${(x1 + dx / 2 - (dy / length) * bend).toFixed(1)} ${(y1 + dy / 2 + (dx / length) * bend).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`
      }

      const foldedCount = groups.keys.filter((key) => collapsed.has(key)).length

      // Soft hulls keep the constellation feel without boxing every group in.
      const hulls = groupBy !== 'none' && !selected
        ? groups.keys.filter((key) => !collapsed.has(key)).map((key) => {
          const members = groups.map.get(key) ?? []
          const points = members.map((node) => positions.get(node.id)).filter(Boolean)
          if (points.length < 2) return null
          const centerX = points.reduce((sum, point) => sum + point.x, 0) / points.length
          const centerY = points.reduce((sum, point) => sum + point.y, 0) / points.length
          const padded = points.map((point) => {
            const dx = point.x - centerX
            const dy = point.y - centerY
            const length = Math.hypot(dx, dy) || 1
            return { x: point.x + (dx / length) * 12, y: point.y + (dy / length) * 12 }
          })
          const hull = convexHull(padded)
          if (hull.length < 3) return null
          const hub = groups.anchors.get(key)?.w === width
          return { key, path: smoothClosedPath(hull), color: groupColorOf(key), hub }
        }).filter(Boolean)
        : []


      const hubKey = groups.keys.find((key) => groups.anchors.get(key)?.w === width)
      const hubAnchor = hubKey ? groups.anchors.get(hubKey) : null
      const hubNodes = hubKey ? (groups.map.get(hubKey) ?? []) : []
      const hubRadius = hubAnchor && hubNodes.length > 0
        ? Math.max(...hubNodes.map((node) => {
          const point = positions.get(node.id)
          return point ? Math.hypot(point.x - hubAnchor.x, point.y - hubAnchor.y) : 0
        })) + 30
        : 0
      const orbit = groupBy !== 'none' && groups.keys.length > 2 && !selected
        ? { rx: Math.min(width * 0.37, 190), ry: Math.min(height * 0.31, 102) }
        : null
      const bodyScale = Math.min(1, NODE_MAX_SCALE / Math.max(view.scale, 0.01))
      const haloId = `adw-halo-${String(sessionId ?? 'map').replace(/[^a-zA-Z0-9_-]/g, '')}`

      const selectedNode = selected ? visibleNodes.find((node) => node.id === selected) : null
      const selectedPinned = selectedNode ? pins.has(selectedNode.id) : false
      const pinAtLimit = pins.size >= PIN_LIMIT

      return h('div', { className: 'adw-graph-wrap', ref: wrapRef },
        groupBy !== 'none'
          ? h('div', { className: 'adw-graph-head' },
            groups.keys.map((key) => {
              const count = (groups.map.get(key) ?? []).length
              const isCollapsed = collapsed.has(key)
              return h('button', {
                key: `chip-${key}`,
                type: 'button',
                className: `adw-group-chip${isCollapsed ? ' collapsed' : ''}`,
                'aria-pressed': !isCollapsed,
                title: `${groupLabelOf(key, t)} · ${count}`,
                onClick: (event) => {
                  event.stopPropagation()
                  if (event.detail > 1) return
                  collapseGroup(key)
                },
              },
                h('span', { className: 'adw-group-dot', style: { background: groupColorOf(key) } }),
                h('span', { className: 'adw-group-chip-name' }, groupLabelOf(key, t)),
                h('span', { className: 'adw-group-chip-count' }, String(count)),
                h('svg', {
                  className: 'adw-group-chevron',
                  width: 10,
                  height: 10,
                  viewBox: '0 0 10 10',
                  'aria-hidden': true,
                }, h('path', { d: isCollapsed ? 'M3.5 2 L7 5 L3.5 8' : 'M2 3.5 L5 7 L8 3.5', fill: 'none' })),
              )
            }),
            foldedCount > 0
              ? h('button', {
                type: 'button',
                className: 'adw-group-chip adw-group-expand',
                onClick: (event) => {
                  event.stopPropagation()
                  expandAll()
                },
              }, t('brainstorm.expandAll'))
              : null,
          )
          : null,
        h('svg', {
          className: 'adw-graph-svg',
          ref: svgRef,
          viewBox: `0 0 ${width} ${height}`,
          onPointerDown,
          onPointerMove,
          onPointerUp: endDrag,
          onPointerLeave: () => {
            endDrag()
            pointerRef.current = null
            runPointer()
            window.clearTimeout(hoverInRef.current)
            window.clearTimeout(hoverOutRef.current)
            setHovered(null)
            setTip(null)
          },
          onClick: () => setSelected(null),
          role: 'img',
          'aria-label': t('brainstorm.canvasLabel'),
        },
          h('g', { transform: `translate(${view.x} ${view.y}) scale(${view.scale})` },
            hubKey
              ? h('defs', null,
                h('radialGradient', { id: haloId },
                  h('stop', { offset: '0%', stopColor: groupColorOf(hubKey), stopOpacity: 0.12 }),
                  h('stop', { offset: '45%', stopColor: groupColorOf(hubKey), stopOpacity: 0.05 }),
                  h('stop', { offset: '100%', stopColor: groupColorOf(hubKey), stopOpacity: 0 }),
                ),
              )
              : null,
            hubRadius > 0 && hubKey
              ? h('circle', {
                className: 'adw-halo',
                cx: hubAnchor.x,
                cy: hubAnchor.y,
                r: hubRadius * 1.12,
                fill: `url(#${haloId})`,
              })
              : null,
            orbit ? h('ellipse', {
              className: 'adw-orbit',
              cx: width / 2,
              cy: height / 2,
              rx: orbit.rx,
              ry: orbit.ry,
            }) : null,
            hulls.map((hull) => h('path', {
              key: `hull-${hull.key}`,
              className: `adw-hull${hull.hub ? ' hub' : ''}`,
              d: hull.path,
              fill: hull.color,
              stroke: hull.color,
            })),
            visibleEdges.map((edge) => {
              const from = positions.get(edge.from)
              const to = positions.get(edge.to)
              if (!from || !to) return null
              const touches = activeId === edge.from || activeId === edge.to
              const outside = ego !== null && !(ego.has(edge.from) && ego.has(edge.to))
              const cross = groupBy !== 'none' && nodeGroup.get(edge.from) !== nodeGroup.get(edge.to)
              return h('path', {
                key: `${edge.from}-${edge.to}-${edge.kind}`,
                className: `adw-gedge ${edge.kind}${cross ? ' cross' : ''}${(activeId !== null && !touches) || outside ? ' dim' : ''}${activeId !== null && touches && !outside ? ' lit' : ''}`,
                d: edgePath(from, to, edge),
              })
            }),
            visibleNodes.map((node) => {
              const position = positions.get(node.id)
              if (!position) return null
              const offset = offsetOf(node.id)
              const links = degree.get(node.id) ?? 0
              const radius = 3.4 + Math.min(5.2, links * 0.85)
              const label = labels.get(node.id) ?? { x: position.x + 12, y: position.y + 3 }
              const isSelected = selected === node.id
              const inEgo = ego === null || ego.has(node.id)
              const focusDim = ego !== null && !inEgo
              const hoverDim = ego === null && hovered !== null && hovered !== node.id
              const pinned = pins.has(node.id)
              return h('g', {
                key: node.id,
                className: `adw-gnode${isSelected ? ' sel' : ''}${focusDim ? ' focus-dim' : ''}${hoverDim ? ' dim' : ''}`,
                transform: `translate(${position.x + offset.x} ${position.y + offset.y})`,
                tabIndex: 0,
                role: 'button',
                'aria-label': node.label,
                onClick: (event) => {
                  event.stopPropagation()
                  if (draggedRef.current) {
                    draggedRef.current = false
                    return
                  }
                  focusNode(node)
                },
                onDoubleClick: (event) => {
                  event.stopPropagation()
                  focusNode(node)
                  jumpToNode(node)
                },
                onKeyDown: (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    focusNode(node)
                  }
                },
                onMouseEnter: (event) => hoverNode(node, event),
                onMouseLeave: leaveNode,
              },
                h('g', {
                  className: 'adw-node-body',
                  transform: `scale(${bodyScale})`,
                },
                  h('circle', { className: 'adw-gnode-hit', r: radius + 10, fill: 'transparent' }),
                  isSelected ? h('circle', {
                    r: radius + 4.5,
                    fill: 'none',
                    stroke: kindColor(node.kind),
                    strokeWidth: 1,
                    opacity: 0.45,
                  }) : null,
                  pinned ? h('circle', {
                    className: 'adw-pin-ring',
                    r: radius + 2.6,
                    fill: 'none',
                    strokeWidth: 1,
                  }) : null,
                  h('circle', {
                    className: 'adw-gnode-dot',
                    r: radius,
                    fill: kindColor(node.kind),
                    opacity: node.status === 'parked' || node.status === 'rejected' ? 0.45 : 0.95,
                  }),
                  h('rect', {
                    className: `adw-label-bg${animating || label.hidden || (ego !== null && !inEgo) ? ' hide' : ''}`,
                    x: label.x - position.x - 2,
                    y: label.y - position.y - 9.5,
                    width: label.width ?? (measureLabelWidth(truncateLabel(node.label, 18)) + 2),
                    height: 13,
                    rx: 4,
                    fill: kindColor(node.kind),
                    fillOpacity: 0.03,
                  }),
                  h('text', {
                    className: `adw-gnode-label${pinned ? ' pinned' : ''}${animating || label.hidden || (ego !== null && !inEgo) ? ' hide' : ''}`,
                    x: label.x - position.x,
                    y: label.y - position.y,
                  }, truncateLabel(node.label, 18)),
                ),
              )
            }),
          ),
        ),
        selectedNode ? h('div', { className: 'adw-focusbar' },
          h('span', { className: 'adw-focusbar-name', title: selectedNode.label }, truncateLabel(selectedNode.label, 12)),
          h('button', {
            type: 'button',
            className: `adw-btn adw-pin-btn${selectedPinned ? ' active' : ''}`,
            disabled: !selectedPinned && pinAtLimit,
            'aria-pressed': selectedPinned,
            title: selectedPinned
              ? t('brainstorm.unpin')
              : pinAtLimit ? t('brainstorm.pinLimit', { max: PIN_LIMIT }) : t('brainstorm.pin'),
            onClick: (event) => {
              event.stopPropagation()
              togglePin(selectedNode.id)
            },
          }, selectedPinned ? t('brainstorm.unpin') : t('brainstorm.pin')),
          h('span', { className: 'adw-pin-count' }, `${pins.size}/${PIN_LIMIT}`),
          h('button', {
            type: 'button',
            className: 'adw-btn',
            onClick: (event) => {
              event.stopPropagation()
              jumpToNode(selectedNode)
            },
          }, t('brainstorm.locate')),
          h('button', {
            type: 'button',
            className: 'adw-btn adw-icon-btn',
            title: t('brainstorm.clearFocus'),
            onClick: (event) => {
              event.stopPropagation()
              setSelected(null)
            },
          }, h(Close, { size: 11 })),
        ) : null,
        visibleNodes.length === 0 && groupBy !== 'none'
          ? h('div', { className: 'adw-graph-empty' }, t('brainstorm.allFolded'))
          : null,
        h('div', { className: 'adw-graph-tools' },
          h('button', { type: 'button', title: t('brainstorm.zoomIn'), onClick: () => zoomBy(1.15, width / 2, height / 2) }, h(Plus, { size: 12 })),
          h('button', { type: 'button', title: t('brainstorm.zoomOut'), onClick: () => zoomBy(1 / 1.15, width / 2, height / 2) }, h(Minus, { size: 12 })),
          h('button', { type: 'button', title: t('brainstorm.fit'), onClick: () => setView({ scale: 1, x: 0, y: 0 }) }, h(Fit, { size: 12 })),
        ),
        tip ? h('div', { className: 'adw-tip', style: { left: tip.x, top: tip.y } },
          h('div', { className: 'adw-tip-title' }, tip.node.label),
          tip.node.summary ? h('div', { className: 'adw-tip-sum' }, tip.node.summary) : null,
          h('div', { className: 'adw-tip-meta' },
            h('span', { className: 'adw-chip', style: { color: kindColor(tip.node.kind) } }, t(`brainstorm.kind.${tip.node.kind}`)),
            h('span', { className: 'adw-chip' }, t(`brainstorm.status.${tip.node.status}`)),
            tip.node.turn !== null && tip.node.turn !== undefined ? h('span', { className: 'adw-chip' }, t('brainstorm.turn', { turn: tip.node.turn })) : null,
          ),
          h('div', { className: 'adw-hint', style: { marginTop: 4 } }, t('brainstorm.clickHint')),
        ) : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* Timeline: horizontal track, one large circle for the open turn    */
    /* ---------------------------------------------------------------- */

    const TL_STOP = 96
    const TL_ACTIVE = 320
    const TL_LINE_Y = 132

    /**
     * Fan features out vertically: an odd count puts the extra one above the
     * line, and the horizontal offset follows a shallow arc so labels stay
     * readable instead of tracing the halo circle.
     */
    function timelineFeatureLayout(features) {
      const aboveCount = Math.ceil(features.length / 2)
      const belowCount = features.length - aboveCount
      const rows = Math.max(aboveCount, belowCount, 1)
      const stepY = features.length > 5 ? 20 : 24
      const maxY = 30 + (rows - 1) * stepY
      return features.map((feature, index) => {
        const above = index < aboveCount
        const row = above ? index : index - aboveCount
        const y = (above ? -1 : 1) * (30 + row * stepY)
        const arc = 12 * (1 - Math.pow(Math.abs(y) / Math.max(maxY, 1), 2))
        return { feature, x: 36 + arc, y, index, above }
      })
    }

    function TimelineView({ nodes, t, onLocate }) {
      const [openTurn, setOpenTurn] = React.useState(null)
      const scrollRef = React.useRef(null)
      const turns = React.useMemo(
        () => [...new Set(nodes.map((node) => node.turn ?? 0))].sort((a, b) => a - b),
        [nodes],
      )
      const byTurn = React.useMemo(() => {
        const map = new Map()
        for (const node of nodes) {
          const turn = node.turn ?? 0
          if (!map.has(turn)) map.set(turn, [])
          map.get(turn).push(node)
        }
        for (const list of map.values()) list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
        return map
      }, [nodes])

      const activeIndex = turns.indexOf(openTurn)
      const growth = TL_ACTIVE - TL_STOP
      const positions = turns.map((turn, index) => {
        const base = index * TL_STOP
        if (activeIndex < 0) return { x: base, width: TL_STOP }
        if (index < activeIndex) return { x: base - growth / 2, width: TL_STOP }
        if (index > activeIndex) return { x: base + growth / 2, width: TL_STOP }
        return { x: base - growth / 2, width: TL_ACTIVE }
      })
      const totalWidth = turns.length * TL_STOP + (activeIndex >= 0 ? growth : 0) + 24

      React.useEffect(() => {
        if (openTurn === null) return
        const container = scrollRef.current
        const index = turns.indexOf(openTurn)
        if (!container || index < 0) return
        const center = positions[index].x + TL_ACTIVE / 2
        container.scrollTo({ left: Math.max(0, center - container.clientWidth / 2), behavior: 'smooth' })
      }, [openTurn])

      if (nodes.length === 0) return null

      const locate = (turn) => {
        const result = scrollConversationToTurn(turn)
        onLocate(result, turn)
      }

      return h('div', { className: 'adw-timeline', ref: scrollRef },
        h('div', { className: 'adw-timeline-track', style: { width: totalWidth } },
          h('div', { className: 'adw-timeline-line', style: { top: TL_LINE_Y } }),
          turns.map((turn, index) => {
            const features = byTurn.get(turn) ?? []
            const active = openTurn === turn
            const layout = active ? timelineFeatureLayout(features) : []
            return h('div', {
              key: turn,
              className: `adw-tl-stop${active ? ' open' : ''}`,
              style: { transform: `translateX(${positions[index].x + 12}px)`, width: positions[index].width },
              onMouseEnter: () => setOpenTurn(turn),
              onMouseLeave: () => setOpenTurn((current) => (current === turn ? null : current)),
              onClick: () => setOpenTurn(turn),
              onDoubleClick: () => locate(turn),
              onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  locate(turn)
                }
              },
              role: 'button',
              tabIndex: 0,
              'aria-label': t('brainstorm.turn', { turn }),
            },
              active ? h('span', { className: 'adw-tl-halo' }) : null,
              h('span', { className: 'adw-tl-dot' }),
              h('span', { className: 'adw-tl-label' }, t('brainstorm.turnShort', { turn })),
              active
                ? layout.map((item) =>
                  h('div', {
                    key: item.feature.id,
                    className: 'adw-tl-feature-slot',
                    style: {
                      left: TL_ACTIVE / 2 + item.x,
                      top: TL_LINE_Y + item.y,
                      animationDelay: `${item.index * 22}ms`,
                    },
                  },
                    h('button', {
                      type: 'button',
                      className: 'adw-tl-feature',
                      title: item.feature.summary || item.feature.label,
                      onClick: (event) => {
                        event.stopPropagation()
                        locate(turn)
                      },
                      onDoubleClick: (event) => {
                        event.stopPropagation()
                        locate(turn)
                      },
                    },
                      h('span', { className: 'adw-tl-feature-dot', style: { background: kindColor(item.feature.kind) } }),
                      h('span', { className: 'adw-tl-feature-label' }, truncateLabel(item.feature.label, 15)),
                    ),
                  ),
                )
                : null,
            )
          }),
        ),
      )
    }

    /* ---------------------------------------------------------------- */
    /* Planner panel                                                     */
    /* ---------------------------------------------------------------- */

    function BrainstormPanel({ sessionId, data, t }) {
      const initial = data?.brainstorm ?? { nodes: [], edges: [], revision: 0, updatedAt: 0 }
      const [map, setMap] = React.useState(initial)
      const [mode, setMode] = React.useState('relations')
      const [groupBy, setGroupBy] = React.useState(() => {
        try {
          const saved = window.localStorage.getItem('adw:groupBy')
          if (saved === 'kind' || saved === 'turn' || saved === 'none') return saved
        } catch {
          /* a restricted storage keeps the default */
        }
        return 'kind'
      })
      const [filter, setFilter] = React.useState('all')
      const [query, setQuery] = React.useState('')
      const [notice, setNotice] = React.useState(null)
      const [hasSnapshot, setHasSnapshot] = React.useState(false)
      const [restoring, setRestoring] = React.useState(false)

      const nodes = map.nodes ?? []
      const edges = map.edges ?? []

      React.useEffect(() => {
        let alive = true
        const load = async () => {
          try {
            const next = await getJson(`/brainstorm?sessionId=${encodeURIComponent(sessionId)}`)
            if (!alive) return
            setMap((current) => ((next.revision ?? 0) > (current.revision ?? 0) ? next : current))
            setHasSnapshot(Boolean(next.hasSnapshot))
          } catch (error) {
            if (!alive) return
            setNotice(error.message)
          }
        }
        void load()
        const timer = window.setInterval(() => {
          if (document.visibilityState === 'visible') void load()
        }, 4000)
        return () => {
          alive = false
          window.clearInterval(timer)
        }
      }, [sessionId])

      React.useEffect(() => {
        if (!data?.brainstorm) return
        setMap((current) => ((data.brainstorm.revision ?? 0) > (current.revision ?? 0) ? data.brainstorm : current))
      }, [data?.brainstorm?.revision])

      const chooseGroup = (value) => {
        setGroupBy(value)
        try {
          window.localStorage.setItem('adw:groupBy', value)
        } catch {
          /* the choice still applies to this mount */
        }
      }

      const restore = async () => {
        if (restoring) return
        setRestoring(true)
        setNotice(null)
        try {
          const next = await postJson('/brainstorm/restore', { sessionId })
          if (next?.map) setMap(next.map)
          setHasSnapshot(Boolean(next?.hasSnapshot))
        } catch (error) {
          setNotice(error.message)
        } finally {
          setRestoring(false)
        }
      }

      const visibleNodes = React.useMemo(() => {
        const needle = query.trim().toLowerCase()
        return nodes.filter((node) => {
          if (filter === 'decided' && node.status !== 'decided') return false
          if (filter === 'open' && node.status !== 'open') return false
          if (filter === 'question' && node.kind !== 'question') return false
          if (!needle) return true
          return `${node.label} ${node.summary} ${(node.tags || []).join(' ')}`.toLowerCase().includes(needle)
        })
      }, [nodes, filter, query])

      const visibleIds = React.useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes])
      const visibleEdges = React.useMemo(
        () => edges.filter((edge) => visibleIds.has(edge.from) && visibleIds.has(edge.to)),
        [edges, visibleIds],
      )

      const lastTurn = nodes.reduce((max, node) => Math.max(max, node.turn ?? 0), 0)

      const onLocate = (result, turn) => {
        if (!result.ok) setNotice(t('brainstorm.noAnchor', { turn }))
        else if (!result.exact && result.targetTurn !== null) {
          setNotice(t('brainstorm.nearTurn', { wanted: turn, turn: result.targetTurn }))
        } else setNotice(null)
      }

      return h('div', { className: `adw-planner${mode === 'relations' ? ' adw-planner-fit' : ''}` },
        h(Segmented, {
          value: mode,
          options: [
            { value: 'relations', label: t('brainstorm.relate'), icon: () => h(GraphIcon, { size: 12 }) },
            { value: 'timeline', label: t('brainstorm.timeline'), icon: () => h(WorkflowIcon, { size: 12 }) },
          ],
          onChange: setMode,
        }),
        mode === 'relations' && nodes.length > 0
          ? h('div', { style: { marginTop: 8 } }, h(Segmented, {
            value: groupBy,
            options: [
              { value: 'kind', label: t('brainstorm.groupKind') },
              { value: 'turn', label: t('brainstorm.groupTurn') },
              { value: 'none', label: t('brainstorm.groupFree') },
            ],
            onChange: chooseGroup,
          }))
          : null,
        h('div', { className: 'adw-search', style: { marginTop: 8 } },
          h(Search),
          h('input', {
            placeholder: t('brainstorm.search'),
            value: query,
            onChange: (event) => setQuery(event.target.value),
            'aria-label': t('brainstorm.search'),
          }),
        ),
        h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 7 } },
          [
            { value: 'all', label: t('brainstorm.filterAll') },
            { value: 'open', label: t('brainstorm.filterOpen') },
            { value: 'decided', label: t('brainstorm.filterDecided') },
            { value: 'question', label: t('brainstorm.filterQuestion') },
          ].map((option) =>
            h('button', {
              key: option.value,
              type: 'button',
              className: `adw-pill${filter === option.value ? ' active' : ''}`,
              onClick: () => setFilter(option.value),
            }, option.label),
          ),
        ),
        hasSnapshot
          ? h('div', { style: { marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 } },
            h('button', {
              type: 'button',
              className: 'adw-btn',
              style: { height: 24, fontSize: 11 },
              disabled: restoring,
              onClick: restore,
            }, restoring ? t('brainstorm.restoring') : t('brainstorm.restore')),
            h('span', { className: 'adw-hint' }, t('brainstorm.restoreHint')),
          )
          : null,
        notice ? h('div', { className: 'adw-hint', style: { marginTop: 8 } }, notice) : null,
        nodes.length === 0
          ? h('div', { style: { marginTop: 10 } }, h(EmptyState, { title: t('brainstorm.emptyTitle'), body: t('brainstorm.emptyBody') }))
          : mode === 'relations'
            ? h('div', { className: 'adw-planner-graph' }, h(RelationGraph, { sessionId, nodes: visibleNodes, edges: visibleEdges, allIds: nodes.map((node) => node.id).join('|'), groupBy, t, onLocate }))
            : h('div', { style: { marginTop: 10 } }, h(TimelineView, { nodes: visibleNodes, edges: visibleEdges, t, onLocate })),
        nodes.length > 0 && groupBy === 'none' ? h('div', { className: 'adw-legend' },
          KIND_ORDER.map((kind) =>
            h('span', { key: kind, className: 'adw-legend-item' },
              h('span', { className: 'adw-dot', style: { background: kindColor(kind) } }),
              t(`brainstorm.kind.${kind}`),
            ),
          ),
        ) : null,
        nodes.length > 0 ? h('div', { className: 'adw-hint', style: { marginTop: 4 } },
          `${t('brainstorm.updated', { when: shortRelative(new Date(map.updatedAt || Date.now()).toISOString()) })} · ${t('brainstorm.turnCount', { turn: lastTurn })} · v${PLUGIN_VERSION}`,
        ) : null,
      )
    }

    function ArchitectPanel({ sessionId, data, t, busy, saveSettings, saveCred, clearCred, reload }) {
      const [tab, setTab] = React.useState('linear')
      const [issuesOpen, setIssuesOpen] = React.useState(false)
      const linear = data.linear || { configured: false }
      const git = data.git || { isRepo: false }
      return h(React.Fragment, null,
        h(Segmented, {
          value: tab,
          options: [
            { value: 'linear', label: t('architect.tabLinear'), icon: () => h(LinearMark, { size: 12 }) },
            { value: 'git', label: t('architect.tabGit'), icon: () => h(GitBranch, { size: 12 }) },
          ],
          onChange: setTab,
        }),
        h('div', { style: { height: 10 } }),
        tab === 'linear'
          ? h(ArchitectLinear, {
            sessionId,
            linear,
            data,
            t,
            busy,
            saveSettings,
            saveCred,
            clearCred,
            reload,
            issuesOpen,
            setIssuesOpen,
          })
          : h(React.Fragment, null,
            h(ArchitectGit, { git, t, sessionId, reload }),
            h('div', { style: { height: 10 } }),
            h(GitHubSection, { github: data.github, data, t, saveCred, clearCred, reload }),
          ),
      )
    }

    function ArchitectLinear({ sessionId, linear, data, t, busy, saveSettings, saveCred, clearCred, reload, issuesOpen, setIssuesOpen }) {
      const [error, setError] = React.useState(null)
      const [creating, setCreating] = React.useState(false)
      const [switching, setSwitching] = React.useState(false)

      const run = async (action) => {
        setError(null)
        try {
          await action()
          await reload()
          return true
        } catch (caught) {
          setError(caught.message)
          return false
        }
      }

      const accountLabel = linear.account?.name || linear.account?.email || null
      // The Host reports a failed Linear read as `linear.error`; without this
      // card an expired key or a rejected GraphQL call just left the project
      // area empty with no explanation.
      const hostError = linear.error
        ? h('div', { className: 'adw-card adw-error' }, `${t('linear.readFailed')}: ${linear.error}`)
        : null

      if (!linear.configured) {
        return h(React.Fragment, null,
          hostError,
          h('div', { className: 'adw-auth' },
            h('div', { className: 'adw-auth-head' }, h(LinearMark, { size: 13 }), 'Linear'),
            h('div', { className: 'adw-hint' }, t('linear.connectHint')),
            h('div', { className: 'adw-step' },
              h('span', { className: 'adw-step-num' }, '1'),
              h('span', null, t('linear.step1')),
            ),
            h('div', { className: 'adw-step' },
              h('span', { className: 'adw-step-num' }, '2'),
              h('span', null, t('linear.step2')),
            ),
            h('div', { className: 'adw-form-row' },
              h('button', { type: 'button', className: 'adw-btn', onClick: () => openExternal('https://linear.app/settings/api') }, t('linear.openSettings'), h(External, { size: 10 })),
            ),
          ),
          h(CredentialCard, {
            provider: 'linear',
            status: data.providers?.linear,
            onSave: saveCred,
            onClear: clearCred,
            t,
            hint: t('linear.keyHint'),
          }),
        )
      }

      if (linear.needsTeam || !linear.teamKey) {
        return h(React.Fragment, null,
          hostError,
          error ? h('div', { className: 'adw-card adw-error' }, error) : null,
          h('div', { className: 'adw-card' },
            h('div', { className: 'adw-card-title' },
              t('linear.chooseTeam'),
              accountLabel ? h('span', { className: 'adw-hint' }, accountLabel) : null,
            ),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              (linear.teams || []).map((team) =>
                h('button', {
                  key: team.id,
                  type: 'button',
                  className: 'adw-btn',
                  disabled: busy,
                  onClick: () => void run(() => postJson('/settings', { sessionId, linearTeamKey: team.key })),
                }, `${team.key} · ${team.name}`),
              ),
            ),
            h('div', { className: 'adw-hint', style: { marginTop: 7 } }, t('linear.chooseTeamHint')),
          ),
        )
      }

      const project = linear.project
      const projects = linear.projects || []

      const createForm = h(ProjectCreateForm, {
        t,
        busy,
        onCancel: () => setCreating(false),
        onSubmit: (name, description) => void run(async () => {
          await postJson('/linear/project/create', { sessionId, name, description })
          setCreating(false)
          setSwitching(false)
        }),
      })

      if (!project) {
        return h(React.Fragment, null,
          hostError,
          error ? h('div', { className: 'adw-card adw-error' }, error) : null,
          h('div', { className: 'adw-card-title', style: { marginBottom: 6 } },
            t('linear.project'),
            h('span', { className: 'adw-hint' }, [linear.teamKey, accountLabel].filter(Boolean).join(' · ')),
          ),
          creating
            ? createForm
            : h(ProjectPicker, {
              projects,
              t,
              busy,
              onSelect: (projectId) => void run(() => postJson('/linear/project', { sessionId, projectId })),
              onCreate: () => setCreating(true),
            }),
        )
      }

      return h(React.Fragment, null,
        hostError,
        error ? h('div', { className: 'adw-card adw-error' }, error) : null,
        h(ProjectCard, { project, locked: Boolean(linear.projectLocked), t }),
        h('button', {
          type: 'button',
          className: `adw-issues-toggle${issuesOpen ? ' open' : ''}`,
          onClick: () => setIssuesOpen(!issuesOpen),
          'aria-expanded': Boolean(issuesOpen),
        },
          h(ChevronDown, { size: 11 }),
          `${t('linear.issues')} (${project.total ?? 0})`,
        ),
        issuesOpen
          ? h('div', { className: 'adw-issue-list' },
            (project.issues || []).length === 0
              ? h('div', { className: 'adw-empty' }, t('linear.noIssues'))
              : (project.issues || []).map((issue) =>
                h('button', {
                  key: issue.identifier,
                  type: 'button',
                  className: 'adw-issue-row',
                  onClick: () => openExternal(issue.url),
                  title: issue.title,
                },
                  h('span', { className: 'adw-dot', style: { background: issue.state?.color || GROUP_COLOR[issue.state?.group] || '#94a3b8', marginTop: 5 } }),
                  h('span', { className: 'adw-issue-main' },
                    h('div', { className: 'adw-issue-title' }, issue.title),
                    h('div', { className: 'adw-issue-meta' },
                      h('span', { className: 'adw-mono' }, issue.identifier),
                      h('span', null, issue.state?.name || ''),
                      issue.assignee ? h('span', null, `· ${issue.assignee}`) : null,
                    ),
                  ),
                ),
              ),
          )
          : null,
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 } },
          project.url
            ? h('button', { type: 'button', className: 'adw-btn', onClick: () => openExternal(project.url) }, t('linear.open'), h(External, { size: 10 }))
            : null,
          linear.projectLocked
            ? h('button', {
              type: 'button',
              className: 'adw-btn',
              disabled: busy,
              onClick: () => void run(() => postJson('/linear/project', { sessionId, unlock: true })),
            }, t('linear.unlock'))
            : h('button', { type: 'button', className: 'adw-btn', onClick: () => setSwitching((value) => !value) }, t('linear.changeProject')),
        ),
        linear.projectLocked
          ? h('div', { className: 'adw-hint' }, t('linear.lockedHint'))
          : null,
        switching && !linear.projectLocked
          ? h(React.Fragment, null,
            creating
              ? createForm
              : h(ProjectPicker, {
                projects,
                t,
                busy,
                onSelect: (projectId) => void run(async () => {
                  await postJson('/linear/project', { sessionId, projectId })
                  setSwitching(false)
                }),
                onCreate: () => setCreating(true),
              }),
          )
          : null,
      )
    }

    function ProjectCard({ project, locked, t }) {
      const counts = project.counts || {}
      const teamKeys = (project.teams || []).map((team) => team.key).filter(Boolean).join(' · ')
      return h('div', { className: 'adw-project' },
        h('div', { className: 'adw-project-head' },
          h('div', { className: 'adw-grow', style: { minWidth: 0 } },
            h('div', { className: 'adw-project-title' }, project.name),
            h('div', { className: 'adw-project-sub' },
              [teamKeys || t('linear.noTeam'), project.targetDate || null].filter(Boolean).join(' · '),
            ),
            locked
              ? h('div', { className: 'adw-chip lock', style: { marginTop: 6 } }, h(Lock, { size: 10 }), t('linear.locked'))
              : h('div', { className: 'adw-chip', style: { marginTop: 6 } }, t('linear.unlocked')),
          ),
          h(ProgressRing, { value: project.progress ?? 0 }),
        ),
        h('div', { className: 'adw-kpis' },
          GROUP_ORDER.map((group) =>
            h('div', { key: group, className: 'adw-kpi' },
              h('b', { style: { color: GROUP_COLOR[group] } }, counts[group] ?? 0),
              h('span', null, group),
            ),
          ),
        ),
      )
    }

    function ProjectPicker({ projects, t, busy, onSelect, onCreate }) {
      const [query, setQuery] = React.useState('')
      const needle = query.trim().toLowerCase()
      const filtered = (projects || []).filter((project) => !needle || project.name.toLowerCase().includes(needle))
      return h('div', { className: 'adw-card' },
        h('div', { className: 'adw-search' },
          h(Search),
          h('input', {
            placeholder: t('linear.searchProjects'),
            value: query,
            onChange: (event) => setQuery(event.target.value),
            'aria-label': t('linear.searchProjects'),
          }),
        ),
        h('div', { className: 'adw-issue-list', style: { marginTop: 6 } },
          filtered.length === 0
            ? h('div', { className: 'adw-hint' }, t('linear.noProjects'))
            : filtered.slice(0, 40).map((project) =>
              h('button', {
                key: project.id,
                type: 'button',
                className: 'adw-issue-row',
                disabled: busy,
                onClick: () => onSelect(project.id),
                title: project.name,
              },
                h('span', { className: 'adw-issue-main' },
                  h('div', { className: 'adw-issue-title' }, project.name),
                  h('div', { className: 'adw-issue-meta' },
                    (project.teams || []).map((team) => team.key).join(' · ') || t('linear.noTeam'),
                    typeof project.progress === 'number' ? h('span', null, `· ${project.progress}%`) : null,
                  ),
                ),
                h('span', { className: 'adw-ok', style: { fontSize: 10.5 } }, t('linear.use')),
              ),
            ),
        ),
        h('button', { type: 'button', className: 'adw-btn', style: { marginTop: 8 }, onClick: onCreate }, t('linear.newProject')),
      )
    }

    function ProjectCreateForm({ t, busy, onSubmit, onCancel }) {
      const [name, setName] = React.useState('')
      const [description, setDescription] = React.useState('')
      return h('div', { className: 'adw-card' },
        h('div', { className: 'adw-card-title' }, t('linear.newProject')),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('input', {
            className: 'adw-input',
            placeholder: t('linear.projectName'),
            value: name,
            onChange: (event) => setName(event.target.value),
            'aria-label': t('linear.projectName'),
          }),
          h('input', {
            className: 'adw-input',
            placeholder: t('linear.projectDescription'),
            value: description,
            onChange: (event) => setDescription(event.target.value),
            'aria-label': t('linear.projectDescription'),
          }),
          h('div', { className: 'adw-form-row' },
            h('button', {
              type: 'button',
              className: 'adw-btn adw-btn-primary',
              disabled: busy || !name.trim(),
              onClick: () => onSubmit(name.trim(), description.trim()),
            }, t('linear.create')),
            h('button', { type: 'button', className: 'adw-btn', onClick: onCancel }, t('common.cancel')),
          ),
        ),
      )
    }

    const LANE_COLORS = ['#60a5fa', '#34d399', '#f59e0b', '#a78bfa', '#f472b6', '#22d3ee', '#fb7185', '#94a3b8']

    const LANE_LIMIT = 10

    /** Classic lane assignment over `git log` order, newest first. */
    function computeGitRows(commits) {
      const lanes = []
      const rows = []
      const printed = new Set()
      let laneCount = 1
      for (const commit of commits) {
        const sha = commit.sha || commit.shortSha
        // A lane waiting for an already-printed commit is stale; freeing it
        // keeps the graph narrow even when history is not parent-first.
        for (let index = 0; index < lanes.length; index += 1) {
          if (lanes[index] && printed.has(lanes[index])) lanes[index] = null
        }
        const before = lanes.slice()
        let lane = lanes.indexOf(sha)
        if (lane === -1) {
          lane = lanes.indexOf(null)
          if (lane === -1) {
            lane = lanes.length
            lanes.push(null)
          }
        }
        const parents = (commit.parents || []).filter((parent) => parent && !printed.has(parent))
        const segments = []
        const laneTotal = Math.max(before.length, lanes.length)
        for (let index = 0; index < laneTotal; index += 1) {
          if (index === lane) continue
          if (!before[index] && !lanes[index]) continue
          segments.push({ lane: index, from: 0, to: 34 })
        }
        const hasAbove = Boolean(before[lane])
        const merges = []
        let firstParentLane = parents.length > 0 ? lanes.indexOf(parents[0]) : -1
        if (firstParentLane === lane) firstParentLane = -1
        for (let index = 1; index < parents.length; index += 1) {
          let target = lanes.indexOf(parents[index])
          if (target === -1) {
            target = lanes.findIndex((value, position) => value === null && position !== lane)
            if (target === -1) {
              lanes.push(parents[index])
              target = lanes.length - 1
            } else {
              lanes[target] = parents[index]
            }
          }
          if (target !== lane) merges.push({ to: target })
        }
        let hasBelow = false
        if (parents.length > 0) {
          if (firstParentLane !== -1) {
            // The first parent already lives in another lane: branch back to it.
            merges.push({ to: firstParentLane })
            lanes[lane] = null
          } else {
            lanes[lane] = parents[0]
            hasBelow = true
          }
        } else {
          lanes[lane] = null
        }
        printed.add(sha)
        while (lanes.length > 0 && lanes[lanes.length - 1] === null) lanes.pop()
        laneCount = Math.max(laneCount, before.length, lanes.length, lane + 1)
        rows.push({
          sha,
          shortSha: commit.shortSha || String(sha || '').slice(0, 7),
          subject: commit.subject || '',
          date: commit.date || '',
          author: commit.author || '',
          lane,
          x: 8 + lane * 12,
          segments,
          merges,
          hasAbove,
          hasBelow,
        })
      }
      if (laneCount > LANE_LIMIT) {
        for (const row of rows) {
          row.lane = Math.min(row.lane, LANE_LIMIT - 1)
          row.x = 8 + row.lane * 12
          row.segments = row.segments.filter((segment) => segment.lane < LANE_LIMIT)
          row.merges = row.merges.map((merge) => ({ to: Math.min(merge.to, LANE_LIMIT - 1) }))
        }
        laneCount = LANE_LIMIT
      }
      for (const row of rows) row.laneCount = laneCount
      return rows
    }

    function GitGraph({ commits, t }) {
      const rows = React.useMemo(() => computeGitRows(commits || []), [commits])
      if (rows.length === 0) return h('div', { className: 'adw-hint' }, t('architect.noCommits'))
      const laneCount = Math.max(1, rows[0].laneCount || 1)
      const graphWidth = laneCount * 12 + 10
      return h('div', { className: 'adw-gitgraph' },
        rows.map((row) =>
          h('div', { key: row.sha, className: 'adw-git-row' },
            h('svg', {
              width: graphWidth,
              height: 34,
              viewBox: `0 0 ${graphWidth} 34`,
              'aria-hidden': true,
            },
              row.segments.map((segment) =>
                h('line', {
                  key: `s${segment.lane}`,
                  x1: 8 + segment.lane * 12,
                  y1: segment.from,
                  x2: 8 + segment.lane * 12,
                  y2: segment.to,
                  stroke: LANE_COLORS[segment.lane % LANE_COLORS.length],
                  strokeWidth: 1.3,
                  opacity: 0.65,
                }),
              ),
              row.hasAbove ? h('line', {
                x1: row.x,
                y1: 0,
                x2: row.x,
                y2: 17,
                stroke: LANE_COLORS[row.lane % LANE_COLORS.length],
                strokeWidth: 1.4,
                opacity: 0.75,
              }) : null,
              row.hasBelow ? h('line', {
                x1: row.x,
                y1: 17,
                x2: row.x,
                y2: 34,
                stroke: LANE_COLORS[row.lane % LANE_COLORS.length],
                strokeWidth: 1.4,
                opacity: 0.75,
              }) : null,
              row.merges.map((merge, index) => {
                const targetX = 8 + merge.to * 12
                return h('path', {
                  key: `m${index}`,
                  d: `M ${row.x} 17 C ${row.x} 26, ${targetX} 24, ${targetX} 34`,
                  fill: 'none',
                  stroke: LANE_COLORS[merge.to % LANE_COLORS.length],
                  strokeWidth: 1.2,
                  opacity: 0.6,
                })
              }),
              h('circle', {
                cx: row.x,
                cy: 17,
                r: 4.5,
                fill: LANE_COLORS[row.lane % LANE_COLORS.length],
                stroke: 'var(--dsw-alias-bg-base)',
                strokeWidth: 1.5,
              }),
            ),
            h('div', { className: 'adw-git-main' },
              h('div', { className: 'adw-git-subject' }, row.subject || '—'),
              h('div', { className: 'adw-git-meta' },
                `${row.shortSha}${row.date ? ` · ${row.date}` : ''}${row.author ? ` · ${row.author}` : ''}`,
              ),
            ),
          ),
        ),
      )
    }

    function ArchitectGit({ git, t, sessionId, reload }) {
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const local = (git.branches || []).filter((branch) => !branch.remote)
      const remote = (git.branches || []).filter((branch) => branch.remote)
      const initRepo = async () => {
        setBusy(true)
        setNotice(null)
        try {
          await postJson('/git/init', { sessionId })
          await reload()
        } catch (error) {
          setNotice(error.message)
        } finally {
          setBusy(false)
        }
      }
      if (!git.isRepo) {
        return h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' }, t('architect.notRepo')),
          h('div', { className: 'adw-hint' }, t('architect.notRepoBody')),
          h('div', { className: 'adw-form-row', style: { marginTop: 8 } },
            h('button', {
              type: 'button',
              className: 'adw-btn adw-btn-primary',
              disabled: busy,
              onClick: () => void initRepo(),
            }, busy ? t('git.initializing') : t('git.init')),
          ),
          notice ? h('div', { className: 'adw-hint', style: { marginTop: 6 } }, notice) : null,
        )
      }
      return h(React.Fragment, null,
        h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
              h(GitBranch),
              git.github || (git.root ? git.root.split(/[\\/]/).filter(Boolean).slice(-1)[0] : 'Repository'),
            ),
            git.dirty
              ? h('span', { className: 'adw-warn', style: { fontSize: 11 } }, t('architect.dirty', { count: git.dirtyCount }))
              : h('span', { className: 'adw-ok', style: { fontSize: 11 } }, t('architect.clean')),
          ),
          h('div', { className: 'adw-kv', style: { marginBottom: 8 } },
            h('span', null, h('b', null, git.branch || 'HEAD')),
            h('span', null, `@ ${git.head || '—'}`),
            git.ahead ? h('span', { className: 'adw-ok' }, `↑${git.ahead}`) : null,
            git.behind ? h('span', { className: 'adw-warn' }, `↓${git.behind}`) : null,
            git.remote ? h('span', { className: 'adw-mono', style: { fontSize: 10.5 } }, git.remote) : null,
          ),
          h('div', { className: 'adw-hint adw-mono', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, git.root || ''),
        ),
        h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' }, t('architect.branches'), h('span', { className: 'adw-hint' }, `${local.length} local · ${remote.length} remote`)),
          local.slice(0, 30).map((branch) =>
            h('div', { key: branch.name, className: 'adw-branch' },
              h('span', { className: 'adw-dot', style: { background: branch.current ? '#34d399' : 'var(--dsw-alias-border-l2)', marginTop: 5 } }),
              h('span', { className: 'adw-grow' },
                h('div', { className: 'adw-branch-name' }, branch.name, branch.current ? h('span', { className: 'adw-ok' }, '  ●') : null),
                h('div', { className: 'adw-branch-sub' }, `${branch.shortSha || ''} ${branch.subject || ''}`),
              ),
            ),
          ),
          remote.length > 0
            ? h('details', { style: { marginTop: 4 } },
              h('summary', { className: 'adw-collapse' }, t('architect.remoteBranches', { count: remote.length })),
              remote.slice(0, 40).map((branch) =>
                h('div', { key: branch.name, className: 'adw-branch' },
                  h('span', { className: 'adw-dot', style: { background: 'var(--dsw-alias-label-quaternary)', marginTop: 5 } }),
                  h('span', { className: 'adw-grow' },
                    h('div', { className: 'adw-branch-name' }, branch.name),
                    h('div', { className: 'adw-branch-sub' }, `${branch.shortSha || ''} ${branch.subject || ''}`),
                  ),
                ),
              ),
            )
            : null,
        ),
        h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' }, t('architect.commitTree'), h('span', { className: 'adw-hint' }, `${(git.commits || []).length} commits`)),
          h(GitGraph, { commits: git.commits, t }),
        ),
      )
    }

    function GitHubSection({ github, data, t, saveCred, clearCred, reload }) {
      const status = data.providers?.github || {}
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [remoteUrl, setRemoteUrl] = React.useState('')

      const initRepo = async () => {
        setBusy(true)
        setNotice(null)
        try {
          await postJson('/git/init', { sessionId: data.sessionId })
          await reload()
        } catch (error) {
          setNotice(error.message)
        } finally {
          setBusy(false)
        }
      }

      const setRemote = async () => {
        if (!remoteUrl.trim()) return
        setBusy(true)
        setNotice(null)
        try {
          await postJson('/git/remote', { sessionId: data.sessionId, url: remoteUrl.trim() })
          setRemoteUrl('')
          await reload()
        } catch (error) {
          setNotice(error.message)
        } finally {
          setBusy(false)
        }
      }

      const detect = async () => {
        setBusy(true)
        setNotice(null)
        try {
          const result = await postJson('/github/detect', {})
          const status = result?.status
          await reload()
          if (status?.configured) {
            setNotice(null)
          } else if (status?.ghInstalled && !status?.ghLoggedIn) {
            setNotice(t('github.ghNotSignedIn'))
          } else if (!status?.ghInstalled) {
            setNotice(t('github.ghStillMissing'))
          } else {
            setNotice(t('github.notFound'))
          }
        } catch (error) {
          setNotice(error.message)
        } finally {
          setBusy(false)
        }
      }

      const sourceLabel = status.source === 'gh'
        ? t('github.source.gh', { account: github?.account || status.account || 'GitHub CLI' })
        : status.source === 'store'
          ? t('github.source.store')
          : status.source === 'env'
            ? t('github.source.env')
            : status.source === 'git'
              ? t('github.source.git')
              : null

      if (!github?.configured) {
        return h('div', { className: 'adw-auth' },
          h('div', { className: 'adw-auth-head' },
            h(GitBranch, { size: 13 }),
            'GitHub',
            h('span', { className: `adw-auth-status ${status.ghLoggedIn ? 'adw-ok' : 'adw-warn'}` },
              status.ghLoggedIn ? t('github.ghReady') : status.ghInstalled ? t('github.ghLoggedOut') : t('github.ghMissing')),
          ),
          h('div', { className: 'adw-hint' }, t('github.recommend')),
          h('div', { className: 'adw-step' },
            h('span', { className: 'adw-step-num' }, '1'),
            h('span', null, t('github.step1')),
          ),
          h('div', { className: 'adw-step' },
            h('span', { className: 'adw-step-num' }, '2'),
            h('span', null, h('code', { className: 'adw-code' }, 'gh auth login'), ' ', t('github.step2')),
          ),
          h('div', { className: 'adw-step' },
            h('span', { className: 'adw-step-num' }, '3'),
            h('span', null, t('github.step3')),
          ),
          h('div', { className: 'adw-form-row' },
            h('button', { type: 'button', className: 'adw-btn adw-btn-primary', disabled: busy, onClick: () => void detect() },
              busy ? t('github.detecting') : t('github.detect')),
            h('button', { type: 'button', className: 'adw-btn', onClick: () => openExternal('https://cli.github.com/') },
              t('github.installGh'), h(External, { size: 10 })),
          ),
          notice ? h('div', { className: 'adw-error' }, notice) : null,
          h('details', { className: 'adw-card' },
            h('summary', { className: 'adw-card-title', style: { cursor: 'pointer', marginBottom: 0 } }, t('github.manual')),
            h('div', { style: { marginTop: 8, display: 'flex', flexDirection: 'column', gap: 7 } },
              h('div', { className: 'adw-hint' }, t('github.manualHint')),
              h('button', {
                type: 'button',
                className: 'adw-btn',
                onClick: () => openExternal('https://github.com/settings/tokens/new?scopes=repo&description=AI%20Dev%20Workflow'),
              }, t('github.createToken'), h(External, { size: 10 })),
              h(CredentialCard, {
                provider: 'github',
                status: data.providers?.github,
                onSave: saveCred,
                onClear: clearCred,
                t,
                hint: t('github.tokenHint'),
              }),
            ),
          ),
        )
      }

      const repo = github.repo
      const pulls = github.pulls || []

      if (!repo) {
        const git = data.git || {}
        const remote = git.remote || github.remote || null
        const reason = !git.isRepo ? 'noRepo' : remote ? 'notGithub' : 'noRemote'
        return h('div', { className: 'adw-auth' },
          h('div', { className: 'adw-auth-head' },
            h(GitBranch, { size: 13 }),
            'GitHub',
            h('span', { className: 'adw-auth-status adw-ok' }, t('github.connectedNoRepo')),
          ),
          sourceLabel ? h('div', { className: 'adw-chip' }, h(Lock, { size: 9 }), sourceLabel) : null,
          h('div', { className: 'adw-hint' }, t(`github.${reason}Body`)),
          remote && reason !== 'noRepo' ? h('div', { className: 'adw-hint adw-mono', style: { overflowWrap: 'anywhere' } }, remote) : null,
          reason === 'noRepo'
            ? h('div', { className: 'adw-form-row' },
              h('button', {
                type: 'button',
                className: 'adw-btn adw-btn-primary',
                disabled: busy,
                onClick: () => void initRepo(),
              }, busy ? t('git.initializing') : t('git.init')),
            )
            : h('div', { className: 'adw-form-row' },
              h('input', {
                className: 'adw-input',
                placeholder: 'https://github.com/owner/repo.git',
                value: remoteUrl,
                onChange: (event) => setRemoteUrl(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') void setRemote()
                },
                'aria-label': t('git.remoteUrl'),
              }),
              h('button', {
                type: 'button',
                className: 'adw-btn adw-btn-primary',
                disabled: busy || !remoteUrl.trim(),
                onClick: () => void setRemote(),
              }, t('git.setRemote')),
            ),
          h('div', { className: 'adw-hint' }, t('github.stillWorks')),
          h('div', { className: 'adw-form-row' },
            h('button', { type: 'button', className: 'adw-btn', onClick: () => void reload() }, t('common.refresh')),
            h('button', { type: 'button', className: 'adw-btn', disabled: busy, onClick: () => void detect() }, t('github.detect')),
          ),
          notice ? h('div', { className: 'adw-error' }, notice) : null,
          h('details', { className: 'adw-card' },
            h('summary', { className: 'adw-card-title', style: { cursor: 'pointer', marginBottom: 0 } }, t('github.override')),
            h('div', { style: { marginTop: 8 } },
              h(CredentialCard, {
                provider: 'github',
                status: data.providers?.github,
                onSave: saveCred,
                onClear: clearCred,
                t,
                hint: t('github.tokenHint'),
              }),
            ),
          ),
        )
      }

      const connected = h('div', { className: 'adw-card' },
        h('div', { className: 'adw-card-title' },
          h('span', null, 'GitHub'),
          h('span', { className: github.error ? 'adw-warn' : 'adw-ok', style: { fontSize: 11, fontWeight: 500 } },
            repo ? repo.fullName : t('architect.githubConnected')),
        ),
        sourceLabel ? h('div', { className: 'adw-chip', style: { marginBottom: 8 } }, h(Lock, { size: 9 }), sourceLabel) : null,
        github.error ? h('div', { className: 'adw-error', style: { marginBottom: 7 } }, github.error) : null,
        repo
          ? h('div', { className: 'adw-kv', style: { marginBottom: 8 } },
            h('span', null, h('b', null, repo.defaultBranch || 'main')),
            h('span', null, repo.private ? t('architect.privateRepo') : t('architect.publicRepo')),
            repo.openIssues !== null ? h('span', null, `${repo.openIssues} open issues`) : null,
            repo.url ? h('button', { type: 'button', className: 'adw-btn', style: { height: 22, marginLeft: 'auto' }, onClick: () => openExternal(repo.url) }, 'GitHub', h(External, { size: 10 })) : null,
          )
          : null,
        repo
          ? h('div', { className: 'adw-card-title', style: { marginTop: 2 } },
            t('architect.openPulls'),
            h('span', { className: 'adw-hint' }, String(pulls.length)),
          )
          : null,
        repo && pulls.length === 0 ? h('div', { className: 'adw-hint' }, t('architect.noPulls')) : null,
        repo
          ? h('div', { className: 'adw-issue-list' },
            pulls.slice(0, 12).map((pull) =>
              h('button', {
                key: pull.number,
                type: 'button',
                className: 'adw-issue-row',
                onClick: () => openExternal(pull.url),
                title: pull.title,
              },
                h('span', { className: 'adw-issue-key' }, `#${pull.number}`),
                h('span', { className: 'adw-issue-main' },
                  h('div', { className: 'adw-issue-title' }, pull.title),
                  h('div', { className: 'adw-issue-meta' },
                    pull.head && pull.base ? h('span', { className: 'adw-mono' }, `${pull.head} → ${pull.base}`) : null,
                    pull.author ? h('span', null, `· ${pull.author}`) : null,
                    pull.draft ? h('span', { className: 'adw-warn' }, '· draft') : null,
                  ),
                ),
              ),
            ),
          )
          : null,
        h('details', { style: { marginTop: 8 } },
          h('summary', { className: 'adw-collapse' }, t('github.override')),
          h('div', { style: { marginTop: 8, display: 'flex', flexDirection: 'column', gap: 7 } },
            h('div', { className: 'adw-hint' }, t('github.overrideHint')),
            h(CredentialCard, {
              provider: 'github',
              status: data.providers?.github,
              onSave: saveCred,
              onClear: clearCred,
              t,
              hint: t('github.tokenHint'),
            }),
            h('button', { type: 'button', className: 'adw-btn', disabled: busy, onClick: () => void detect() }, t('github.detect')),
          ),
        ),
        notice ? h('div', { className: 'adw-error' }, notice) : null,
      )
      return connected
    }

    /** Linear labels read `group/name`; show the group quietly and the name in colour. */
    function labelParts(name) {
      const text = String(name ?? '')
      const at = text.indexOf('/')
      if (at <= 0 || at === text.length - 1) return { prefix: null, label: text }
      return { prefix: text.slice(0, at + 1), label: text.slice(at + 1) }
    }

    function labelAlpha(color, alpha) {
      const value = String(color || '').replace('#', '')
      if (!/^[0-9a-f]{6}$/i.test(value)) return null
      const [red, green, blue] = [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16))
      return `rgba(${red}, ${green}, ${blue}, ${alpha})`
    }

    function BuilderPanel({ data, t, busy, bindIssue, saveCred, clearCred, saveSettings, reload }) {
      const issue = data.issue
      const linear = data.linear || {}
      if (!issue) {
        return h(React.Fragment, null,
          linear.error ? h('div', { className: 'adw-card adw-error' }, linear.error) : null,
          !linear.configured ? h(CredentialCard, {
            provider: 'linear',
            status: data.providers?.linear,
            onSave: saveCred,
            onClear: clearCred,
            t,
            hint: t('planner.connectHint'),
          }) : null,
          linear.configured && linear.needsTeam ? h('div', { className: 'adw-card' },
            h('div', { className: 'adw-card-title' }, t('planner.chooseTeam')),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              (linear.teams || []).map((team) =>
                h('button', {
                  key: team.id,
                  type: 'button',
                  className: 'adw-btn',
                  disabled: busy,
                  onClick: () => void saveSettings({ linearTeamKey: team.key }),
                }, `${team.key} · ${team.name}`),
              ),
            ),
          ) : null,
          linear.configured && !linear.needsTeam ? h(IssuePicker, {
            issues: linear.issues || [],
            onBind: bindIssue,
            busy,
            t,
          }) : null,
          !linear.configured ? h('div', { className: 'adw-empty' }, t('builder.unboundEmpty')) : null,
        )
      }
      const criteria = extractCriteria(issue.description)
      const done = criteria.filter((item) => item.done).length
      return h(React.Fragment, null,
        h('div', { className: 'adw-issue-hero' },
          h('div', { className: 'adw-kv', style: { justifyContent: 'space-between' } },
            h('span', { className: 'adw-issue-key' }, issue.identifier),
            h('span', { className: 'adw-state' },
              h('span', { className: 'adw-dot', style: { background: issue.state?.color || GROUP_COLOR[issue.state?.group] } }),
              issue.state?.name || '',
            ),
          ),
          h('h2', null, issue.title),
          h('div', { className: 'adw-kv' },
            issue.priorityLabel ? h('span', null, issue.priorityLabel) : null,
            issue.assignee ? h('span', null, `· ${issue.assignee}`) : null,
            issue.project ? h('span', null, `· ${issue.project.name}`) : null,
            issue.team ? h('span', null, `· ${issue.team.key}`) : null,
            issue.url ? h('button', { type: 'button', className: 'adw-btn', style: { marginLeft: 'auto', height: 22 }, onClick: () => openExternal(issue.url) }, t('builder.openLinear'), h(External, { size: 10 })) : null,
          ),
          (issue.labels || []).length > 0 ? h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 7 } },
            issue.labels.map((label) => {
              const parts = labelParts(label.name)
              const fg = labelAlpha(label.color, 1) || 'var(--dsw-alias-label-secondary)'
              return h('span', {
                key: label.name,
                title: label.name,
                style: {
                  display: 'inline-flex',
                  alignItems: 'baseline',
                  fontSize: 10,
                  lineHeight: 1.6,
                  padding: '0 7px',
                  borderRadius: 999,
                  whiteSpace: 'nowrap',
                  background: labelAlpha(label.color, 0.14) || 'var(--dsw-alias-fill-l1)',
                  border: `0.5px solid ${labelAlpha(label.color, 0.3) || 'var(--dsw-alias-border-l1)'}`,
                },
              },
                parts.prefix ? h('span', { style: { opacity: 0.55, color: 'var(--dsw-alias-label-secondary)' } }, parts.prefix) : null,
                h('span', { style: { color: fg } }, parts.label),
              )
            }),
          ) : null,
        ),
        issue.description ? h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' }, t('builder.description')),
          h(DescriptionBlock, { text: issue.description }),
        ) : null,
        criteria.length > 0 ? h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' }, t('builder.acceptance'), h('span', { className: 'adw-hint' }, `${done}/${criteria.length}`)),
          criteria.map((item, index) =>
            h('div', { key: index, className: 'adw-ac' },
              h('span', { className: `adw-ac-box${item.done ? ' done' : ''}` }, item.done ? h(Check) : null),
              h('span', null, item.text),
            ),
          ),
        ) : null,
        h('div', null,
          h('div', { className: 'adw-card-title', style: { marginBottom: 6 } }, t('builder.neighbors')),
          h('div', { className: 'adw-neighbors' },
            h(NeighborCard, { direction: 'prev', issue: data.previous, t }),
            h(NeighborCard, { direction: 'next', issue: data.next, t }),
          ),
        ),
        h('div', { className: 'adw-hint' }, t('builder.boundNote')),
      )
    }

    function NeighborCard({ direction, issue, t }) {
      const label = direction === 'prev' ? t('builder.previousIssue') : t('builder.nextIssue')
      if (!issue) {
        return h('div', { className: 'adw-neighbor-card', style: { opacity: 0.55, cursor: 'default' } },
          h('div', { className: 'adw-hint', style: { display: 'flex', alignItems: 'center', gap: 4 } },
            direction === 'prev' ? h(ArrowLeft) : h(ArrowRight), label),
          h('div', { className: 'adw-issue-title', style: { color: 'var(--dsw-alias-label-quaternary)' } }, t('builder.none')),
        )
      }
      return h('button', {
        type: 'button',
        className: 'adw-neighbor-card',
        onClick: () => openExternal(issue.url),
        title: issue.title,
      },
        h('div', { className: 'adw-hint', style: { display: 'flex', alignItems: 'center', gap: 4 } },
          direction === 'prev' ? h(ArrowLeft) : h(ArrowRight), label,
          h('span', { className: 'adw-issue-key', style: { marginLeft: 'auto' } }, issue.identifier),
        ),
        h('div', { className: 'adw-issue-title' }, issue.title),
      )
    }

    function ReviewerPanel({ data, t }) {
      const git = data.git || {}
      const diff = data.diff || {}
      return h(React.Fragment, null,
        h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' }, t('reviewer.title')),
          h('div', { className: 'adw-hint' }, t('reviewer.hint')),
        ),
        git.isRepo ? h('div', { className: 'adw-card' },
          h('div', { className: 'adw-card-title' }, t('architect.commitTree')),
          h('div', { className: 'adw-kv' }, h('span', null, h('b', null, git.branch)), h('span', null, `@ ${git.head}`), git.dirty ? h('span', { className: 'adw-warn' }, t('architect.dirty', { count: git.dirtyCount })) : null),
          diff.stat ? h('pre', { className: 'adw-graph', style: { marginTop: 8, maxHeight: 220 } }, diff.stat) : null,
        ) : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* Panel tab title                                                   */
    /* ---------------------------------------------------------------- */

    function PanelTitle({ sessionId, t }) {
      const [state] = usePolling(`/session?sessionId=${encodeURIComponent(sessionId ?? '')}`, 30000, { key: `session:${sessionId ?? ''}` })
      const role = state.data?.role
      const label = role === 'planner'
        ? t('panel.brainstorm')
        : role === 'architect'
          ? t('panel.planning')
          : role === 'builder'
            ? t('panel.issue')
            : role === 'reviewer'
              ? t('panel.review')
              : t('panel.title')
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } },
        role ? h(AgentIcon, { role, size: 11 }) : null,
        label,
      )
    }

    /* ---------------------------------------------------------------- */
    /* Builder banner                                                    */
    /* ---------------------------------------------------------------- */

    function BuilderBanner({ sessionId, t, openPanel }) {
      // The banner sits in the composer dock of every session, so it must not be
      // what makes a plain conversation poll `/panel`. The cheap session read
      // says whether this is a Builder; only then does the panel poll run.
      const [session] = usePolling(`/session?sessionId=${encodeURIComponent(sessionId)}`, 30000, { key: `session:${sessionId}` })
      const isBuilder = session.data?.role === 'builder'
      const [state, reload] = usePolling(`/panel?sessionId=${encodeURIComponent(sessionId)}`, 15000, {
        key: `panel:${sessionId}`,
        enabled: isBuilder,
      })
      const data = state.data
      if (!data || data.role !== 'builder') return null
      const issue = data.issue
      if (!issue) {
        return h('div', { className: 'adw-root', style: { width: '100%', display: 'flex', justifyContent: 'center' } },
          h('button', {
            type: 'button',
            className: 'adw-banner',
            style: { cursor: 'pointer', textAlign: 'left' },
            onClick: openPanel,
          },
            h('div', { className: 'adw-banner-accent', style: { background: '#f59e0b' } }),
            h('div', { className: 'adw-banner-main' },
              h('div', { className: 'adw-banner-top' },
                h(RoleChip, { role: 'builder', label: 'Builder' }),
                h('span', { className: 'adw-hint' }, t('banner.noIssue')),
              ),
              h('div', { className: 'adw-banner-title' }, t('banner.bindPrompt')),
            ),
            h('div', { className: 'adw-banner-actions' }, h('span', { className: 'adw-btn' }, t('banner.openPanel'))),
          ),
        )
      }
      const criteria = extractCriteria(issue.description)
      const done = criteria.filter((item) => item.done).length
      const prev = data.previous
      const next = data.next
      return h('div', { className: 'adw-root', style: { width: '100%', display: 'flex', justifyContent: 'center' } },
        h('div', { className: 'adw-banner' },
          h('div', { className: 'adw-banner-accent' }),
          h('div', { className: 'adw-banner-main' },
            h('div', { className: 'adw-banner-top' },
              h('span', { className: 'adw-issue-key' }, issue.identifier),
              h('span', { className: 'adw-state' },
                h('span', { className: 'adw-dot', style: { background: issue.state?.color || GROUP_COLOR[issue.state?.group] } }),
                issue.state?.name || '',
              ),
              issue.priorityLabel ? h('span', { className: 'adw-hint' }, issue.priorityLabel) : null,
              criteria.length > 0 ? h('span', { className: 'adw-hint' }, `AC ${done}/${criteria.length}`) : null,
            ),
            h('div', { className: 'adw-banner-title', title: issue.title }, issue.title),
          ),
          h('div', { className: 'adw-banner-actions' },
            prev ? h('button', { type: 'button', className: 'adw-neighbor', title: prev.title, onClick: () => openExternal(prev.url) }, h(ArrowLeft), h('span', null, prev.identifier)) : null,
            next ? h('button', { type: 'button', className: 'adw-neighbor', title: next.title, onClick: () => openExternal(next.url) }, h('span', null, next.identifier), h(ArrowRight)) : null,
            h('button', { type: 'button', className: 'adw-btn', style: { height: 24, fontSize: 11 }, onClick: openPanel }, t('banner.openPanel')),
          ),
        ),
      )
    }

    /* ---------------------------------------------------------------- */
    /* Locales                                                           */
    /* ---------------------------------------------------------------- */

    const en = {
      'badge.title': 'Current agent: {role}. Click to switch.',
      'menu.title': 'AI Dev Workflow',
      'menu.roles': 'Roles in this workspace',
      'menu.openPlanner': 'Open Planner',
      'menu.startPlanner': 'Start Planner',
      'menu.openArchitect': 'Open Architect',
      'menu.startArchitect': 'Start Architect',
      'menu.onePerWorkspace': 'One per workspace',
      'menu.productDiscovery': 'Product discovery → approved brief',
      'menu.linearPlanning': 'Repository + Linear issue design',
      'menu.builders': 'Builders',
      'menu.openBuilder': 'Open {issue}',
      'menu.newBuilder': 'New builder…',
      'menu.newBuilderHint': 'Bind one Linear issue to a fresh session',
      'menu.filterIssues': 'Filter issues',
      'menu.noIssues': 'No open issues available.',
      'menu.openPanel': 'Open workflow panel',
      'menu.openPanelHint': 'Feature map, Linear project or Git tree',
      'panel.title': 'Workflow',
      'panel.noRole': 'This session is not a workflow agent. Choose Planner, Architect or a Builder from the role menu in the header.',
      'panel.viewer': 'Repo viewer is a temporary read-only exploration agent. Findings are returned to Architect; it has no side panel of its own.',
      'hero.label': 'Workflow',
      'hero.start': 'Start {role}',
      'common.refresh': 'Refresh',
      'common.retry': 'Retry',
      'common.save': 'Save',
      'common.updated': 'Updated',
      'common.refreshFailed': 'Refresh failed',
      'common.stale': 'showing the last good data',
      'linear.readFailed': 'Linear read failed',
      'credentials.configured': 'configured ({source})',
      'credentials.missing': 'not configured',
      'credentials.save': 'Save key',
      'credentials.remove': 'Remove',
      'credentials.saved': 'Saved.',
      'credentials.removed': 'Removed.',
      'planner.connectHint': 'Create a personal API key in Linear → Settings → Security & access → Personal API keys, then paste it here. It is stored in the DSH credential store, never in this chat.',
      'planner.replaceHint': 'Replace or remove the stored Linear key. The value is never shown again.',
      'planner.chooseTeam': 'Choose a Linear team',
      'planner.chooseTeamHint': 'You can change the team later under Linear settings.',
      'planner.allTeams': 'All teams',
      'planner.lastSynced': 'synced {when} ago',
      'planner.issueStatus': 'Issues by state',
      'planner.noIssues': 'No issues visible for this team yet.',
      'planner.settings': 'Linear settings',
      'planner.teamKey': 'Team key',
      'planner.projectId': 'Project id (optional)',
      'planner.projectPlaceholder': 'Linear project UUID',
      'planner.projectHint': 'Leave empty to show every issue in the team.',
      'architect.notRepo': 'This workspace is not a Git checkout.',
      'architect.notRepoBody': 'The Git tab reads branches, commits and remotes from a checkout in this working directory. There is none yet.',
      'architect.notRepoHint': 'Create or clone the repository in this working directory, then refresh.',
      'architect.dirty': '{count} changed',
      'architect.clean': 'clean',
      'architect.branches': 'Branches',
      'architect.remoteBranches': 'Remote branches ({count})',
      'architect.commitTree': 'Commit graph',
      'architect.noCommits': 'No commits yet.',
      'architect.githubToken': 'GitHub token (optional)',
      'architect.githubConnected': 'connected',
      'architect.replaceGithubToken': 'Replace GitHub token',
      'architect.privateRepo': 'private',
      'architect.publicRepo': 'public',
      'architect.openPulls': 'Open pull requests',
      'architect.noPulls': 'No open pull requests.',
      'architect.githubHint': 'A token is only needed for GitHub-hosted pull request data. The branch tree above is read from the local Git checkout.',
      'builder.unboundEmpty': 'No Linear issue is bound to this Builder yet. Connect Linear, then choose an issue.',
      'builder.bindTitle': 'Bind a Linear issue',
      'builder.bindHint': 'The Builder banner, issue panel and reviewer context use this binding.',
      'builder.bindSearch': 'Filter by key or title',
      'builder.bind': 'Bind',
      'builder.noIssues': 'No open issues available.',
      'builder.description': 'Issue content',
      'builder.acceptance': 'Acceptance criteria',
      'builder.neighbors': 'Previous / next issue',
      'builder.previousIssue': 'Previous',
      'builder.nextIssue': 'Next',
      'builder.none': 'None',
      'builder.openLinear': 'Open in Linear',
      'builder.boundNote': 'The Builder session is bound to this issue. Use the workflow header menu to open another builder or start a Reviewer through the subagent tool.',
      'banner.noIssue': 'No issue bound',
      'banner.bindPrompt': 'Bind this Builder to a Linear issue',
      'banner.openPanel': 'Issue panel',
      'reviewer.title': 'Independent review',
      'reviewer.hint': 'You are a temporary Reviewer. Verify the issue acceptance criteria, the Git diff and the test evidence supplied by Builder. Return STATUS: PASS, FAIL or BLOCKED.',
      'common.cancel': 'Cancel',
      'panel.brainstorm': 'Feature map',
      'panel.planning': 'Planning',
      'panel.issue': 'Issue',
      'panel.review': 'Review',
      'brainstorm.relate': 'Relations',
      'brainstorm.timeline': 'Timeline',
      'brainstorm.search': 'Search feature points',
      'brainstorm.filterAll': 'All',
      'brainstorm.filterOpen': 'Open',
      'brainstorm.filterDecided': 'Decided',
      'brainstorm.filterQuestion': 'Questions',
      'brainstorm.emptyTitle': 'No feature points yet',
      'brainstorm.emptyBody': 'The Planner adds feature points after each turn. Describe a requirement and the map starts growing.',
      'brainstorm.canvasLabel': 'Feature relationship map',
      'brainstorm.zoomIn': 'Zoom in',
      'brainstorm.zoomOut': 'Zoom out',
      'brainstorm.fit': 'Fit view',
      'brainstorm.clickHint': 'Click to focus, double-click to jump to this turn',
      'brainstorm.pin': 'Pin',
      'brainstorm.unpin': 'Unpin',
      'brainstorm.pinLimit': 'At most {max} pinned labels',
      'brainstorm.expandAll': 'Expand all',
      'brainstorm.collapseGroup': 'Click to collapse',
      'brainstorm.allFolded': 'All groups are folded — expand one from the group bar.',
      'brainstorm.turnShort': 'Turn {turn}',
      'brainstorm.noFeature': 'No feature points',
      'brainstorm.turn': 'Turn {turn}',
      'brainstorm.updated': 'Updated {when} ago',
      'brainstorm.turnCount': 'latest turn {turn}',
      'brainstorm.noAnchor': 'Turn {turn} is not loaded in this conversation.',
      'brainstorm.noSummary': 'No summary recorded for this point.',
      'brainstorm.related': 'Related points',
      'brainstorm.locate': 'Jump to conversation',
      'brainstorm.groupKind': 'Kind',
      'brainstorm.groupTurn': 'Turn',
      'brainstorm.groupFree': 'Free',
      'brainstorm.restore': 'Restore previous',
      'brainstorm.restoring': 'Restoring…',
      'brainstorm.restoreHint': 'Undo the last map change',
      'brainstorm.clearFocus': 'Clear focus',
      'brainstorm.close': 'Close',
      'brainstorm.kind.idea': 'Idea',
      'brainstorm.kind.decision': 'Decision',
      'brainstorm.kind.requirement': 'Requirement',
      'brainstorm.kind.constraint': 'Constraint',
      'brainstorm.kind.question': 'Question',
      'brainstorm.kind.out-of-scope': 'Out of scope',
      'brainstorm.status.open': 'Open',
      'brainstorm.status.decided': 'Decided',
      'brainstorm.status.parked': 'Parked',
      'brainstorm.status.rejected': 'Rejected',
      'brainstorm.priority.now': 'Now',
      'brainstorm.priority.next': 'Next',
      'brainstorm.priority.later': 'Later',
      'architect.tabLinear': 'Linear',
      'architect.tabGit': 'Git',
      'linear.connectHint': 'The Architect panel plans against one Linear project. Connect a personal API key to choose or create that project.',
      'linear.step1': 'Open Linear -> Settings -> Security and access -> Personal API keys.',
      'linear.step2': 'Create a key, then paste it below. It is stored in the DSH credential store, never in this chat.',
      'linear.openSettings': 'Open Linear API settings',
      'linear.keyHint': 'Paste a personal Linear API key (lin_api_...).',
      'linear.chooseTeam': 'Choose a Linear team',
      'linear.chooseTeamHint': 'The Architect plans and files issues in this team.',
      'linear.project': 'Linear project',
      'linear.searchProjects': 'Search projects',
      'linear.noProjects': 'No projects visible for this team yet.',
      'linear.use': 'Use',
      'linear.newProject': 'New project',
      'linear.projectName': 'Project name',
      'linear.projectDescription': 'Description (optional)',
      'linear.create': 'Create project',
      'linear.noTeam': 'No team',
      'linear.locked': 'Locked',
      'linear.unlocked': 'Not locked',
      'linear.lockedHint': 'New issues and the panel are pinned to this project. Unlock to switch.',
      'linear.unlock': 'Unlock',
      'linear.changeProject': 'Change project',
      'linear.open': 'Open in Linear',
      'linear.issues': 'Issues',
      'linear.noIssues': 'No issues in this project yet.',
      'github.ghReady': 'gh CLI connected',
      'github.ghLoggedOut': 'gh installed, not signed in',
      'github.ghMissing': 'gh CLI not found',
      'github.recommend': 'Recommended: sign in with the GitHub CLI. It configures git push and pull as well as this panel.',
      'github.step1': 'Install the GitHub CLI once (winget install GitHub.cli).',
      'github.step2': 'Sign in with your browser in a terminal.',
      'github.step3': 'Come back and re-detect. If you just installed the CLI, restart DSH first: the running process keeps its old PATH.',
      'github.ghNotSignedIn': 'GitHub CLI is installed but not signed in. Run gh auth login, then detect again.',
      'github.ghStillMissing': 'The running DSH process cannot find gh. If you just installed it, restart DSH (its PATH does not update live), then detect again.',
      'github.detect': 'Detect sign-in',
      'github.detecting': 'Detecting...',
      'github.installGh': 'Get GitHub CLI',
      'github.manual': 'Use a personal access token instead',
      'github.manualHint': 'Only needed when the CLI cannot be used. The link pre-fills the repo scope.',
      'github.createToken': 'Create a token',
      'github.tokenHint': 'Paste a personal access token (ghp_... or github_pat_...).',
      'github.source.gh': 'GitHub CLI · {account}',
      'github.source.store': 'saved token',
      'github.source.env': 'environment variable',
      'github.source.git': 'git credential store',
      'github.override': 'Replace or remove credentials',
      'github.overrideHint': 'A saved token or environment variable takes priority over the GitHub CLI.',
      'github.notFound': 'No GitHub sign-in was found yet. Finish gh auth login, then detect again.',
      'github.connectedNoRepo': 'signed in, no repository here',
      'github.noRepoBody': 'GitHub is connected, but this working directory has no Git repository, so there is no origin remote to read.',
      'github.noRemoteBody': 'This checkout has no origin remote, so there is no GitHub repository to read.',
      'github.notGithubBody': 'The origin remote is not a github.com URL, so repository and pull-request data cannot be read.',
      'github.repoReady': 'Repository already initialized.',
      'github.stillWorks': 'The Git tab still shows local branches and commits.',
      'git.init': 'Initialize Git repository',
      'git.initializing': 'Initializing...',
      'git.setRemote': 'Set origin',
      'git.remoteUrl': 'GitHub repository URL',
      'brainstorm.nearTurn': 'Turn {wanted} is not loaded yet; jumped to turn {turn}.',
    }

    const zh = {
      'badge.title': '当前智能体：{role}。点击切换。',
      'menu.title': 'AI 开发工作流',
      'menu.roles': '此工作区中的角色',
      'menu.openPlanner': '打开 Planner',
      'menu.startPlanner': '启动 Planner',
      'menu.openArchitect': '打开 Architect',
      'menu.startArchitect': '启动 Architect',
      'menu.onePerWorkspace': '每个工作区一个',
      'menu.productDiscovery': '产品探索 → 已批准简报',
      'menu.linearPlanning': '仓库调研 + Linear Issue 设计',
      'menu.builders': 'Builder 会话',
      'menu.openBuilder': '打开 {issue}',
      'menu.newBuilder': '新建 Builder…',
      'menu.newBuilderHint': '把一个 Linear Issue 绑定到全新会话',
      'menu.filterIssues': '筛选 Issue',
      'menu.noIssues': '没有可用的未完成 Issue。',
      'menu.openPanel': '打开工作流侧边栏',
      'menu.openPanelHint': '功能图谱、Linear 项目或 Git 树',
      'panel.title': '工作流',
      'panel.noRole': '当前会话不是工作流智能体。请从标题栏的角色菜单选择 Planner、Architect 或 Builder。',
      'panel.viewer': 'Repo viewer 是临时只读调查智能体，结果返回给 Architect，没有独立侧边栏。',
      'hero.label': '工作流',
      'hero.start': '启动 {role}',
      'common.refresh': '刷新',
      'common.retry': '重试',
      'common.save': '保存',
      'common.updated': '更新于',
      'common.refreshFailed': '刷新失败',
      'common.stale': '显示的是上次成功的数据',
      'linear.readFailed': 'Linear 读取失败',
      'credentials.configured': '已配置（{source}）',
      'credentials.missing': '未配置',
      'credentials.save': '保存 Key',
      'credentials.remove': '移除',
      'credentials.saved': '已保存。',
      'credentials.removed': '已移除。',
      'planner.connectHint': '在 Linear → Settings → Security & access → Personal API keys 创建个人 API Key，然后粘贴到这里。Key 保存在 DSH 凭据库中，不会写入对话。',
      'planner.replaceHint': '替换或移除已保存的 Linear Key。保存后不会再显示原值。',
      'planner.chooseTeam': '选择 Linear 团队',
      'planner.chooseTeamHint': '之后可以在 Linear 设置中修改。',
      'planner.allTeams': '全部团队',
      'planner.lastSynced': '{when} 前同步',
      'planner.issueStatus': '按状态分组',
      'planner.noIssues': '此团队暂无可显示的 Issue。',
      'planner.settings': 'Linear 设置',
      'planner.teamKey': '团队 Key',
      'planner.projectId': '项目 ID（可选）',
      'planner.projectPlaceholder': 'Linear 项目 UUID',
      'planner.projectHint': '留空则显示团队中的全部 Issue。',
      'architect.notRepo': '当前工作区不是 Git 仓库。',
      'architect.notRepoBody': 'Git 标签页从当前工作目录的仓库读取分支、提交和远程地址，这里还没有仓库。',
      'architect.notRepoHint': '在当前工作目录创建或克隆仓库后刷新。',
      'architect.dirty': '{count} 个变更',
      'architect.clean': '干净',
      'architect.branches': '分支',
      'architect.remoteBranches': '远程分支（{count}）',
      'architect.commitTree': '提交图',
      'architect.noCommits': '还没有提交。',
      'architect.githubToken': 'GitHub Token（可选）',
      'architect.githubConnected': '已连接',
      'architect.replaceGithubToken': '替换 GitHub Token',
      'architect.privateRepo': '私有仓库',
      'architect.publicRepo': '公开仓库',
      'architect.openPulls': '打开的 Pull Request',
      'architect.noPulls': '没有打开的 Pull Request。',
      'architect.githubHint': '只有读取 GitHub PR 数据时才需要 Token；上方的分支树来自本地 Git 仓库。',
      'builder.unboundEmpty': '此 Builder 尚未绑定 Linear Issue。请先连接 Linear，再选择 Issue。',
      'builder.bindTitle': '绑定 Linear Issue',
      'builder.bindHint': 'Builder 顶部横幅、Issue 面板和 Reviewer 上下文都使用该绑定。',
      'builder.bindSearch': '按 Key 或标题筛选',
      'builder.bind': '绑定',
      'builder.noIssues': '没有可用的未完成 Issue。',
      'builder.description': 'Issue 内容',
      'builder.acceptance': '验收标准',
      'builder.neighbors': '前置 / 后置 Issue',
      'builder.previousIssue': '前置',
      'builder.nextIssue': '后置',
      'builder.none': '无',
      'builder.openLinear': '在 Linear 中打开',
      'builder.boundNote': '该 Builder 已绑定到此 Issue。用标题栏的工作流菜单打开其他 Builder，或通过 subagent 工具启动 Reviewer。',
      'banner.noIssue': '未绑定 Issue',
      'banner.bindPrompt': '为这个 Builder 绑定一个 Linear Issue',
      'banner.openPanel': 'Issue 面板',
      'reviewer.title': '独立验收',
      'reviewer.hint': '你是临时 Reviewer。请根据 Issue 验收标准、Git diff 和 Builder 提供的测试证据独立判断，返回 STATUS: PASS、FAIL 或 BLOCKED。',
      'common.cancel': '取消',
      'panel.brainstorm': '功能图谱',
      'panel.planning': '规划',
      'panel.issue': 'Issue',
      'panel.review': '验收',
      'brainstorm.relate': '关系图',
      'brainstorm.timeline': '时间轴',
      'brainstorm.search': '搜索功能点',
      'brainstorm.filterAll': '全部',
      'brainstorm.filterOpen': '待定',
      'brainstorm.filterDecided': '已定',
      'brainstorm.filterQuestion': '问题',
      'brainstorm.emptyTitle': '还没有功能点',
      'brainstorm.emptyBody': 'Planner 会在每轮对话后整理出功能点。先描述一个需求，图谱就会开始生长。',
      'brainstorm.canvasLabel': '功能关系图',
      'brainstorm.zoomIn': '放大',
      'brainstorm.zoomOut': '缩小',
      'brainstorm.fit': '适应视图',
      'brainstorm.clickHint': '单击聚焦，双击跳转到这一轮对话',
      'brainstorm.pin': '固定',
      'brainstorm.unpin': '取消固定',
      'brainstorm.pinLimit': '最多固定 {max} 个标签',
      'brainstorm.expandAll': '展开全部',
      'brainstorm.collapseGroup': '点击折叠',
      'brainstorm.allFolded': '所有分组已折叠，点击上方分组条展开。',
      'brainstorm.turnShort': '第 {turn} 轮',
      'brainstorm.noFeature': '本轮无功能点',
      'brainstorm.turn': '第 {turn} 轮',
      'brainstorm.updated': '{when} 前更新',
      'brainstorm.turnCount': '最新第 {turn} 轮',
      'brainstorm.noAnchor': '第 {turn} 轮尚未加载到当前对话中。',
      'brainstorm.noSummary': '这个功能点还没有摘要。',
      'brainstorm.related': '关联节点',
      'brainstorm.locate': '定位到对话',
      'brainstorm.groupKind': '类型',
      'brainstorm.groupTurn': '轮次',
      'brainstorm.groupFree': '自由',
      'brainstorm.restore': '恢复上一版',
      'brainstorm.restoring': '恢复中…',
      'brainstorm.restoreHint': '撤销最近一次图谱变更',
      'brainstorm.clearFocus': '退出聚焦',
      'brainstorm.close': '关闭',
      'brainstorm.kind.idea': '想法',
      'brainstorm.kind.decision': '决策',
      'brainstorm.kind.requirement': '需求',
      'brainstorm.kind.constraint': '约束',
      'brainstorm.kind.question': '问题',
      'brainstorm.kind.out-of-scope': '范围外',
      'brainstorm.status.open': '待定',
      'brainstorm.status.decided': '已定',
      'brainstorm.status.parked': '搁置',
      'brainstorm.status.rejected': '否决',
      'brainstorm.priority.now': '现在',
      'brainstorm.priority.next': '下一步',
      'brainstorm.priority.later': '以后',
      'architect.tabLinear': 'Linear',
      'architect.tabGit': 'Git',
      'linear.connectHint': 'Architect 侧栏围绕一个 Linear 项目规划。连接个人 API Key 后即可选择或新建项目。',
      'linear.step1': '打开 Linear → Settings → Security and access → Personal API keys。',
      'linear.step2': '创建 Key 后粘贴到下方。它保存在 DSH 凭据库，不会写入对话。',
      'linear.openSettings': '打开 Linear API 设置',
      'linear.keyHint': '粘贴个人 Linear API Key（lin_api_...）。',
      'linear.chooseTeam': '选择 Linear 团队',
      'linear.chooseTeamHint': 'Architect 在该团队中规划和创建 Issue。',
      'linear.project': 'Linear 项目',
      'linear.searchProjects': '搜索项目',
      'linear.noProjects': '此团队暂时没有可见项目。',
      'linear.use': '选择',
      'linear.newProject': '新建项目',
      'linear.projectName': '项目名称',
      'linear.projectDescription': '项目描述（可选）',
      'linear.create': '创建项目',
      'linear.noTeam': '无团队',
      'linear.locked': '已锁定',
      'linear.unlocked': '未锁定',
      'linear.lockedHint': '新建 Issue 与侧栏都锁定在此项目。解锁后可切换。',
      'linear.unlock': '解锁',
      'linear.changeProject': '更换项目',
      'linear.open': '在 Linear 中打开',
      'linear.issues': 'Issue',
      'linear.noIssues': '此项目还没有 Issue。',
      'github.ghReady': 'gh CLI 已连接',
      'github.ghLoggedOut': '已安装 gh，未登录',
      'github.ghMissing': '未检测到 gh CLI',
      'github.recommend': '推荐用 GitHub CLI 登录：它同时配置 git push/pull 和这个侧栏。',
      'github.step1': '安装一次 GitHub CLI（winget install GitHub.cli）。',
      'github.step2': '在终端里用浏览器登录。',
      'github.step3': '回到这里重新检测；刚安装完请先重启 DSH（运行中的进程不会更新 PATH），git 会复用同一个登录。',
      'github.ghNotSignedIn': '已找到 GitHub CLI，但还没有登录。先在终端执行 gh auth login，再点检测。',
      'github.ghStillMissing': '当前 DSH 进程找不到 gh。如果刚安装，请先重启 DSH（进程 PATH 不会热更新），再点检测。',
      'github.detect': '检测登录状态',
      'github.detecting': '检测中…',
      'github.installGh': '获取 GitHub CLI',
      'github.manual': '改用个人访问令牌',
      'github.manualHint': '仅在无法使用 CLI 时需要。链接已预填仓库权限范围。',
      'github.createToken': '创建令牌',
      'github.tokenHint': '粘贴个人访问令牌（ghp_... 或 github_pat_...）。',
      'github.source.gh': 'GitHub CLI · {account}',
      'github.source.store': '已保存令牌',
      'github.source.env': '环境变量',
      'github.source.git': 'Git 凭据存储',
      'github.override': '替换或移除凭据',
      'github.overrideHint': '已保存令牌或环境变量优先于 GitHub CLI。',
      'github.notFound': '还没有检测到 GitHub 登录。完成 gh auth login 后再检测。',
      'github.connectedNoRepo': '已登录，但此处没有仓库',
      'github.noRepoBody': 'GitHub 已连接，但当前工作目录不是 Git 仓库，没有可读取的 origin 远程。',
      'github.noRemoteBody': '这个仓库没有 origin 远程，无法确定对应的 GitHub 仓库。',
      'github.notGithubBody': 'origin 远程不是 github.com 地址，无法读取仓库与 PR 信息。',
      'github.repoReady': '仓库已初始化。',
      'github.stillWorks': 'Git 标签页仍会显示本地分支与提交。',
      'git.init': '初始化 Git 仓库',
      'git.initializing': '正在初始化…',
      'git.setRemote': '设置 origin',
      'git.remoteUrl': 'GitHub 仓库地址',
      'brainstorm.nearTurn': '第 {wanted} 轮尚未加载，已跳到第 {turn} 轮。',
    }

    /* ---------------------------------------------------------------- */
    /* Plugin entry                                                      */
    /* ---------------------------------------------------------------- */

    // `remote` carries the Host RPC the new-session screen needs to stage an agent
    // preset on a blank Session. Only the parent is declared: the sub-service is
    // read through `ctx.get` (see resolvePresetRpc) so a profile that does not
    // offer it still loads this plugin instead of blocking activation.
    const inject = ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace', 'remote']

    function apply(ctx) {
      const t = ctx.locale.bind(NS)

      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'ai-dev-workflow: dictionaries')

      ctx.effect(() => {
        const style = document.createElement('style')
        style.dataset.plugin = PANEL_ID
        style.textContent = CSS + CSS_EXTRA
        document.head.appendChild(style)
        return () => style.remove()
      }, 'ai-dev-workflow: styles')

      // Follow the conversation that is on screen and wash it — plus the right
      // panel — with that agent's colour. The conversation region carries the
      // session it shows, so reconciling against it is more reliable than
      // guessing which mounted badge is on screen. A short interval (rather than
      // a DOM observer) makes the update independent of which mutation fires
      // when a session is opened, closed or swapped.
      ctx.effect(() => {
        if (typeof document === 'undefined' || typeof window === 'undefined') return undefined
        const tint = createRoleTint({
          document,
          request: (sessionId) => getJson(`/session?sessionId=${encodeURIComponent(sessionId)}`),
          // The pickers that show a role (banner, badge, panel) read the shared
          // polls; when the Host switches an agent in place, refresh them at once
          // instead of waiting for the next interval.
          onRoleChange: (sessionId) => {
            refreshPoll(`session:${sessionId}`)
            refreshPoll(`panel:${sessionId}`)
          },
        })
        window.__adwTint = tint
        const sync = () => {
          void tint.sync()
        }
        sync()
        const timer = window.setInterval(sync, 400)
        document.addEventListener('visibilitychange', sync)
        window.addEventListener('focus', sync)
        return () => {
          window.clearInterval(timer)
          document.removeEventListener('visibilitychange', sync)
          window.removeEventListener('focus', sync)
          tint.dispose()
          try {
            delete window.__adwTint
          } catch {
            /* ignore */
          }
        }
      }, 'ai-dev-workflow: role tint')

      const openPanel = () => {
        try {
          ctx.sidebarRight.openTab(PANEL_KIND, { revealIfOpened: true })
        } catch {
          /* The right sidebar needs a session; the header button is only there with one. */
        }
      }

      const prepareRole = (sessionId, role) => postJson('/role/prepare', { sessionId, role })
      const prepareBuilder = (sessionId, issueId) => postJson('/builder/prepare', { sessionId, issueId })

      /**
       * Read the Host RPC that switches a blank session's preset — the same call
       * the agent-preset chip beside the workspace picker makes.
       *
       * `ctx.get` reaches a service without declaring it, which matters twice:
       * property access on an undeclared service throws, and declaring a service
       * this profile does not provide would keep the whole plugin from activating.
       * Returns null when unavailable so callers fall back to creating a session.
       */
      const resolvePresetRpc = () => {
        try {
          const service = typeof ctx.get === 'function' ? ctx.get('remote.agentPresets') : undefined
          if (service && typeof service.select === 'function') return service
        } catch {
          /* not registered in this realm */
        }
        try {
          const service = ctx.remote && ctx.remote.agentPresets
          if (service && typeof service.select === 'function') return service
        } catch {
          /* undeclared service */
        }
        return null
      }

      const selectAgentPreset = async (sessionId, role) => {
        if (!sessionId) return false
        const presets = resolvePresetRpc()
        if (!presets) return false
        try {
          const result = await presets.select(sessionId, role)
          return Boolean(result) && result.value === role
        } catch {
          return false
        }
      }

      /**
       * Decide what "start this agent" means for the current conversation: switch
       * the blank session in place, reopen an existing one, or create a session.
       * Split from ctx so every branch is testable.
       */
      const startWorkflowRole = async (options) => {
        const { sessionId, role } = options
        if (role === 'builder') {
          options.createSession('builder')
          return 'created'
        }
        if (await options.selectPreset(sessionId, role)) return 'selected'
        const prepared = await options.prepare(sessionId, role)
        if (prepared && prepared.sessionId && prepared.sessionId !== sessionId) {
          options.openSession(prepared.sessionId)
          return 'opened'
        }
        if (prepared && prepared.create) {
          options.createSession(role)
          return 'created'
        }
        return 'unchanged'
      }

      const startRole = (sessionId, role) => startWorkflowRole({
        sessionId,
        role,
        selectPreset: (id, wanted) => selectAgentPreset(id, wanted),
        prepare: (id, wanted) => prepareRole(id, wanted),
        openSession: (id) => ctx.uiWorkspace.openSession(id),
        createSession: (wanted) => ctx.uiWorkspace.startSession(undefined, { agentPreset: wanted }),
      })
      window.__adwStartWorkflowRole = startWorkflowRole
      // Test seam: the graph layout and the tint state machine are pure enough to
      // drive directly, and neither is reachable through a slot.
      window.__adwTest = { createRoleTint, computeLabels, computeRelationLayout, measureLabelWidth, lodForScale, groupAnchors }
      const saveCredential = (provider, token) => postJson('/credentials', { provider, token })
      const clearCredential = async (provider) => {
        const response = await fetch(`${API}/credentials?provider=${encodeURIComponent(provider)}`, { method: 'DELETE' })
        if (!response.ok) {
          let body = null
          try {
            body = await response.json()
          } catch {
            body = null
          }
          throw new Error(body?.error?.message || `HTTP ${response.status}`)
        }
      }

      // Adapters exposed to the components without threading services through
      // every registration. The functions close over the live services.
      window.__adwOpenSession = (sessionId) => {
        try {
          ctx.uiWorkspace.openSession(sessionId)
        } catch {
          /* ignore */
        }
      }
      window.__adwStartSession = (preset) => {
        try {
          ctx.uiWorkspace.startSession(undefined, { agentPreset: preset })
        } catch {
          /* ignore */
        }
      }

      ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
        name: 'conversation.session.header.actions',
        id: 'ai-dev-workflow-role',
        order: 4,
        locale: NS,
        inject: () => ({ openPanel, prepareRole, prepareBuilder }),
      }, RoleBadge))

      ctx.slots.inject('conversation.hero.options', () => ctx.slots.register({
        name: 'conversation.hero.options',
        id: 'ai-dev-workflow-launcher',
        order: 5,
        locale: NS,
        inject: () => ({ startRole }),
      }, HeroLauncher))

      ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'ai-dev-workflow-issue-banner',
        order: 5,
        locale: NS,
        inject: () => ({ openPanel }),
      }, BuilderBanner))

      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: PANEL_ID,
        kind: PANEL_KIND,
        priority: 'extension',
        title: () => t('panel.title'),
        guide: [{
          id: 'workflow',
          order: 4,
          title: () => t('panel.title'),
          description: () => t('menu.openPanelHint'),
          icon: WorkflowIcon,
        }],
      }), 'ai-dev-workflow: tab type')

      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ saveCredential, clearCredential }),
      }, PanelBody)), 'ai-dev-workflow: panel body')

      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab.title',
        key: PANEL_ID,
        locale: NS,
      }, PanelTitle)), 'ai-dev-workflow: panel title')
    }

    return { inject, apply }
  },
})
