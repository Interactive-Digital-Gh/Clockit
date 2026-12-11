import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))

function runtime() {
  const calls = [], timers = new Map(), storage = new Map()
  let next = 0
  const globals = { console, Error, TypeError, Date, Map, Set, Request, Response, URL, Uint8Array, AbortController, AbortSignal, performance: { now: () => 100 }, crypto: { randomUUID }, window: { location: { pathname: '/scan', origin: 'http://localhost' } }, navigator: { userAgent: 'iPhone Version/18.1 Safari/605' }, sessionStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key,value) }, process: { env: { NEXT_PUBLIC_BUILD_ID: 'unit-test' } }, setTimeout: (fn, ms) => { timers.set(++next, { fn, ms }); return next }, clearTimeout: (id) => timers.delete(id), fetch: async (url, options) => { calls.push({ url, ...options }); return new Response(null, { status: 204 }) } }
  const cache = new Map()
  function load(file) {
    file = path.resolve(__dirname, '../', file)
    if (cache.has(file)) return cache.get(file)
    const exports = {}
    cache.set(file,exports)
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText, { ...globals, exports, require: (name) => load(path.relative(path.resolve(__dirname,'..'), path.resolve(path.dirname(file),name+'.ts'))) })
    return exports
  }
  return { calls, timers, globals, load }
}

test('browser error batches omit messages, identities and query data', async () => {
  const r = runtime(), client = r.load('lib/client-diagnostics.ts')
  client.reportDiagnostic('javascript_error',new TypeError('private@example.test secret-password'))
  client.emitTelemetry('api_failed',{route:'/employees/private@example.test?token=secret-password',page:'/private@example.test',status:500})
  await client.flushTelemetry()
  const text = r.calls[0].body
  assert(!text.includes('private@example.test')); assert(!text.includes('secret-password'))
  const batch = JSON.parse(text).events
  assert.equal(batch[0].code,'TypeError'); assert.equal(batch[1].route,'/employees/{id}')
  assert.equal(batch[1].page,'other'); assert.equal(batch[0].session_id,batch[1].session_id)
  assert.equal(r.calls[0].credentials,'omit')
})

test('slow actions that later finish have one terminal outcome', async () => {
  const r=runtime(), client=r.load('lib/client-diagnostics.ts')
  const finish=client.startTelemetryAction('clock_in')
  const stall=[...r.timers.values()].find(t=>t.ms===30000)
  stall.fn(); finish(); finish(new Error('duplicate'))
  await client.flushTelemetry()
  const events=JSON.parse(r.calls[0].body).events
  assert.deepEqual(events.map(e=>e.event),['action_started','action_stalled','action_success'])
  assert.equal(new Set(events.map(e=>e.flow_id)).size,1)
})

test('superseded navigation is cancelled rather than reported as an error', async () => {
  const r=runtime(), client=r.load('lib/client-diagnostics.ts')
  client.trackNavigation('/dashboard/reports?email=private@example.test')
  client.trackNavigation('/dashboard/employees')
  client.recordPage('/dashboard/employees')
  await client.flushTelemetry()
  const events=JSON.parse(r.calls[0].body).events
  assert.equal(events.filter(e=>e.event==='action_cancelled').length,1)
  assert.equal(events.filter(e=>e.event==='action_failed').length,0)
  assert(!r.calls[0].body.includes('private@example.test'))
})

test('batches are bounded and feature reads are deduplicated', async () => {
  const r=runtime(), client=r.load('lib/client-diagnostics.ts')
  client.trackFeature('attendance');client.trackFeature('attendance')
  for(let i=0;i<24;i++)client.reportDiagnostic('resource_error')
  await client.flushTelemetry();await client.flushTelemetry()
  const batches=r.calls.map(c=>JSON.parse(c.body).events)
  assert.equal(batches[0].length,20);assert.equal(batches[1].length,5)
  assert.equal(batches.flat().filter(e=>e.event==='feature_used').length,1)
})

test('same-origin collector enforces size limits and never forwards credentials', async () => {
  const r=runtime(), proxy=r.load('app/api/client-events/route.ts')
  const make=(origin,body='{"events":[]}')=>new Request('http://localhost/api/client-events',{method:'POST',headers:{host:'localhost',origin,'x-clockit-telemetry':'1',cookie:'secret-cookie',authorization:'secret-header'},body})
  assert.equal((await proxy.POST(make('http://localhost'))).status,204)
  assert.equal(r.calls.length,1)
  assert.equal(r.calls[0].headers.cookie,undefined);assert.equal(r.calls[0].headers.authorization,undefined)
  assert.equal((await proxy.POST(make('http://other.example'))).status,403)
  assert.equal((await proxy.POST(make('http://localhost','x'.repeat(33000)))).status,413)
  assert.equal(r.calls.length,1)
})
