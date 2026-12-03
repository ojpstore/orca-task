// API 호출은 worker에서만: 패널은 네트워크를 못 쓴다.
import type { OrcaWorkerApi } from 'orca/worker'
import type { Issue, Project, Status } from './protocol'
import { IMAGE_DIR, activeTerminalId, imagesToFiles, listTerminals, terminalInput, typeAndRun } from './terminal'

export const DEFAULT_API_URL = 'http://localhost:3000/api'
export const API_KEY = 'apiKey'

async function api<T>(orca: OrcaWorkerApi, path: string, init?: { method: string; body: unknown }): Promise<T> {
  const base = String((await orca.settings.get('apiUrl')) || DEFAULT_API_URL).replace(/\/+$/, '')
  const key = await orca.secrets.get(API_KEY)
  if (!key) throw Object.assign(new Error('API 키가 등록되지 않았습니다.'), { code: 'no_api_key' })
  const res = await fetch(`${base}/v1${path}`, {
    method: init?.method,
    body: init && JSON.stringify(init.body),
    headers: { 'X-Redmine-API-Key': key, Accept: 'application/json', 'Content-Type': 'application/json' }
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const msg = body?.errors?.join(', ') || `HTTP ${res.status}`
    throw Object.assign(new Error(msg), { code: res.status === 401 ? 'unauthorized' : 'http_error' })
  }
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

export default function activate(orca: OrcaWorkerApi): void {
  // ponytail: 프로젝트/일감 모두 limit=100 한 페이지만. 더 필요하면 offset 페이징 추가.
  orca.panels.handle('projects.list', async () =>
    (await api<{ projects: Project[] }>(orca, '/projects?limit=100')).projects
  )
  orca.panels.handle('statuses.list', async () =>
    (await api<{ issue_statuses: Status[] }>(orca, '/enumerations')).issue_statuses
  )
  orca.panels.handle('issues.update', async ({ id, issue }) => {
    await api(orca, `/issues/${id}`, { method: 'PUT', body: { issue } })
    return null
  })
  orca.panels.handle('terminal.apply', async ({ issueId, run }) => {
    const issue = (await api<{ issue: Issue }>(orca, `/issues/${issueId}?include=images`)).issue
    const text = imagesToFiles(issue.description ?? '', IMAGE_DIR, `issue-${issueId}`)
    const context = await orca.host.call('workspace.readContext')
    if (!context) return { error: '열린 워크스페이스가 없습니다.' }
    const { terminals, visualLayouts } = await listTerminals()
    const terminalId = activeTerminalId(visualLayouts, new Set(context.terminals.map((t) => t.id)))
    if (!terminalId) return { error: '활성 탭이 터미널이 아닙니다.' }
    const target = terminals.find((t) => t.handle === terminalId)
    const { input, flattened } = terminalInput(text, Boolean(target?.agentIdentity))
    const send = async (t: string) =>
      (await orca.host.call('terminal.sendText', { terminalId, text: t, enter: false })).accepted
    if (!(await typeAndRun(send, input, run && !flattened))) return { error: '터미널이 입력을 받지 않았습니다.' }
    return { title: String(target?.title ?? '터미널'), flattened }
  })
  // 상세 표시용: 본문 이미지가 data URI(base64)로 바뀐 설명. 터미널로 보낼 땐 쓰지 않는다(원문 사용).
  orca.panels.handle('issues.get', async ({ id }) =>
    (await api<{ issue: Issue }>(orca, `/issues/${id}?include=images`)).issue
  )
  orca.panels.handle('issues.list', async ({ projectId, status = 'open' }) => {
    const q = new URLSearchParams({ project_id: projectId, status_id: status, sort: 'created_on:desc', limit: '100' })
    return (await api<{ issues: Issue[] }>(orca, `/issues?${q}`)).issues
  })
}
