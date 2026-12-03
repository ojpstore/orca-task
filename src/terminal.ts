// orca_sticky_notes 의 worker.mjs 에서 옮겨 온 "활성 터미널에 텍스트 입력/실행" 로직.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const IMAGE = /!\[[^\]]*\]\(data:image\/(png|jpe?g|gif|webp|bmp);base64,([A-Za-z0-9+/=]+)[^)]*\)/gi

/** 설명 속 data URI 이미지를 dir 에 파일로 쓰고 그 절대 경로로 바꾼다.
 *  터미널엔 글자만 갈 수 있어서, 에이전트(Claude Code, Codex)가 경로로 이미지를 열게 한다. */
export function imagesToFiles(md: string, dir: string, prefix: string): string {
  let n = 0
  return md.replace(IMAGE, (_m, type: string, data: string) => {
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${prefix}-${++n}.${type.toLowerCase().replace('jpeg', 'jpg')}`)
    writeFileSync(file, Buffer.from(data, 'base64'))
    return file
  })
}

// ponytail: 임시 폴더에 덮어쓰기만 하고 지우지 않는다. 쌓이면 정리 로직 추가.
export const IMAGE_DIR = join(tmpdir(), 'orca-task-images')

// 붙여넣기와 Enter가 한 덩어리로 오면 에이전트 TUI가 Enter를 줄바꿈으로 받을 수 있다. 제출이 안 되면 늘린다.
const ENTER_DELAY_MS = 300
// 조각이 한 번에 읽히면 TUI가 하나의 붙여넣기로 볼 수 있어서 조금씩 띄워 보낸다.
const CHUNK_DELAY_MS = 20

/** 텍스트를 터미널 입력 조각으로. 실행은 typeAndRun의 Enter로만 일어난다.
 *  일반 셸은 여러 줄이면 앞줄이 실행되므로 한 줄로 합치고 flattened 로 알린다. */
export function terminalInput(text: string, isAgent: boolean): { input: string[]; flattened: boolean } {
  const clean = text
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '') // ESC 등으로 붙여넣기를 빠져나가지 못하게
    .trim()
  // 에이전트: 줄마다 bracketed paste, 사이에 Ctrl+J(\n) — 한 번에 붙이면 [Pasted text +N lines]로 접힌다.
  if (isAgent) {
    const parts = clean.split('\n').flatMap((line, i) => [i ? '\n' : '', line && `\x1b[200~${line}\x1b[201~`])
    return { input: parts.filter(Boolean), flattened: false }
  }
  const input = clean.split(/\s*\n\s*/).join(' ')
  return { input: [input], flattened: input !== clean }
}

function* walk(value: unknown): Generator<any> {
  if (!value || typeof value !== 'object') return
  yield value
  for (const child of Object.values(value)) yield* walk(child)
}

// 플러그인 API는 활성 탭을 알려주지 않아서 CLI의 레이아웃에서 찾는다.
// ponytail: 탭 그룹이 나뉘어 있으면 첫 그룹을 쓴다. 패널에 대상 이름을 보여줘서 드러낸다.
export function activeTerminalId(layouts: unknown, terminalIds: Set<string>): string | null {
  for (const group of walk(layouts)) {
    if (!group.activeTabId || !Array.isArray(group.tabs)) continue
    const tab = group.tabs.find((t: any) => t.tabId === group.activeTabId)
    if (!tab) continue
    for (const pane of walk(tab.panes)) {
      if (pane.type === 'terminal' && pane.leafId === tab.activeLeafId && terminalIds.has(pane.handle)) {
        return pane.handle
      }
    }
  }
  return null
}

export async function typeAndRun(
  send: (text: string) => Promise<boolean>,
  input: string[],
  run: boolean,
  delayMs = ENTER_DELAY_MS,
  chunkDelayMs = CHUNK_DELAY_MS
): Promise<boolean> {
  for (const [i, part] of input.entries()) {
    if (i) await new Promise((r) => setTimeout(r, chunkDelayMs))
    if (!(await send(part))) return false
  }
  if (!run) return true
  await new Promise((r) => setTimeout(r, delayMs))
  return send('\r')
}

// worker는 Orca.exe로 실행되므로 그 옆의 번들 CLI를 먼저 쓴다.
export function orcaCli(execPath = process.execPath, exists = existsSync): string {
  const bundled = join(dirname(execPath), 'resources', 'bin', 'orca.exe')
  return exists(bundled) ? bundled : 'orca'
}

// CLI는 --json 실패 이유를 stdout으로 보낸다.
export function cliResult(error: any, stdout: string): any {
  let reply: any = null
  try {
    reply = JSON.parse(stdout)
  } catch {
    if (!error) throw new Error('orca CLI가 JSON이 아닌 응답을 보냈습니다.')
  }
  if (reply?.ok) return reply.result
  if (reply?.error?.message) throw new Error(reply.error.message)
  if (error?.killed) throw new Error('orca CLI가 응답하지 않아 시간 초과로 중단했습니다. Orca가 실행 중인지 확인하세요.')
  if (error) throw new Error(`${error.message.trim()} (종료 코드 ${error.code ?? error.signal})`)
  throw new Error('orca CLI가 실패했습니다.')
}

export const listTerminals = (): Promise<{ terminals: any[]; visualLayouts: unknown }> =>
  new Promise((resolve, reject) => {
    execFile(
      orcaCli(),
      ['terminal', 'list', '--include-visual-layouts', '--json'],
      {
        // 워커 환경에는 APPDATA가 없어서 CLI가 Orca 런타임을 찾지 못한다.
        env: { ...process.env, APPDATA: process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming') },
        maxBuffer: 32 * 1024 * 1024,
        timeout: 30000,
        windowsHide: true
      },
      (error: any, stdout: string | Buffer) => {
        try {
          resolve(cliResult(error, String(stdout)))
        } catch (failure) {
          reject(failure)
        }
      }
    )
  })
