// panel <-> worker 계약. src/panel.tsx, src/worker.ts 둘 다 읽는다.
export {}

export type Project = { id: number; name: string; identifier?: string }
export type Status = { id: string; name: string; is_closed: boolean }
export type IssueEdit = {
  status?: string
  start_date?: string | null
  due_date?: string | null
  done_ratio?: number
}
export type Issue = {
  id: number
  subject: string
  /** 상태 키, 예: NEW. 이름은 statuses.list 에서. */
  status?: string
  tracker?: string
  priority?: string
  description?: string
  author?: { name: string }
  assigned_to?: { name: string } | null
  start_date?: string | null
  due_date?: string | null
  done_ratio?: number
  created_on: string
  updated_on?: string
}

declare module 'orca' {
  interface PluginRequests {
    'projects.list': { output: Project[] }
    /** 최신 등록순(created_on desc), 최대 100건. status 기본 open. */
    'issues.list': { input: { projectId: string; status?: 'open' | 'closed' }; output: Issue[] }
    'statuses.list': { output: Status[] }
    /** 상세: 설명 속 이미지가 data URI로 바뀌어 온다. */
    'issues.get': { input: { id: number }; output: Issue }
    /** 저장 시 바뀐 필드만 PUT. 날짜를 지우면 null. */
    'issues.update': { input: { id: number; issue: IssueEdit }; output: null }
    /** 활성 터미널에 text 입력. run 이면 Enter까지. 셸에 여러 줄이면 한 줄로 합치고 실행은 안 함(flattened). */
    'terminal.apply': {
      /** issueId: 그 일감 설명을 보낸다. 본문 이미지는 임시 파일로 저장해 경로로 바꾼다. */
      input: { issueId: number; run: boolean }
      output: { title: string; flattened: boolean } | { error: string }
    }
  }
}
