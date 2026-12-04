// 화면과 무관한 순수 로직. panel/main.js 가 쓰고 panel/logic.test.mjs 가 검사한다.

export const DEFAULT_API_URL = 'http://localhost:3000/api'

export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** 제목 또는 #번호로 거른다. */
export function filterIssues(list, query) {
  const q = query.trim().toLowerCase()
  if (!q) return list
  return list.filter((i) => i.subject.toLowerCase().includes(q) || `#${i.id}`.includes(q) || String(i.id) === q)
}

/** 상태 이름이 '진행'인 일감을 앞으로. 나머지 순서(최신 등록순)는 그대로. */
export const progressFirst = (list, statusName) =>
  [...list].sort((a, b) => (statusName(b.status) === '진행') - (statusName(a.status) === '진행'))

export const toDraft = (i) => ({
  status: i.status ?? '',
  start_date: i.start_date ?? '',
  due_date: i.due_date ?? '',
  done_ratio: i.done_ratio ?? 0
})

/** 원본과 다른 필드만. 날짜를 비우면 null로 지운다. */
export function changes(issue, d) {
  const o = toDraft(issue)
  const out = {}
  if (d.status !== o.status) out.status = d.status
  if (d.start_date !== o.start_date) out.start_date = d.start_date || null
  if (d.due_date !== o.due_date) out.due_date = d.due_date || null
  if (d.done_ratio !== o.done_ratio) out.done_ratio = d.done_ratio
  return out
}

/** 진행률로 정한 상태 id: 0 신규, 100 완료, 그 사이 진행. 이름으로 찾고 없으면 undefined. */
export function statusForRatio(ratio, statuses) {
  const name = ratio <= 0 ? '신규' : ratio >= 100 ? '완료' : '진행'
  return statuses.find((s) => s.name === name)?.id
}

export function validateDraft(d) {
  if (d.start_date && d.due_date && d.start_date > d.due_date) return '완료기한이 시작일보다 빠릅니다.'
  return null
}

/** "3분 전", "2일 전". */
export function relativeTime(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 60) return '방금'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}분 전`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}시간 전`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d}일 전`
  return new Date(at).toLocaleDateString()
}

const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : null)
const safeImage = (u) => (/^data:image\/(png|jpe?g|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/i.test(u) ? u : null)

/** 한 줄 안의 서식. 입력은 이미 escape 된 텍스트라 태그를 만들 수 없다. */
function inline(text, origin) {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => {
      const [url, frag = ''] = src.split('#')
      const width = /(?:^|&)w=(\d+)/.exec(frag)?.[1]
      const img = safeImage(url)
      if (img) return `<img src="${img}" alt="${alt}"${width ? ` width="${width}"` : ''}>`
      // 서버가 data URI로 못 바꾼 /files/N: 브라우저(로그인 세션)로 연다.
      const href = url.startsWith('/') && origin ? origin + url : safeUrl(url)
      return href ? `<a href="${href}" target="_blank" rel="noreferrer">🖼 이미지${alt ? ' ' + alt : ''} 열기</a>` : m
    })
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
      const href = safeUrl(url)
      return href ? `<a href="${href}" target="_blank" rel="noreferrer">${label}</a>` : m
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
}

// ponytail: 일감 설명에 쓰는 마크다운 일부만(제목, 목록, 인용, 코드 블록, 강조, 링크, 이미지). 표 등이 필요하면 라이브러리로.
/** 설명 마크다운 → 안전한 HTML. 먼저 전부 escape 하고 허용한 서식만 태그로 만든다. */
export function renderMarkdown(md, origin = '') {
  const lines = escapeHtml(md).replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let list = null
  let para = []
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map((l) => inline(l, origin)).join('<br>')}</p>`)
    para = []
  }
  const closeList = () => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('```')) {
      flushPara()
      closeList()
      const code = []
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i])
      out.push(`<pre><code>${code.join('\n')}</code></pre>`)
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line)
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const quote = /^&gt;\s?(.*)$/.exec(line)
    if (h) {
      flushPara()
      closeList()
      out.push(`<h${h[1].length}>${inline(h[2], origin)}</h${h[1].length}>`)
    } else if (ul || ol) {
      flushPara()
      const tag = ul ? 'ul' : 'ol'
      if (list !== tag) {
        closeList()
        out.push(`<${tag}>`)
        list = tag
      }
      out.push(`<li>${inline((ul || ol)[1], origin)}</li>`)
    } else if (quote) {
      flushPara()
      closeList()
      out.push(`<blockquote>${inline(quote[1], origin)}</blockquote>`)
    } else if (!line.trim()) {
      flushPara()
      closeList()
    } else {
      closeList()
      para.push(line)
    }
  }
  flushPara()
  closeList()
  return out.join('')
}
