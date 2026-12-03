import { assert, test } from 'orca/testing'
import { join } from 'node:path'
import { activeTerminalId, cliResult, orcaCli, terminalInput, typeAndRun } from './terminal'

test('셸에는 여러 줄을 한 줄로 합친다', () => {
  assert.deepEqual(terminalInput('echo a\r\n\n  echo b\n', false), { input: ['echo a echo b'], flattened: true })
  assert.deepEqual(terminalInput('git status', false), { input: ['git status'], flattened: false })
})

test('에이전트에는 줄마다 붙여넣고 Ctrl+J로 줄바꿈', () => {
  assert.deepEqual(terminalInput('첫 줄\n\n  - 둘째', true), {
    input: ['\x1b[200~첫 줄\x1b[201~', '\n', '\n', '\x1b[200~  - 둘째\x1b[201~'],
    flattened: false
  })
})

test('제어 문자로 붙여넣기를 빠져나갈 수 없다', () => {
  assert.deepEqual(terminalInput('a\x1b[201~\x03b\x9bc', true).input, ['\x1b[200~a[201~bc\x1b[201~'])
})

test('실행은 Enter를 따로 보내고, 거부되면 멈춘다', async () => {
  const sent: string[] = []
  assert.equal(await typeAndRun(async (t) => (sent.push(t), true), ['ls'], true, 0, 0), true)
  assert.deepEqual(sent, ['ls', '\r'])
  const refused: string[] = []
  assert.equal(await typeAndRun(async (t) => (refused.push(t), false), ['ls', 'x'], true, 0, 0), false)
  assert.deepEqual(refused, ['ls'])
})

test('활성 탭의 활성 패널 터미널을 찾는다', () => {
  const pane = (leafId: string, handle: string) => ({ type: 'terminal', leafId, handle })
  const layouts = [
    { root: { activeTabId: 't2', tabs: [
      { tabId: 't1', activeLeafId: 'l1', panes: pane('l1', 'first') },
      { tabId: 't2', activeLeafId: 'l3', panes: { type: 'split', first: pane('l2', 'left'), second: pane('l3', 'right') } }
    ] } }
  ]
  assert.equal(activeTerminalId(layouts, new Set(['first', 'left', 'right'])), 'right')
  assert.equal(activeTerminalId([{ root: { activeTabId: 'editor', tabs: [] } }], new Set(['first'])), null)
})

test('번들 CLI 우선, CLI 실패 이유 전달', () => {
  const bundled = join('C:', 'Orca', 'resources', 'bin', 'orca.exe')
  assert.equal(orcaCli(join('C:', 'Orca', 'Orca.exe'), (p: unknown) => p === bundled), bundled)
  assert.equal(orcaCli(join('C:', 'Orca', 'Orca.exe'), () => false), 'orca')
  assert.throws(() => cliResult(new Error('x'), JSON.stringify({ ok: false, error: { message: 'Start Orca.' } })), /Start Orca\./)
})
