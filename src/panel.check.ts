import { defineCheck } from 'orca/testing'

const long = '아주 긴 일감 제목이 패널 폭을 넘어가면 말줄임표로 잘려야 합니다 — 확인용 더미 텍스트'

export default defineCheck({
  fresh: {},
  configured: { secrets: { apiKey: 'k' } },
  longTitle: {
    secrets: { apiKey: 'k' },
    persisted: { plugin: { projectId: '1' } },
    requests: {
      'projects.list': () => [{ id: 1, name: 'soms' }],
      'statuses.list': () => [{ id: 'NEW', name: '신규', is_closed: false }],
      'issues.list': () => [
        { id: 2, subject: long, status: 'NEW', created_on: '2026-12-02T00:00:00Z' },
        { id: 1, subject: '게시판 개발', status: 'NEW', created_on: '2026-12-01T00:00:00Z' }
      ]
    }
  }
})
