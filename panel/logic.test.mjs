import { assert, test } from 'orca/testing'
import { changes, filterIssues, progressFirst, relativeTime, renderMarkdown, statusForRatio, toDraft, validateDraft } from './logic.js'

const png = 'data:image/png;base64,iVBORw0KGgo='

test('설명 마크다운: 목록, 강조, 줄바꿈, 이미지(data URI, 폭)', () => {
  assert.equal(
    renderMarkdown(`- 개발 **중요**\r\n- 둘째\r\n\r\n![](${png}#w=248)`),
    `<ul><li>개발 <strong>중요</strong></li><li>둘째</li></ul><p><img src="${png}" alt="" width="248"></p>`
  )
  assert.equal(renderMarkdown('# 제목\n한 줄\n두 줄'), '<h1>제목</h1><p>한 줄<br>두 줄</p>')
  assert.equal(renderMarkdown('```\n<b>x</b>\n```'), '<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>')
})

test('설명 마크다운은 태그·스크립트를 만들 수 없다', () => {
  const html = renderMarkdown('<img src=x onerror=alert(1)> [x](javascript:alert(1)) ![a](javascript:1) ![b](data:text/html;base64,PHM+)')
  assert.ok(!html.includes('<img src=x'), html)
  assert.ok(!html.includes('href="javascript'), html)
  assert.ok(!html.includes('data:text/html"'), html)
  assert.ok(!/<img[^>]*javascript/.test(html), html)
})

test('data URI로 안 바뀐 /files/N 은 브라우저 링크로', () => {
  assert.equal(
    renderMarkdown('![](/files/9)', 'http://localhost:3000'),
    '<p><a href="http://localhost:3000/files/9" target="_blank" rel="noreferrer">🖼 이미지 열기</a></p>'
  )
  assert.equal(renderMarkdown('[문서](https://e.com/a?x=1&y=2)'), '<p><a href="https://e.com/a?x=1&amp;y=2" target="_blank" rel="noreferrer">문서</a></p>')
})

test('필터: 제목 또는 #번호', () => {
  const list = [{ id: 9, subject: '게시판 개발' }, { id: 12, subject: '로그인 수정' }]
  assert.deepEqual(filterIssues(list, ' 로그인 ').map((i) => i.id), [12])
  assert.deepEqual(filterIssues(list, '#9').map((i) => i.id), [9])
  assert.deepEqual(filterIssues(list, '').map((i) => i.id), [9, 12])
})

test('편집: 바뀐 필드만, 날짜 비우면 null, 기간 검사', () => {
  const issue = { id: 1, status: 'NEW', start_date: '2026-12-04', due_date: null, done_ratio: 0 }
  const d = { ...toDraft(issue), status: 'IN_PROGRESS', start_date: '', due_date: '2026-12-31', done_ratio: 50 }
  assert.deepEqual(changes(issue, d), { status: 'IN_PROGRESS', start_date: null, due_date: '2026-12-31', done_ratio: 50 })
  assert.deepEqual(changes(issue, toDraft(issue)), {})
  assert.equal(validateDraft({ start_date: '2026-12-05', due_date: '2026-12-01' }), '완료기한이 시작일보다 빠릅니다.')
  assert.equal(validateDraft({ start_date: '2026-12-01', due_date: '' }), null)
})

test('상대 시간', () => {
  const now = Date.parse('2026-12-03T00:00:00Z')
  assert.equal(relativeTime(now - 30_000, now), '방금')
  assert.equal(relativeTime(now - 5 * 60_000, now), '5분 전')
  assert.equal(relativeTime(now - 26 * 3600_000, now), '1일 전')
})

test('진행률 → 상태: 0 신규, 1~99 진행, 100 완료, 없으면 undefined', () => {
  const st = [{ id: 'NEW', name: '신규' }, { id: 'IN_PROGRESS', name: '진행' }, { id: 'DONE', name: '완료' }]
  assert.equal(statusForRatio(0, st), 'NEW')
  assert.equal(statusForRatio(50, st), 'IN_PROGRESS')
  assert.equal(statusForRatio(100, st), 'DONE')
  assert.equal(statusForRatio(50, [{ id: 'NEW', name: '신규' }]), undefined)
})

test('정렬: 진행 먼저, 나머지 순서 유지', () => {
  const name = (s) => ({ N: '신규', P: '진행' })[s]
  const list = [{ id: 3, status: 'N' }, { id: 2, status: 'P' }, { id: 1, status: 'N' }]
  assert.deepEqual(progressFirst(list, name).map((i) => i.id), [2, 3, 1])
})
