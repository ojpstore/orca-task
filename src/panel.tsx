import {
  atom,
  Box,
  Button,
  Badge,
  Callout,
  Card,
  EmptyState,
  Grid,
  Heading,
  IconButton,
  Input,
  KeyValue,
  Link,
  Markdown,
  plugin,
  read,
  RelativeTime,
  Row,
  secrets,
  Select,
  Separator,
  Skeleton,
  set,
  settings,
  Slider,
  Spinner,
  Stack,
  Tab,
  Tabs,
  Text,
  update,
  type PanelContext
} from 'orca'
import type { Issue, IssueEdit, Project, Status } from './protocol'

const DEFAULT_API_URL = 'http://localhost:3000/api'

/** null: 아직 확인 전, true: 키 등록됨, false: 초기 설정 필요. */
const configured = atom<boolean | null>(null)
const editing = atom(false)
const urlDraft = atom('urlDraft', DEFAULT_API_URL)
const keyDraft = atom('keyDraft', '')

const projects = atom<Project[]>([])
const projectId = atom('projectId', '', { persist: 'plugin' })
const issues = atom<Issue[] | null>(null)
type IssueTab = 'open' | 'closed'
const tab = atom<IssueTab>('issueTab', 'open', { persist: 'plugin' })
const statuses = atom<Status[]>([])
/** 상세를 띄운 일감(행 더블클릭). */
const detailId = atom<string | null>(null)
/** 상세에서 편집 중인 값. 저장 버튼을 눌러야 서버에 반영. */
type Draft = { status: string; start_date: string; due_date: string; done_ratio: number }
const draft = atom<Draft | null>(null)
const saved = atom(false)
/** 적용/실행 결과. */
const sent = atom<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)
/** 목록 필터: 제목 또는 #번호. */
const filter = atom('')
const loading = atom(false)
const error = atom<string | null>(null)

async function run(task: () => Promise<void>): Promise<void> {
  set(loading, true)
  set(error, null)
  try {
    await task()
  } catch (e) {
    set(error, e instanceof Error ? e.message : String(e))
  } finally {
    set(loading, false)
  }
}

const loadIssues = (id: string) =>
  run(async () => {
    set(issues, null)
    set(detailId, null)
    if (id) set(issues, await plugin.request('issues.list', { projectId: id, status: read(tab) }))
  })

const loadProjects = () =>
  run(async () => {
    const [list, sts] = await Promise.all([
      plugin.request('projects.list'),
      plugin.request('statuses.list')
    ])
    set(projects, list)
    set(statuses, sts)
    const current = read(projectId)
    if (current && list.some((p) => String(p.id) === current)) await loadIssues(current)
  })

async function save(): Promise<void> {
  const key = read(keyDraft).trim()
  if (!key) return set(error, 'API 키를 입력하세요.')
  await settings.set('apiUrl', read(urlDraft).trim() || DEFAULT_API_URL)
  await secrets.set('apiKey', key)
  set(keyDraft, '')
  set(configured, true)
  set(editing, false)
  await loadProjects()
}

function selectTab(value: string): void {
  set(tab, value as IssueTab)
  void loadIssues(read(projectId))
}

function selectProject(id: string): void {
  set(projectId, id)
  void loadIssues(id)
}

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : '-')

const toDraft = (i: Issue): Draft => ({
  status: i.status ?? '',
  start_date: i.start_date ?? '',
  due_date: i.due_date ?? '',
  done_ratio: i.done_ratio ?? 0
})

function openDetail(key: string): void {
  const issue = read(issues)?.find((i) => String(i.id) === key)
  if (!issue) return
  set(error, null)
  set(saved, false)
  set(sent, null)
  set(draft, toDraft(issue))
  set(detailId, key)
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const badDate = (v: string) => v !== '' && !DATE.test(v)

/** 원본과 다른 필드만. 날짜를 비우면 null로 지운다. */
function changes(issue: Issue, d: Draft): IssueEdit {
  const o = toDraft(issue)
  const out: IssueEdit = {}
  if (d.status !== o.status) out.status = d.status
  if (d.start_date !== o.start_date) out.start_date = d.start_date || null
  if (d.due_date !== o.due_date) out.due_date = d.due_date || null
  if (d.done_ratio !== o.done_ratio) out.done_ratio = d.done_ratio
  return out
}

const saveIssue = (issue: Issue) =>
  run(async () => {
    const d = read(draft)!
    if (badDate(d.start_date) || badDate(d.due_date)) throw new Error('날짜는 YYYY-MM-DD 형식으로 입력하세요.')
    if (d.start_date && d.due_date && d.start_date > d.due_date)
      throw new Error('완료기한이 시작일보다 빠릅니다.')
    await plugin.request('issues.update', { id: issue.id, issue: changes(issue, d) })
    const list = await plugin.request('issues.list', { projectId: read(projectId), status: read(tab) })
    set(issues, list)
    const fresh = list.find((i) => i.id === issue.id)
    if (fresh) set(draft, toDraft(fresh))
    else set(detailId, null) // 열림↔완료가 바뀌어 이 탭에서 빠짐
    set(saved, true)
  })

const edit = (patch: Partial<Draft>) => {
  set(saved, false)
  update(draft, (d) => (d ? { ...d, ...patch } : d))
}

const statusName = (id?: string) => read(statuses).find((s) => s.id === id)?.name ?? id ?? ''

/** 설명을 활성 터미널에 입력(적용) 또는 입력 후 Enter(실행). orca_sticky_notes 와 같은 동작. */
async function sendToTerminal(issue: Issue, run: boolean): Promise<void> {
  set(sent, null)
  try {
    const res = await plugin.request('terminal.apply', { text: issue.description ?? '', run })
    if ('error' in res) return set(sent, { tone: 'danger', text: res.error })
    set(
      sent,
      res.flattened && run
        ? { tone: 'warning', text: `여러 줄이라 '${res.title}'에 한 줄로 합쳐 입력만 했습니다. 확인 후 Enter를 누르세요.` }
        : { tone: 'success', text: `'${res.title}'에 ${run ? '실행' : '입력'}했습니다.` }
    )
  } catch (e) {
    set(sent, { tone: 'danger', text: e instanceof Error ? e.message : String(e) })
  }
}

function SentBox() {
  const s = read(sent)
  return s ? <Callout tone={s.tone}>{s.text}</Callout> : null
}

const NO_WIDTH = 44

/** 목록 머리줄: 번호 / 제목 / 작업. */
function IssueHeader() {
  return (
    <Box direction="row" gap="sm" align="center" paddingX="sm">
      <Box width={NO_WIDTH} shrink={false}>
        <Text muted size="xs" weight="semibold">번호</Text>
      </Box>
      <Box grow>
        <Text muted size="xs" weight="semibold">제목</Text>
      </Box>
      <Text muted size="xs" weight="semibold">작업</Text>
    </Box>
  )
}

/** 패널은 서버 이미지를 못 불러온다(네트워크 없음, /files/N 은 로그인 세션 필요): 브라우저로 여는 링크로 바꾼다. */
export function imageLinks(md: string, origin: string): string {
  return md.replace(/!\[([^\]]*)\]\((\/files\/\d+)[^)]*\)/g, (_m, alt: string, path: string) => `[🖼 이미지${alt ? ` ${alt}` : ''} 열기](${origin}${path})`)
}

const origin = () => {
  try {
    return new URL(read(urlDraft)).origin
  } catch {
    return ''
  }
}

/** 목록 한 줄: 제목(누르면 상세, 길면 …), 상태·등록, 적용/실행. */
function IssueRow({ issue }: { issue: Issue }) {
  const noDesc = !issue.description
  return (
    <Box direction="row" gap="sm" align="center" padding="sm" border radius="md">
      <Box width={NO_WIDTH} shrink={false}>
        <Badge tone="accent">{`#${issue.id}`}</Badge>
      </Box>
      <Box grow shrink minWidth={0}>
        <Stack gap="none">
          <Text truncate weight="medium">
            <Link onPress={() => openDetail(String(issue.id))}>{issue.subject}</Link>
          </Text>
          <Text muted size="xs">
            {`${statusName(issue.status)} · `}
            <RelativeTime at={Date.parse(issue.created_on)} format="short" muted />
          </Text>
        </Stack>
      </Box>
      <Button size="xs" variant="outline" disabled={noDesc} tooltip={noDesc ? '설명 없음' : '설명을 터미널에 입력'} onPress={() => sendToTerminal(issue, false)}>
        적용
      </Button>
      <Button size="xs" variant="outline" disabled={noDesc} tooltip={noDesc ? '설명 없음' : '설명을 입력하고 Enter'} onPress={() => sendToTerminal(issue, true)}>
        실행
      </Button>
    </Box>
  )
}

// ponytail: components 패널엔 모달이 없어 상세가 패널 전체를 덮는다. 진짜 오버레이는 HTML 패널로 바꿔야 함.
function IssueDetail({ issue }: { issue: Issue }) {
  const d = read(draft) ?? toDraft(issue)
  const dirty = Object.keys(changes(issue, d)).length > 0
  const busy = read(loading)
  return (
    <Stack gap="md">
      <Row justify="between" align="start">
        <Stack gap="xs">
          <Row gap="xs" wrap>
            <Badge tone="accent">{`#${issue.id}`}</Badge>
            {issue.tracker ? <Badge>{issue.tracker}</Badge> : null}
            {issue.priority ? <Badge>{issue.priority}</Badge> : null}
            <Badge tone="success">{statusName(issue.status)}</Badge>
          </Row>
          <Heading level={2}>{issue.subject}</Heading>
        </Stack>
        <IconButton icon="close" label="닫기" variant="ghost" onPress={() => set(detailId, null)} />
      </Row>

      <Card title="편집">
        <Stack gap="md">
          <Grid columns={2} gap="md">
            <Select
              label="상태"
              value={d.status}
              options={read(statuses).map((s) => ({ value: s.id, label: s.name }))}
              onChange={(v) => edit({ status: v })}
            />
            <Slider
              label="진행률 (%)"
              min={0}
              max={100}
              step={10}
              showValue
              value={d.done_ratio}
              onChange={(v) => edit({ done_ratio: v })}
            />
            <Input
              label="시작일"
              placeholder="YYYY-MM-DD"
              maxLength={10}
              value={d.start_date}
              invalid={badDate(d.start_date)}
              onChange={(v) => edit({ start_date: v.trim() })}
            />
            <Input
              label="완료기한"
              placeholder="YYYY-MM-DD"
              maxLength={10}
              value={d.due_date}
              invalid={badDate(d.due_date)}
              onChange={(v) => edit({ due_date: v.trim() })}
            />
          </Grid>
          <ErrorBox />
          {read(saved) && !dirty ? <Callout tone="success">저장했습니다.</Callout> : null}
          <Separator />
          <Row justify="end" gap="xs">
            <Button variant="ghost" disabled={!dirty || busy} onPress={() => set(draft, toDraft(issue))}>
              되돌리기
            </Button>
            <Button tone="accent" icon="check" disabled={!dirty || busy} onPress={() => saveIssue(issue)}>
              저장
            </Button>
          </Row>
        </Stack>
      </Card>

      <Card title="정보">
        <KeyValue
          items={[
            { label: '담당자', value: issue.assigned_to?.name ?? '-' },
            { label: '작성자', value: issue.author?.name ?? '-' },
            { label: '등록', value: fmt(issue.created_on) },
            { label: '수정', value: fmt(issue.updated_on) }
          ]}
        />
      </Card>

      <Card title="설명">
        <Stack gap="sm">
          <Row justify="end" gap="xs">
            <Button size="sm" variant="outline" disabled={!issue.description} onPress={() => sendToTerminal(issue, false)}>
              적용
            </Button>
            <Button size="sm" tone="accent" icon="play" disabled={!issue.description} onPress={() => sendToTerminal(issue, true)}>
              실행
            </Button>
          </Row>
          <SentBox />
          <Markdown content={issue.description ? imageLinks(issue.description, origin()) : '_설명 없음_'} />
        </Stack>
      </Card>
    </Stack>
  )
}

export function setup(_ctx: PanelContext): void {
  void (async () => {
    set(urlDraft, String((await settings.get('apiUrl')) || DEFAULT_API_URL))
    const has = Boolean(await secrets.get('apiKey'))
    set(configured, has)
    if (has) await loadProjects()
  })()
}

function ErrorBox() {
  const message = read(error)
  return message ? <Callout tone="danger" title="오류">{message}</Callout> : null
}

function SetupForm() {
  return (
    <Stack gap="md">
      <Input label="API 주소" value={read(urlDraft)} onChange={(v) => set(urlDraft, v)} />
      <Input
        label="API 키"
        type="password"
        placeholder="X-Redmine-API-Key"
        value={read(keyDraft)}
        onChange={(v) => set(keyDraft, v)}
        onSubmit={save}
      />
      <Row gap="xs">
        <Button onPress={save}>저장</Button>
        {read(configured) ? (
          <Button variant="ghost" onPress={() => set(editing, false)}>
            취소
          </Button>
        ) : null}
      </Row>
      <ErrorBox />
    </Stack>
  )
}

export default function Panel() {
  const ok = read(configured)
  if (ok === null) return <Spinner label="불러오는 중" />
  if (!ok || read(editing)) return <SetupForm />

  const list = read(issues)
  const detail = list?.find((i) => String(i.id) === read(detailId))
  if (detail) return <IssueDetail issue={detail} />
  const q = read(filter).trim().toLowerCase()
  const shown = (list ?? []).filter(
    (i) => !q || i.subject.toLowerCase().includes(q) || `#${i.id}`.includes(q) || String(i.id) === q
  )
  const empty = !read(projectId) ? '프로젝트를 선택하세요.' : q ? '필터와 맞는 일감이 없습니다.' : '일감이 없습니다.'
  const issueList = read(loading) && !list ? (
    <Skeleton lines={3} label="일감 불러오는 중" />
  ) : shown.length === 0 ? (
    <EmptyState title={empty} icon="file-text" />
  ) : (
    <Stack gap="xs">
      <IssueHeader />
      {shown.map((i) => (
        <IssueRow issue={i} />
      ))}
    </Stack>
  )
  return (
    <Stack gap="md">
      <Row gap="xs" align="end">
        <Box width={194}>
          <Select
            label="프로젝트"
            labelHidden
            placeholder="프로젝트 선택"
            value={read(projectId)}
            options={read(projects).map((p) => ({ value: String(p.id), label: p.name }))}
            onChange={selectProject}
          />
        </Box>
        <IconButton icon="refresh" label="새로고침" onPress={loadProjects} />
        <IconButton icon="settings" label="설정" onPress={() => set(editing, true)} />
      </Row>
      <ErrorBox />
      <Input
        label="필터"
        labelHidden
        type="search"
        placeholder="제목 또는 #번호로 필터"
        value={read(filter)}
        onChange={(v) => set(filter, v)}
      />
      <SentBox />
      <Tabs label="일감 구분" value={read(tab)} onChange={selectTab}>
        <Tab value="open" label="진행 중">
          {read(tab) === 'open' ? issueList : null}
        </Tab>
        <Tab value="closed" label="완료">
          {read(tab) === 'closed' ? issueList : null}
        </Tab>
      </Tabs>
    </Stack>
  )
}
