// Offline UI regressions. All page requests are fulfilled from fixtures.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.HOURWING_PLAYWRIGHT || 'playwright');
const release = process.env.HOURWING_RELEASE_DIR;
const root = release ? pathToFileURL(resolve(release) + '/') : new URL('../', import.meta.url);
const data = JSON.parse(await readFile(new URL('evolution.json', root), 'utf8'));
const origin = 'http://127.0.0.1:18080';
const assets = new Map([
  ['/', 'portal.html'], ['/favicon.svg', 'brand/favicon.svg'], ['/favicon.ico', 'brand/favicon.ico'],
  ['/apple-touch-icon.png', 'brand/apple-touch-icon.png'],
  ['/brand/favicon.svg', 'brand/favicon.svg'], ['/brand/hourwing-mark.svg', 'brand/hourwing-mark.svg'],
  ['/brand/hourwing-mark-light.svg', 'brand/hourwing-mark-light.svg'], ['/brand/apple-touch-icon.png', 'brand/apple-touch-icon.png'],
  ['/portal.js', 'portal.js'], ['/portal.css', 'portal.css'],
  ['/console/', 'console.html'], ['/console/console.css', 'console.css'], ['/console/console.js', 'console.js'],
  ['/bench/', 'index.html'], ['/bench/evolution.js', 'evolution.js'], ['/bench/live.css', 'live.css'],
]);
const browser = await chromium.launch({ executablePath: process.env.HOURWING_CHROMIUM });
try {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  const id = 'a'.repeat(32);
  const requests = [];
  let status = 202;
  let polls = 0;
  let terminalState = 'completed';
  let evolution = data;
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) {
      if (assets.has(url.pathname)) {
        return route.fulfill({ path: fileURLToPath(new URL(assets.get(url.pathname), root)) });
      }
      if (url.pathname === '/api/v1/status/cluster') {
        return route.fulfill({ json: { status: 'success', data: { cluster: 'offline-test',
          self: { healthy: true }, nodes: [{ node_id: 1, healthy: true }], raft: { leader: 1 } } } });
      }
      if (url.pathname === '/api/v1/status/tsdb') {
        return route.fulfill({ json: { status: 'success', data: { headStats: { numSeries: 15 } } } });
      }
      if (url.pathname === '/r/hourwing-internal/api/v1/query') {
        return route.fulfill({ json: { status: 'success', data: { resultType: 'vector',
          result: [{ metric: { __name__: 'hourwing_self_up' }, value: [1710000000, '1'] }] } } });
      }
      if (url.pathname === '/r/prod-k8s/api/v1/query') {
        return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not Found</h1>' });
      }
      if (url.pathname === '/r/prod-edge/api/v1/query') {
        return route.fulfill({ json: { status: 'success', data: { resultType: 'vector',
          result: [{ metric: { __name__: 'edge_http_latency_ms' }, value: [1710000000, '2'] }] } } });
      }
      if (url.pathname === '/grafana/') {
        return route.fulfill({ contentType: 'text/html', body: '<title>Grafana fixture</title>' });
      }
      if (url.pathname === '/bench/api/evolution') {
        return evolution ? route.fulfill({ json: evolution }) : route.fulfill({ status: 503, body: '' });
      }
      if (url.pathname === '/bench/api/run') {
        if (req.method() === 'POST') {
          requests.push(req.postDataJSON());
          return route.fulfill({ status, json: { run_id: id, state: 'starting' } });
        }
        if (req.method() === 'GET' && url.search === '?run_id=' + id) {
          polls++;
          return route.fulfill({ json: { run_id: id, state: polls === 1 ? 'running' : terminalState,
            acknowledged_samples: polls === 1 ? 3 : 15, planned_samples: 15 } });
        }
      }
    }
    failures.push(req.method() + ' ' + url.pathname);
    await route.abort();
  });
  await page.goto(origin);
  const paths = ['/','/bench/','/grafana/','/console/'];
  const nav = page.locator('header nav');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), paths);
  await nav.locator('a[href="/console/"]').click();
  await page.locator('#health-pill', { hasText: 'HEALTHY' }).waitFor();
  await page.locator('#host-spec-bar').getByText('Cluster offline-test', { exact: true }).waitFor();
  await page.locator('#query-tbody').getByText('hourwing_self_up', { exact: true }).waitFor();
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), paths);
  await page.locator('#console-lang-toggle').click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  await page.locator('#host-spec-bar').getByText('集群 offline-test', { exact: true }).waitFor();
  await page.locator('.preset-chip[data-scope="prod-k8s"]').click();
  await page.locator('#query-error', { hasText: '此入口未提供 prod-k8s 的查询路由。' }).waitFor();
  await page.locator('#console-lang-toggle').click();
  await page.locator('.preset-chip[data-scope="prod-edge"]').click();
  await page.locator('#query-tbody').getByText('edge_http_latency_ms', { exact: true }).waitFor();
  await nav.locator('a[href="/grafana/"]').click();
  assert.equal(await page.title(), 'Grafana fixture');
  await page.goBack();
  await nav.locator('a[href="/bench/"]').click();
  await page.locator('#soak-phases-body tr').first().waitFor();
  const expected = ['1,793 (0 / 0 / 0)', '23,322 (0 / 0 / 84)', '9,377 (0 / 0 / 135)', '9,231 (0 / 33 / 36)'];
  for (const lang of ['en', 'zh']) {
    assert.deepEqual(await page.locator('#soak-phases-body td:nth-child(5)').allTextContents(), expected);
    assert.match(await page.locator('#isolation-table-body').innerText(), /55\.08 ms/);
    const callout = await page.locator('#soak-callout').innerText();
    for (const count of ['255', '43,978', '0.58%', '33']) assert.ok(callout.includes(count));
    assert.match(await page.locator('[data-i18n="soak_col_queries"]').innerText(),
      lang === 'en' ? /fault-window errors/ : /故障窗口错误/);
    await page.locator('#bench-lang-toggle').click();
  }
  assert.deepEqual(requests, []);
  await page.locator('a[href="#visitor-panel"]').click();
  const start = page.getByRole('button', { name: 'Start small-sample test' });
  await start.click();
  await page.getByText('Test complete · ACK / planned 15/15').waitFor();
  assert.deepEqual(requests, [{ series: 3, interval_seconds: 1, duration_seconds: 5, profile: 'service',
    write_concurrency: 1, query_concurrency: 1 }]);
  assert.equal(polls, 2);
  assert.equal(await page.locator('#visitor-receipt').evaluate(node => node.href), origin + '/bench/api/run?run_id=' + id);
  terminalState = 'failed';
  await start.click();
  await page.getByText('Test failed. See the receipt for details.', { exact: false }).waitFor();
  assert.equal(await page.locator('#visitor-receipt').getAttribute('href'), 'api/run?run_id=' + id);
  for (const [code, message] of [[409, 'Another test is running.'], [503, 'Benchmark service unavailable.']]) {
    status = code;
    await start.click();
    await page.getByText(message, { exact: false }).waitFor();
  }
  const previousPolls = polls;
  status = 405;
  await start.click();
  await page.getByText('This endpoint provides read-only reports', { exact: false }).waitFor();
  assert.ok(await start.isDisabled());
  const submitted = requests.length;
  await page.locator('#bench-lang-toggle').click();
  await page.getByText('此入口仅供查看报告和实测状态。', { exact: false }).waitFor();
  assert.equal(await page.getByRole('link', { name: '查看当前实测状态（JSON）' }).getAttribute('href'), 'api/run');
  await page.locator('#bench-lang-toggle').click();
  assert.equal(requests.length, submitted);
  assert.equal(polls, previousPolls);
  await page.goto(origin);
  const vmRow = page.locator('[data-i18n=row5_vm]');
  const vmQuery = data.isolation_comparison.candidates.find(c => c.key === 'vm');
  assert.deepEqual([vmQuery.query_alone_ms, vmQuery.query_b1_ms, vmQuery.query_b10_ms],
    [55.08, 46.49, 55.41]);
  for (const lang of ['en', 'zh']) {
    assert.match(await vmRow.innerText(), /55\.08 ms/);
    const isolation = await page.locator('[data-i18n=row4_hw]').innerText();
    assert.match(isolation, lang === 'en' ? /query p99 1\.072×, write p99 1\.281×/ : /查询 p99 为 1\.072×，写入 p99 为 1\.281×/);
    await page.locator('#lang-toggle').click();
  }
  // A changed fixture catches reads of nonexistent p99_ms, stale translations or the stock baseline.
  evolution = structuredClone(data);
  const comp = evolution.comparisons.find(c => c.id === evolution.latest_comparison_id);
  comp.candidates.find(c => c.key === comp.version).steady_p99_ms = 207.4;
  comp.candidates.find(c => c.key === 'vm').steady_p99_ms = 1987.6;
  evolution.isolation_comparison.candidates.find(c => c.key === 'vm').query_alone_ms = 62.34;
  await page.goto(origin);
  for (const lang of ['en', 'zh']) {
    await page.getByText('207.4 ms', { exact: true }).waitFor();
    assert.match(await page.locator('#kpi-write-p99-delta').innerText(), /1,987\.6 ms/);
    const row = await page.locator('[data-i18n=row5_vm]').innerText();
    for (const figure of ['429.7k/s', '1,987.6 ms', '62.34 ms']) assert.ok(row.includes(figure));
    await page.locator('#lang-toggle').click();
  }
  evolution = null;
  await page.reload();
  for (const lang of ['en', 'zh']) {
    const row = await page.locator('[data-i18n=row5_vm]').innerText();
    for (const figure of ['429.7k/s', '3,462.9 ms', '55.08 ms']) assert.ok(row.includes(figure));
    await page.locator('#lang-toggle').click();
  }
  assert.deepEqual(failures, []);
  console.log('Passed four-entry navigation, native console, bilingual metrics, and visitor success, failure, busy, unavailable and read-only states.');
} finally {
  await browser.close();
}
