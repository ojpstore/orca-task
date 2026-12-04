// 일감 패널. 네트워크·터미널은 worker(src/worker.ts)가 하고, 여기선 orca.plugin.request 로 부른다.
import {
  DEFAULT_API_URL,
  changes,
  escapeHtml,
  filterIssues,
  progressFirst,
  relativeTime,
  renderMarkdown,
  statusForRatio,
  toDraft,
  validateDraft
} from './logic.js'

const $ = (id) => document.getElementById(id)
const show = (el, on = true) => (el.hidden = !on)
const message = (e) => (e instanceof Error ? e.message : String(e))
const request = (name, input) => orca.plugin.request(name, input)

const state = {
  configured: false,
  apiUrl: DEFAULT_API_URL,
  projects: [],
  statuses: [],
  projectId: '',
  tab: 'open',
  issues: null, // null: 아직 안 불러옴
  loading: false,
  detail: null // { issue, draft }
}

const origin = () => {
  try {
    return new URL(state.apiUrl).origin
  } catch {
    return ''
  }
}
const statusName = (id) => state.statuses.find((s) => s.id === id)?.name ?? id ?? ''
const isClosed = (id) => !!state.statuses.find((s) => s.id === id)?.is_closed
/** 적용/실행 막는 이유. 없으면 '' */
const sendBlock = (i) => (isClosed(i.status) ? '완료된 일감' : i.description ? '' : '설명 없음')

function setCallout(el, notice) {
  clearTimeout(el.hideTimer)
  show(el, Boolean(notice))
  if (!notice) return
  const tone = notice.tone ?? 'danger'
  el.classList.remove('danger', 'warning')
  el.classList.add(tone)
  el.textContent = notice.text
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'callout-close'
  close.textContent = '×'
  close.title = '닫기'
  close.setAttribute('aria-label', '닫기')
  close.onclick = () => setCallout(el, null)
  el.prepend(close)
  if (tone === 'danger') el.hideTimer = setTimeout(() => show(el, false), 10_000)
}
const setError = (text) => setCallout($('error'), text && { tone: 'danger', text })

/* ---------- 초기 설정 ---------- */

function showSetup() {
  $('apiUrl').value = state.apiUrl
  $('apiKey').value = ''
  setCallout($('setupError'), null)
  show($('setupCancel'), state.configured)
  show($('setup'))
  show($('main'), false)
  $('apiKey').focus()
}

$('setup').addEventListener('submit', async (event) => {
  event.preventDefault()
  const key = $('apiKey').value.trim()
  if (!key) return setCallout($('setupError'), { text: 'API 키를 입력하세요.' })
  try {
    state.apiUrl = $('apiUrl').value.trim() || DEFAULT_API_URL
    await orca.settings.set('apiUrl', state.apiUrl)
    await orca.secrets.set('apiKey', key)
    state.configured = true
    showMain()
    await loadProjects()
  } catch (e) {
    setCallout($('setupError'), { text: message(e) })
  }
})
$('setupCancel').addEventListener('click', showMain)
$('openSetup').addEventListener('click', showSetup)

/* ---------- 목록 ---------- */

function showMain() {
  show($('setup'), false)
  show($('main'))
}

async function run(task) {
  state.loading = true
  setError(null)
  renderList()
  try {
    await task()
  } catch (e) {
    setError(message(e))
  } finally {
    state.loading = false
    renderList()
  }
}

const loadProjects = () =>
  run(async () => {
    const [projects, statuses] = await Promise.all([request('projects.list'), request('statuses.list')])
    state.projects = projects
    state.statuses = statuses
    renderProjects()
    if (projects.some((p) => String(p.id) === state.projectId)) await fetchIssues()
  })

async function fetchIssues() {
  state.issues = null
  if (state.projectId) state.issues = await request('issues.list', { projectId: state.projectId, status: state.tab })
}
const loadIssues = () => run(fetchIssues)

function renderProjects() {
  const select = $('project')
  select.innerHTML =
    `<option value="" disabled>프로젝트 선택</option>` +
    state.projects.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')
  select.value = state.projectId
}

$('project').addEventListener('change', (event) => {
  state.projectId = event.target.value
  void orca.storage.set('projectId', state.projectId)
  void loadIssues()
})
$('refresh').addEventListener('click', () => void loadProjects())
$('filter').addEventListener('input', renderList)

function renderTabs() {
  for (const tab of document.querySelectorAll('.tab')) tab.setAttribute('aria-selected', String(tab.dataset.tab === state.tab))
}
for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => {
    if (state.tab === tab.dataset.tab) return
    state.tab = tab.dataset.tab
    void orca.storage.set('issueTab', state.tab)
    renderTabs()
    void loadIssues()
  })
}

function renderList() {
  const list = $('list')
  if (!state.projectId) return (list.innerHTML = `<div class="empty">프로젝트를 선택하세요.</div>`)
  if (!state.issues) return (list.innerHTML = `<div class="empty">${state.loading ? '불러오는 중…' : ''}</div>`)
  const query = $('filter').value
  const shown = progressFirst(filterIssues(state.issues, query), statusName)
  if (!shown.length) {
    list.innerHTML = `<div class="empty">${query.trim() ? '필터와 맞는 일감이 없습니다.' : '일감이 없습니다.'}</div>`
    return
  }
  list.innerHTML = shown
    .map((i) => {
      const why = sendBlock(i)
      const off = why ? ` disabled title="${why}"` : ''
      return `<div class="cols row" data-id="${i.id}" title="클릭하면 상세">
        <span><span class="badge accent">#${i.id}</span></span>
        <div class="grow">
          <div class="title" title="${escapeHtml(i.subject)}">${escapeHtml(i.subject)}</div>
          <div class="muted xs">${escapeHtml(statusName(i.status))} · ${relativeTime(Date.parse(i.created_on))}</div>
        </div>
        <span class="actions">
          <button class="btn pill" data-act="apply"${off}>적용</button>
          <button class="btn pill" data-act="run"${off}>실행</button>
        </span>
      </div>`
    })
    .join('')
}

const issueOf = (el) => state.issues?.find((i) => String(i.id) === el?.closest('.row')?.dataset.id)

$('list').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  const issue = issueOf(event.target)
  if (!issue) return
  if (button?.dataset.act) void sendToTerminal(issue, button.dataset.act === 'run', $('notice'))
  else if (!button) void openDetail(issue)
})

/* ---------- 적용 / 실행 ---------- */

/** 설명(이미지는 임시 파일 경로로)을 활성 터미널에 입력(적용) 또는 입력 후 Enter(실행). 성공은 조용히. */
async function sendToTerminal(issue, runIt, noticeEl) {
  setCallout(noticeEl, null)
  try {
    const res = await request('terminal.apply', { issueId: issue.id, run: runIt })
    if (res.error) return setCallout(noticeEl, { tone: 'danger', text: res.error })
    if (res.flattened && runIt) {
      setCallout(noticeEl, {
        tone: 'warning',
        text: `여러 줄이라 '${res.title}'에 한 줄로 합쳐 입력만 했습니다. 확인 후 Enter를 누르세요.`
      })
    }
  } catch (e) {
    setCallout(noticeEl, { tone: 'danger', text: message(e) })
  }
}

/* ---------- 상세 모달 ---------- */

async function openDetail(issue) {
  state.detail = { issue, draft: toDraft(issue) }
  $('dStatus').innerHTML = state.statuses
    .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`)
    .join('')
  fillDraft()
  setCallout($('dError'), null)
  setCallout($('dNotice'), null)
  show($('dSaved'), false)
  renderDetail()
  show($('backdrop'))
  $('dClose').focus()
  await loadDescription(issue)
}

/** 이미지가 data URI로 바뀐 설명을 따로 받아 그린다. 실패하면 원문(이미지는 링크). */
async function loadDescription(issue) {
  const desc = $('dDesc')
  desc.innerHTML = issue.description ? `<p class="muted">설명 불러오는 중…</p>` : `<p class="muted">설명 없음</p>`
  if (!issue.description) return
  let text = issue.description
  try {
    text = (await request('issues.get', { id: issue.id })).description ?? text
  } catch {
    // 이미지가 커서 응답 한도(1 MiB)를 넘는 등: 원문으로.
  }
  if (state.detail?.issue.id === issue.id) desc.innerHTML = renderMarkdown(text, origin())
}

function fillDraft() {
  const d = state.detail.draft
  $('dStatus').value = d.status
  $('dRatio').value = String(d.done_ratio)
  $('dStart').value = d.start_date
  $('dDue').value = d.due_date
}

function renderDetail() {
  const { issue, draft } = state.detail
  const badge = (text, cls = '') => (text ? `<span class="badge ${cls}">${escapeHtml(text)}</span>` : '')
  $('dBadges').innerHTML =
    badge(`#${issue.id}`, 'accent') + badge(issue.tracker) + badge(issue.priority) + badge(statusName(issue.status))
  $('dTitle').textContent = issue.subject
  $('dRatioText').textContent = `${draft.done_ratio}%`
  const fmt = (iso) => (iso ? new Date(iso).toLocaleString() : '-')
  $('dInfo').innerHTML = [
    ['담당자', issue.assigned_to?.name ?? '-'],
    ['작성자', issue.author?.name ?? '-'],
    ['등록', fmt(issue.created_on)],
    ['수정', fmt(issue.updated_on)]
  ]
    .map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v)}</dd>`)
    .join('')
  const dirty = Object.keys(changes(issue, draft)).length > 0
  $('dSave').disabled = !dirty || state.loading
  $('dRevert').disabled = !dirty || state.loading
  $('dApply').disabled = $('dRun').disabled = !!sendBlock(issue)
}

function closeDetail() {
  state.detail = null
  show($('backdrop'), false)
}

const edit = (patch) => {
  Object.assign(state.detail.draft, patch)
  show($('dSaved'), false)
  setCallout($('dError'), null)
  renderDetail()
}
$('dStatus').addEventListener('change', (e) => edit({ status: e.target.value }))
$('dRatio').addEventListener('input', (e) => {
  const done_ratio = Number(e.target.value)
  const status = statusForRatio(done_ratio, state.statuses) ?? state.detail.draft.status
  edit({ done_ratio, status })
  $('dStatus').value = status
})
$('dStart').addEventListener('change', (e) => edit({ start_date: e.target.value }))
$('dDue').addEventListener('change', (e) => edit({ due_date: e.target.value }))
$('dRevert').addEventListener('click', () => {
  state.detail.draft = toDraft(state.detail.issue)
  fillDraft()
  renderDetail()
})
$('dSave').addEventListener('click', async () => {
  const { issue, draft } = state.detail
  const invalid = validateDraft(draft)
  if (invalid) return setCallout($('dError'), { text: invalid })
  state.loading = true
  renderDetail()
  try {
    await request('issues.update', { id: issue.id, issue: changes(issue, draft) })
    await fetchIssues()
    renderList()
    const fresh = state.issues?.find((i) => i.id === issue.id)
    if (!fresh) return closeDetail() // 진행 중 ↔ 완료가 바뀌어 이 탭에서 빠짐
    state.detail = { issue: fresh, draft: toDraft(fresh) }
    fillDraft()
    show($('dSaved'))
  } catch (e) {
    setCallout($('dError'), { text: message(e) })
  } finally {
    state.loading = false
    if (state.detail) renderDetail()
  }
})
$('dApply').addEventListener('click', () => sendToTerminal(state.detail.issue, false, $('dNotice')))
$('dRun').addEventListener('click', () => sendToTerminal(state.detail.issue, true, $('dNotice')))
$('dClose').addEventListener('click', closeDetail)
// 패널 프레임은 새 창을 못 띄운다: 설명 속 링크는 Orca가 기본 브라우저로 연다(클릭이 사용자 동작).
$('dDesc').addEventListener('click', (e) => {
  const link = e.target.closest('a[href]')
  if (!link) return
  e.preventDefault()
  if (!orca.shell) return void window.open(link.href, '_blank')
  orca.shell.openExternal(link.href).catch((err) => setCallout($('dNotice'), { text: message(err) }))
})
$('backdrop').addEventListener('click', (e) => e.target === $('backdrop') && closeDetail())
document.addEventListener('keydown', (e) => e.key === 'Escape' && state.detail && closeDetail())

/* ---------- 시작 ---------- */

async function boot() {
  try {
    state.apiUrl = String((await orca.settings.get('apiUrl')) || DEFAULT_API_URL)
    state.projectId = String((await orca.storage.get('projectId')) ?? '')
    state.tab = (await orca.storage.get('issueTab')) === 'closed' ? 'closed' : 'open'
    state.configured = Boolean(await orca.secrets.get('apiKey'))
  } catch (e) {
    setError(message(e))
  }
  show($('booting'), false)
  renderTabs()
  if (!state.configured) return showSetup()
  showMain()
  await loadProjects()
}
void boot()
