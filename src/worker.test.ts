import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

test('API 키로 프로젝트와 최신순 일감을 가져온다', async () => {
  const calls: { url: string; key: string | null; method?: string; body?: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, key: new Headers(init?.headers).get('X-Redmine-API-Key'), method: init?.method, body: init?.body })
    if (init?.method === 'PUT') return new Response(null, { status: 204 })
    const body = url.includes('/projects') ? { projects: [{ id: 1, name: 'P' }] } : url.includes('/issues/7?') ? { issue: { id: 7 } } : { issues: [{ id: 7 }] }
    return new Response(JSON.stringify(body), { status: 200 })
  }) as typeof fetch
  try {
    const host = mockHost({ settings: { apiUrl: 'http://x/api/' }, secrets: { apiKey: 'k' } })
    const worker = await mountWorker(main, { host })
    assert.deepEqual(await worker.request('projects.list'), [{ id: 1, name: 'P' }])
    assert.deepEqual(await worker.request('issues.list', { projectId: '1' }), [{ id: 7 }])
    assert.equal(calls[0].url, 'http://x/api/v1/projects?limit=100')
    assert.equal(calls[1].url, 'http://x/api/v1/issues?project_id=1&status_id=open&sort=created_on%3Adesc&limit=100')
    assert.equal(calls[1].key, 'k')
    await worker.request('issues.get', { id: 7 })
    assert.equal(calls.at(-1)!.url, 'http://x/api/v1/issues/7?include=images')
    assert.equal(await worker.request('issues.update', { id: 7, issue: { status: 'CLOSED' } }), null)
    assert.equal(calls[3].url, 'http://x/api/v1/issues/7')
    assert.equal(calls[3].method, 'PUT')
    assert.equal(calls[3].body, '{"issue":{"status":"CLOSED"}}')
    await worker.deactivate()
  } finally {
    globalThis.fetch = realFetch
  }
})

test('API 키가 없으면 no_api_key', async () => {
  const worker = await mountWorker(main, { host: mockHost({}) })
  await assert.rejects(worker.request('projects.list'), (e: any) => e.code === 'no_api_key')
  await worker.deactivate()
})
