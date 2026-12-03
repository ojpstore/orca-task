import { assert, mockHost, mount, test } from 'orca/testing'
import type { Issue } from './protocol'
import * as panel from './panel'

type View = Awaited<ReturnType<typeof mount>>
/** 목록에 보이는 일감 링크 텍스트들. */
const rows = (view: View) => view.findAll({ role: 'link' }).map((e) => e.text)

test('키 저장 → 제목 클릭 → 상세 편집 → 저장 시에만 반영 → 완료 탭', async () => {
  let issue: Issue = { id: 9, subject: '새 일감', status: 'NEW', start_date: '2026-12-04', due_date: null, done_ratio: 0, created_on: '2026-12-01T00:00:00Z' }
  const closed: Issue = { id: 3, subject: '끝난 일감', status: 'CLOSED', created_on: '2026-11-01T00:00:00Z' }
  const updates: unknown[] = []
  const listed: unknown[] = []
  const host = mockHost({
    requests: {
      'projects.list': () => [{ id: 1, name: '알파' }],
      'statuses.list': () => [
        { id: 'NEW', name: '신규', is_closed: false },
        { id: 'IN_PROGRESS', name: '진행', is_closed: false }
      ],
      'issues.list': (input) => {
        listed.push(input.status)
        return input.status === 'closed' ? [closed] : [issue]
      },
      'issues.update': (input) => {
        updates.push(input)
        issue = { ...issue, ...input.issue }
        return null
      }
    }
  })
  const view = await mount(panel, { host })
  await view.type({ label: 'API 키' }, 'secret')
  await view.press({ text: '저장' })
  assert.equal(host.data().secrets.apiKey, 'secret')

  await view.select({ label: '프로젝트' }, '1')
  assert.deepEqual(rows(view), ['새 일감'])
  await view.press({ text: '새 일감' })
  assert.ok(view.find({ text: '새 일감' }))

  await view.select({ label: '상태' }, 'IN_PROGRESS')
  await view.slide({ label: '진행률 (%)' }, 50)
  await view.type({ label: '시작일' }, '', { replace: true })
  await view.type({ label: '완료기한' }, '2026/12/31', { replace: true })
  await view.press({ text: '저장' })
  assert.deepEqual(updates, [], '잘못된 날짜는 저장 안 됨')
  assert.match(JSON.stringify(view.tree()), /YYYY-MM-DD 형식/)

  await view.type({ label: '완료기한' }, '2026-12-31', { replace: true })
  await view.press({ text: '저장' })
  assert.deepEqual(updates, [
    { id: 9, issue: { status: 'IN_PROGRESS', start_date: null, due_date: '2026-12-31', done_ratio: 50 } }
  ])
  assert.match(JSON.stringify(view.tree()), /저장했습니다/)

  await view.press({ label: '닫기' })
  await view.select({ label: '일감 구분' }, 'closed')
  assert.deepEqual(rows(view), ['끝난 일감'])
  assert.equal(listed.at(-1), 'closed')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('필터, 그리고 각 일감의 적용/실행', async () => {
  const applied: unknown[] = []
  const host = mockHost({
    secrets: { apiKey: 'k' },
    requests: {
      'projects.list': () => [{ id: 1, name: '알파' }],
      'statuses.list': () => [],
      'issues.list': () => [
        { id: 9, subject: '게시판 개발', description: '- 개발\n- 테스트', created_on: '2026-12-01T00:00:00Z' },
        { id: 12, subject: '로그인 수정', created_on: '2026-12-02T00:00:00Z' }
      ],
      'terminal.apply': (input) => {
        applied.push(input)
        return { title: 'claude', flattened: false }
      }
    }
  })
  const view = await mount(panel, { host })
  await view.select({ label: '프로젝트' }, '1')
  assert.deepEqual(rows(view), ['게시판 개발', '로그인 수정'])

  await view.type({ label: '필터' }, '로그인')
  assert.deepEqual(rows(view), ['로그인 수정'])
  assert.equal(view.find({ text: '적용' })?.props?.disabled, true, '설명 없으면 비활성')
  await view.type({ label: '필터' }, '#9', { replace: true })
  assert.deepEqual(rows(view), ['게시판 개발'])

  await view.press({ text: '적용' })
  await view.press({ text: '실행' })
  assert.deepEqual(applied, [
    { text: '- 개발\n- 테스트', run: false },
    { text: '- 개발\n- 테스트', run: true }
  ])
  assert.match(JSON.stringify(view.tree()), /'claude'에 실행했습니다/)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('설명 속 서버 이미지는 브라우저 링크로', () => {
  assert.equal(
    panel.imageLinks('- 개발\r\n\r\n![](/files/3#w=248)', 'http://localhost:3000'),
    '- 개발\r\n\r\n[🖼 이미지 열기](http://localhost:3000/files/3)'
  )
  assert.equal(panel.imageLinks('![설계도](/files/12)', 'http://x'), '[🖼 이미지 설계도 열기](http://x/files/12)')
  assert.equal(panel.imageLinks('![외부](https://e.com/a.png)', 'http://x'), '![외부](https://e.com/a.png)')
})
