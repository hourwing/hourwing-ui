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
const publicOrigins = ['https://hourwing.com', 'https://www.hourwing.com'];
const assets = new Map([
  ['/', 'portal.html'], ['/favicon.svg', 'brand/favicon.svg'], ['/favicon.ico', 'brand/favicon.ico'],
  ['/apple-touch-icon.png', 'brand/apple-touch-icon.png'],
  ['/brand/favicon.svg', 'brand/favicon.svg'], ['/brand/hourwing-mark.svg', 'brand/hourwing-mark.svg'],
  ['/brand/hourwing-mark-light.svg', 'brand/hourwing-mark-light.svg'], ['/brand/apple-touch-icon.png', 'brand/apple-touch-icon.png'],
  ['/brand/mps-beian.png', 'brand/mps-beian.png'],
  ['/portal.js', 'portal.js'], ['/portal.css', 'portal.css'],
  ['/console/', 'console.html'], ['/console/console.css', 'console.css'], ['/console/console.js', 'console.js'],
  ['/blog/', 'blog/index.html'], ['/blog/zh/', 'blog/zh/index.html'],
  ['/blog/building-hourwing-with-ai/', 'blog/building-hourwing-with-ai/index.html'],
  ['/blog/zh/building-hourwing-with-ai/', 'blog/zh/building-hourwing-with-ai/index.html'],
  ['/blog/churn-memory/', 'blog/churn-memory/index.html'], ['/blog/zh/churn-memory/', 'blog/zh/churn-memory/index.html'],
  ['/blog/blog.css', 'blog/blog.css'], ['/blog/blog.js', 'blog/blog.js'],
  ['/bench/', 'index.html'], ['/bench/evolution.js', 'evolution.js'], ['/bench/live.css', 'live.css'],
]);
const browser = await chromium.launch({ executablePath: process.env.HOURWING_CHROMIUM });
try {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  const failures = [];
  page.setDefaultTimeout(7000);
  let stale = false;
  let recovering = false;
  let singleNode = false;
  const tablets = Array.from({ length: 64 }, (_, index) => ({
    tablet_id: index + 1, slot_start: index * 100, slot_end: index * 100 + 99, epoch: 3,
    primary_node: 1, primary_healthy: true, primary_caught_up: true, primary_lease_valid: true,
    secondary_node: 2, secondary_healthy: true, secondary_caught_up: true,
    primary_committed_seq: 44, secondary_committed_seq: 44,
  }));
  page.on('pageerror', error => failures.push(error.message));
  const id = 'a'.repeat(32);
  const requests = [];
  let status = 202;
  let polls = 0;
  let terminalState = 'completed';
  let evolution = data;
  const routeHandler = async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin || publicOrigins.includes(url.origin)) {
      if (assets.has(url.pathname)) {
        return route.fulfill({
          path: fileURLToPath(new URL(assets.get(url.pathname), root)),
          headers: { 'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'" },
        });
      }
      if (url.pathname === '/api/v1/status/cluster') {
        if (stale) return route.fulfill({ status: 503, body: 'offline' });
        const members = singleNode ? [1] : [1, 2, 3];
        return route.fulfill({ json: { status: 'success', data: {
          cluster: 'offline-test', replication_factor: singleNode ? 1 : undefined, self: { healthy: true },
          nodes: members.map(node_id => ({ node_id, healthy: true, reachable: true, rss_bytes: 1048576, active_series: 100 })),
          raft: { leader: 1, members, cluster_version: 1 },
          tablets: singleNode ? tablets.slice(0, 8).map(tablet => ({
            ...tablet, secondary_node: null, secondary_healthy: null,
            secondary_caught_up: null, secondary_committed_seq: null,
          })) : tablets.map(tablet => recovering && tablet.tablet_id === 43
            ? { ...tablet, secondary_caught_up: false, secondary_backfill_started: true } : tablet),
          routes: [{ route_key: 'prod-k8s', scope_id: 4 }, { route_key: 'prod-edge', scope_id: 5 }],
          summary: singleNode ? { total_active_series: 100, active_series_by_route: [] } : { total_active_series: 300 },
        } } });
      }
      if (url.pathname === '/api/v1/status/tsdb') {
        return route.fulfill({ json: { status: 'success', data: { headStats: { numSeries: 15 } } } });
      }
      if (url.pathname === '/api/v1/status/cardinality') {
        const win = url.searchParams.get('window') === '60m' ? 3600 : 900;
        return route.fulfill({ json: { status: 'success', data: {
          enabled: true, window_seconds: win, generated_at_ms: 1766168000000, partial: false,
          totals: { active_series: 300, new_series_in_window: 120, new_series_per_sec: 0.133, attributed_new_series: 120, tracked_schemas: 4, overflow_active_series: 0, sketch_bytes: 512 },
          top_tenants: [{ tenant: 'prod', active_series: 300, new_series: 120, new_series_per_sec: 0.133, products: 2 }],
          top_products: [{ product: 'prod:k8s', tenant: 'prod', active_series: 220, new_series: 100, new_series_per_sec: 0.111, quota: { max_active_series: 10000, max_new_series_per_hour: 5000, new_series_burst: 1000, active_utilization_pct: 2.2 } }],
          top_metrics: [{ metric: 'http_requests_total', product: 'prod:k8s', tenant: 'prod', active_series: 220, new_series: 100, new_series_per_sec: 0.111 }],
          top_labels: [{ label: 'pod', active_series: 220, new_series: 100, new_series_per_sec: 0.111, distinct_new_values: 100 }],
          churn_attribution: {
            by_label: [{ label: 'pod', attributed_new_series: 100, attributed_per_sec: 0.111, churn_share_pct: 83.33, distinct_new_values: 100, new_series_with_label: 100, top_products: ['prod:k8s'], top_metrics: ['http_requests_total'] }],
            by_product_label: [{ product: 'prod:k8s', tenant: 'prod', label: 'pod', attributed_new_series: 100, attributed_per_sec: 0.111, churn_share_pct: 100.0, distinct_new_values: 100, new_series_with_label: 100, top_metrics: ['http_requests_total'] }],
          },
        } } });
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
  };
  await context.route('**/*', routeHandler);
  await page.goto(origin);
  assert.ok(await page.locator('#site-filings').isHidden());
  const paths = ['/','/bench/','/console/','/blog/','/grafana/'];
  await page.locator('#results').waitFor();
  assert.deepEqual(await page.locator('#modes h2').allTextContents(), ['Single node', 'Cluster']);
  assert.match(await page.locator('#modes a').first().getAttribute('href'), /#single-node-mode$/);
  assert.equal(await page.locator('#modes a').last().getAttribute('href'), '#quickstart');
  assert.match(await page.locator('.mode-note').textContent(), /cannot convert/);
  assert.equal(await page.locator('.hero #simulate').count(), 0);
  assert.deepEqual(await page.locator('#scale dd').allTextContents(), ['10,000,000', '2.10 GiB', '20,000,000']);
  assert.match(await page.locator('#rate-title').textContent(), /80,000/);
  const alerting = page.locator('#alerting');
  const expectAlerting = async (kind, numbers) => {
    const selected = alerting.locator('[aria-pressed="true"]');
    assert.equal(await selected.getAttribute('aria-controls'), 'alert-' + kind);
    assert.equal(await alerting.locator('table:visible').count(), 1);
    assert.deepEqual(await alerting.locator('table:visible td').allTextContents(), numbers);
    assert.match(await alerting.locator('a:visible').getAttribute('href'),
      /^https:\/\/github\.com\/hourwing\/hourwing\/blob\/[0-9a-f]{40}\/docs\/evidence\/2026-12-20-w3-churn-alerts\.md$/);
  };
  await expectAlerting('freshness', ['3.37', '3,921.85', '6.07', '7,650.89', '9.97', '3,950.17', '100.0%', '0.0%', '0 / 60', '60 / 60']);
  await alerting.getByRole('button', { name: 'Pushdown' }).click();
  await expectAlerting('pushdown', ['0.46', '49.71', '2.67', '13.99', '2.82', '27.57', '2.87', '11.79', '+0.78%', '+1.03%']);
  await page.locator('#lang-toggle').click();
  assert.match(await alerting.locator('caption:visible').textContent(), /分布式告警下推/);
  await alerting.getByRole('button', { name: '新鲜度' }).click();
  assert.match(await alerting.locator('caption:visible').textContent(), /每轮 20% 序列更替/);
  await page.locator('#lang-toggle').click();
  await expectAlerting('freshness', ['3.37', '3,921.85', '6.07', '7,650.89', '9.97', '3,950.17', '100.0%', '0.0%', '0 / 60', '60 / 60']);
  const growth = page.locator('#history');
  const expectGrowth = async (period, values) => {
    assert.equal(await growth.locator('[aria-pressed="true"]').getAttribute('data-period'), period);
    assert.deepEqual(await growth.locator('strong').allTextContents(), values.map(n => '+' + n.toFixed(2) + '%'));
    const bars = await growth.locator('rect').evaluateAll(rects => rects.map(r => parseFloat(r.getAttribute('width'))));
    assert.deepEqual(bars, values.map(n => n / 200 * 100));
  };
  await expectGrowth('day', [12.10, 156.28]);
  await growth.locator('[data-period=days]').click();
  await expectGrowth('days', [14.46, 152.05]);
  for (const [index, values] of [[6.28, 152.65], [14.46, 146.19], [18.55, 152.05]].entries()) {
    await growth.locator('select').selectOption(String(index));
    await expectGrowth('days', values);
  }
  await page.locator('#lang-toggle').click();
  await expectGrowth('days', [18.55, 152.05]);
  assert.equal(await growth.locator('option:checked').textContent(), '第 3 轮');
  await growth.locator('[data-period=day]').click();
  for (const [index, values] of [[3.61, 130.02], [15.48, 165.64], [12.10, 156.28]].entries()) {
    await growth.locator('select').selectOption(String(index));
    await expectGrowth('day', values);
  }
  await growth.locator('select').selectOption('median');
  await page.locator('#lang-toggle').click();
  await expectGrowth('day', [12.10, 156.28]);
  const comparison = page.locator('#victoriametrics');
  const expectComparison = async (kind, numbers) => {
    const selected = comparison.locator('[aria-pressed="true"]');
    assert.equal(await selected.getAttribute('aria-controls'), 'compare-' + kind);
    assert.equal(await comparison.locator('table:visible').count(), 1);
    assert.deepEqual(await comparison.locator('table:visible td').allTextContents(), numbers);
    assert.match(await comparison.locator('a:visible').getAttribute('href'),
      /^https:\/\/github\.com\/hourwing\/hourwing\/blob\/main\/docs\/evidence\/2026-12-/);
  };
  await expectComparison('ingest', ['529,467', '429,733', '504,267', '574,667', '301.9', '3,462.9', '4.28', '4.90']);
  await comparison.getByRole('button', { name: 'Isolation' }).click();
  await expectComparison('tenants', ['12.86', '55.08', '13.79', '55.41', '16.08', '1.30', '20.60', '2.81']);
  await comparison.getByRole('button', { name: 'Disk' }).click();
  const disk = ['1.01', '2.37', '46.4', '134.1', '148.8', '134.8', '4.04', '5.88'];
  await expectComparison('disk', disk);
  const memoryRows = page.locator('#memory-rows tr');
  const checkMemory = async (mode, last) => {
    assert.equal(await page.locator('[data-memory][aria-pressed="true"]').getAttribute('data-memory'), mode);
    assert.equal(await memoryRows.count(), 6);
    assert.equal(await memoryRows.last().locator('th').textContent(), last);
    const change = await page.locator('#memory-change').textContent();
    assert.ok(change.includes(mode === 'cluster' ? '194.61' : '83.86'));
    assert.equal((change.match(/[+-]\d+\.\d%/g) || []).length, 2);
    assert.match(change, (await page.locator('html').getAttribute('lang')) === 'zh-CN' ? /写入吞吐/ : /Write throughput/);
    for (const line of await memoryRows.evaluateAll(rows => rows.map(row => ({
      values: [...row.querySelectorAll('td:not(:has(svg))')].map(cell => Number(cell.textContent)),
      widths: [...row.querySelectorAll('rect')].map(rect => parseFloat(rect.getAttribute('width')))
    })))) {
      for (const pair of [line.values, line.widths]) {
        assert.equal(pair.length, 2);
        assert.ok(pair[1] >= pair[0] && pair[0] > 0);
      }
      assert.ok(line.widths[1] <= 100);
    }
  };
  await checkMemory('single', '3,147,776');
  await page.locator('[data-memory="cluster"]').click();
  await checkMemory('cluster', '788,480');
  assert.match(await page.locator('#memory-caption').textContent(), /three local processes/);
  assert.equal(await page.locator('#ack-code').textContent(), 'HTTP 204');
  await page.locator('#simulate').click();
  assert.equal(await page.locator('#ack-code').textContent(), 'HTTP 503');
  await page.locator('#lang-toggle').click();
  assert.deepEqual(await page.locator('#modes h2').allTextContents(), ['单机版', '集群版']);
  assert.match(await page.locator('.mode-note').textContent(), /不能原地/);
  await checkMemory('cluster', '788,480');
  assert.match(await page.locator('#memory-caption').textContent(), /三个进程/);
  await expectComparison('disk', disk);
  assert.match(await comparison.locator('caption:visible').textContent(), /固定序列配对实测.*两份副本合计占用（2026-12-20）/);
  await comparison.getByRole('button', { name: '写入' }).click();
  assert.match(await comparison.locator('caption:visible').textContent(), /200 万活跃序列/);
  await page.locator('[data-memory="single"]').click();
  await checkMemory('single', '3,147,776');
  assert.match(await page.locator('#ack-status').textContent(), /无法确认/);
  await page.locator('#simulate').click();
  await page.locator('#lang-toggle').click();
  await page.locator('[data-step=query]').click();
  assert.match(await page.locator('pre:visible').textContent(), /job="hourwing-cluster"/);
  await page.locator('[data-step=stop]').click();
  assert.equal(await page.locator('pre:visible').textContent(), 'docker compose stop');
  const nav = page.locator('header nav');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), paths);
  await nav.locator('a[href="/console/"]').click();
  await page.locator('#health-pill', { hasText: 'Healthy' }).waitFor();
  await page.locator('#host-spec-bar').getByText('Cluster offline-test', { exact: true }).waitFor();
  await page.locator('#auto-refresh').uncheck();
  await page.locator('#plot-type').click();
  assert.match(await page.locator('#load-title').textContent(), /Memory/);
  assert.equal(await page.locator('#coverage-map .ok').count(), 64);
  singleNode = true;
  await page.locator('#refresh-btn').click();
  await page.locator('#coverage-tally', { hasText: '8 / 8 ready' }).waitFor();
  assert.equal(await page.locator('#health-pill').textContent(), 'Healthy');
  assert.equal(await page.locator('#alerts').isVisible(), false);
  assert.match(await page.locator('#host-spec-bar').textContent(), /Single node.*RF=1/);
  assert.match(await page.locator('.kpi-sub').first().textContent(), /RF=1 target: 100 copies/);
  assert.match(await page.locator('#tsdb-stats').textContent(), /Target copies \(RF=1\)100/);
  await page.locator('.views a[href="#replicas"]').click();
  await page.locator('.tablet-card').first().waitFor();
  assert.equal(await page.locator('.replica-row').count(), 8);
  assert.equal(await page.locator('.tablet-card.warn').count(), 0);
  await page.locator('#console-lang-toggle').click();
  assert.match(await page.locator('#tablets-summary').textContent(), /RF=1/);
  assert.equal(await page.locator('#coverage-tally').textContent(), '8 / 8 就绪');
  await page.locator('#console-lang-toggle').click();
  await page.locator('.views a[href="#overview"]').click();
  singleNode = false;
  tablets[0].secondary_committed_seq++;
  await page.locator('#refresh-btn').click();
  await page.locator('#health-pill', { hasText: 'Commit positions differ' }).waitFor();
  assert.equal(await page.locator('#coverage-map .different').count(), 1);
  assert.equal(await page.locator('#alerts').textContent(), '1');
  for (const tablet of tablets) {
    delete tablet.primary_caught_up;
    delete tablet.secondary_caught_up;
  }
  await page.locator('#refresh-btn').click();
  await page.locator('#health-pill', { hasText: 'Partial data' }).waitFor();
  assert.equal(await page.locator('#coverage-tally').textContent(), '63 / 64 matching commit positions');
  assert.equal(await page.locator('#coverage-map .different').count(), 1);
  assert.equal(await page.locator('#alerts').textContent(), '1');
  tablets[0].secondary_committed_seq--;
  await page.locator('#refresh-btn').click();
  await page.locator('#coverage-tally', { hasText: '64 / 64 matching commit positions' }).waitFor();
  assert.equal(await page.locator('#coverage-map .unknown').count(), 64);
  assert.equal(await page.locator('#coverage-tally').textContent(), '64 / 64 matching commit positions');
  assert.equal(await page.locator('#alerts').isVisible(), false);
  recovering = true;
  await page.locator('#refresh-btn').click();
  await page.locator('#health-pill', { hasText: 'Degraded' }).waitFor();
  assert.equal(await page.locator('#alerts').textContent(), '1');
  for (const tablet of tablets) {
    tablet.primary_caught_up = true;
    tablet.secondary_caught_up = true;
  }
  await page.locator('#coverage-map .issue').click();
  await page.locator('.tablet-card.warn', { hasText: 'Backfilling' }).waitFor();
  assert.equal(await page.locator('#tablet-filter').inputValue(), '43');
  await page.locator('#tablet-filter').fill('');
  assert.equal(await page.locator('.tablet-card').count(), 24);
  await page.locator('#next').click();
  assert.match(await page.locator('#page-count').textContent(), /25–48/);
  await page.locator('#needs-attention').check();
  assert.equal(await page.locator('.tablet-card').count(), 1);
  await page.locator('.views a[href="#overview"]').click();
  recovering = false;
  stale = true;
  await page.locator('#refresh-btn').click();
  await page.locator('#health-pill', { hasText: 'Stale' }).waitFor();
  await page.locator('#console-lang-toggle').click();
  assert.equal(await page.locator('#health-pill').textContent(), '数据已过期');
  stale = false;
  await page.locator('#refresh-btn').click();
  await page.locator('#health-pill', { hasText: '健康' }).waitFor();
  await page.locator('#console-lang-toggle').click();
  await page.locator('.views a[href="#query"]').click();
  await page.locator('#query-tbody').getByText('hourwing_self_up', { exact: true }).waitFor();
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), paths);
  await page.locator('#console-lang-toggle').click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.equal(await page.locator('#console-title').textContent(), 'offline-test');
  await page.locator('.preset-chip[data-scope="prod-k8s"]').click();
  await page.locator('#query-error', { hasText: '此入口未提供 prod-k8s 的查询路由。' }).waitFor();
  await page.locator('#console-lang-toggle').click();
  await page.locator('.preset-chip[data-scope="prod-edge"]').click();
  await page.locator('#query-tbody').getByText('edge_http_latency_ms', { exact: true }).waitFor();
  await page.locator('.views a[href="#governance"]').click();
  await page.locator('#gov-churn-tbody').getByText('pod', { exact: true }).waitFor();
  assert.match(await page.locator('#gov-sources-tbody').textContent(), /prod:k8s.*2\.2% \/ 10,000/);
  await page.locator('[data-gov-dim="top_tenants"]').click();
  assert.match(await page.locator('#gov-sources-tbody').textContent(), /prod/);
  await page.locator('[data-gov-dim="top_metrics"]').click();
  assert.match(await page.locator('#gov-sources-tbody').textContent(), /http_requests_total/);
  await page.locator('[data-gov-dim="top_labels"]').click();
  assert.match(await page.locator('#gov-sources-tbody').textContent(), /pod/);
  await page.locator('[data-gov-attr="by_product_label"]').click();
  assert.match(await page.locator('#gov-churn-tbody').textContent(), /prod:k8s · pod/);
  await page.locator('#gov-window-select').selectOption('60m');
  await page.locator('#gov-kpi-grid').getByText('Window 60m', { exact: false }).waitFor();
  await page.locator('#console-lang-toggle').click();
  assert.match(await page.locator('#gov-churn-title').textContent(), /Churn 变化标签归因/);
  await page.locator('#console-lang-toggle').click();
  await nav.locator('a[href="/grafana/"]').click();
  assert.equal(await page.title(), 'Grafana fixture');
  await page.goBack();
  await nav.locator('a[href="/blog/"]').click();
  await page.waitForURL(origin + '/blog/');
  await page.locator('.post-card.featured a.post-cta[href="/blog/building-hourwing-with-ai/"]').waitFor();
  await page.locator('.post-card.featured a.post-cta[href="/blog/churn-memory/"]').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  // Verify 00 bilingual engineering log & Figure 3 interactive tabs
  await page.locator('.post-card.featured a.post-cta[href="/blog/building-hourwing-with-ai/"]').click();
  await page.waitForURL(origin + '/blog/building-hourwing-with-ai/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  for (const pane of ['split', 'team', 'early']) {
    await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).click();
    assert.equal(await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator(`#workflow-viz .viz-pane[data-pane="${pane}"]`).isVisible());
  }
  await page.locator('.tools .lang-btn').click();
  await page.waitForURL(origin + '/blog/zh/building-hourwing-with-ai/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  for (const pane of ['split', 'team', 'early']) {
    await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).click();
    assert.equal(await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator(`#workflow-viz .viz-pane[data-pane="${pane}"]`).isVisible());
  }
  await page.locator('.tools .lang-btn').click();
  await page.waitForURL(origin + '/blog/building-hourwing-with-ai/');
  await page.locator('.pager a[href="/blog/"]').click();
  await page.waitForURL(origin + '/blog/');
  await page.locator('.tools .lang-btn').click();
  await page.waitForURL(origin + '/blog/zh/');
  await page.locator('.post-card.featured a.post-cta[href="/blog/zh/building-hourwing-with-ai/"]').waitFor();
  await page.locator('.post-card.featured a.post-cta[href="/blog/zh/churn-memory/"]').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  await page.locator('.post-card.featured a.post-cta[href="/blog/zh/churn-memory/"]').click();
  await page.waitForURL(origin + '/blog/zh/churn-memory/');
  await page.locator('#vis-bars .bar-row').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  await page.locator('.tools .lang-btn').click();
  await page.waitForURL(origin + '/blog/churn-memory/');
  await page.locator('#vis-bars .bar-row').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  // Verify T1–T5 interactive tabs and B1a/B1b signed bar zero-axis & tick alignment
  await page.locator('[data-viz="t1"] .viz-tabs button[data-pane="hashmap"]').click();
  assert.ok(await page.locator('[data-viz="t1"] .viz-pane[data-pane="hashmap"]').isVisible());
  for (const mode of ['multi', 'same']) {
    await page.locator(`.chooser button[data-mode="${mode}"]`).click();
    const check = await page.locator('#vis-bars .bar-group').first().evaluate(group => {
      const svg = group.querySelector('svg.bar-svg');
      const negBar = svg.querySelector('rect[data-sign="neg"]');
      const zero = svg.querySelector('line[data-role="zero"]');
      const zeroTick = group.querySelector('.axis-tick.zero');
      const svgBox = svg.getBoundingClientRect();
      const tickBox = zeroTick.getBoundingClientRect();
      const zeroPx = svgBox.left + (parseFloat(zero.getAttribute('x1')) / 400) * svgBox.width;
      const tickCenterPx = tickBox.left + tickBox.width / 2;
      const x = parseFloat(negBar.getAttribute('x'));
      const w = parseFloat(negBar.getAttribute('width'));
      const zx = parseFloat(zero.getAttribute('x1'));
      return { x, right: x + w, zx, tickDelta: Math.abs(zeroPx - tickCenterPx) };
    });
    assert.ok(check.x < check.zx && check.right <= check.zx + 1e-6, 'Negative bar crossed zero axis: ' + JSON.stringify(check));
    assert.ok(check.tickDelta <= 2, '0% tick misaligned with SVG zero line: ' + JSON.stringify(check));
  }
  await page.goto(origin + '/bench/');
  await page.locator('#stages tr').first().waitFor();
  assert.equal(await page.locator('#stages tr').count(), 7);
  assert.equal(await page.locator('#write-latency').textContent(), data.during_joins.write.p99_ms.toFixed(2) + ' ms');
  await page.locator('[data-percentile=p50_ms]').click();
  assert.equal(await page.locator('.bar-row:first-child .point.write').textContent(), data.stages[0].write.p50_ms.toFixed(2));
  await page.locator('.bar-row').nth(3).click();
  assert.equal(await page.locator('#distribution meter').count(), 5);
  await page.locator('#bench-lang-toggle').click();
  assert.equal(await page.locator('.bar-row[aria-pressed=true] .axis').textContent(), '4 → 5');
  assert.equal(await page.locator('#distribution meter').count(), 5);
  await page.locator('#bench-lang-toggle').click();
  assert.deepEqual(requests, []);
  const start = page.locator('#visitor-start');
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
  evolution = structuredClone(data);
  evolution.during_joins.write.p99_ms = 207.4;
  await page.reload();
  for (const language of ['en', 'zh']) {
    await page.getByText('207.40 ms', { exact: true }).waitFor();
    assert.equal(await page.locator('#verified').textContent(), data.verified_points.toLocaleString('en-US'));
    await page.locator('#lang-toggle').click();
  }
  for (const missing of [null, { ...data, schema_version: 1 }, { ...data, during_joins: {} }]) {
    evolution = missing;
    await page.goto(origin);
    await page.locator('#bench-error').waitFor();
    assert.ok(await page.locator('#results').isHidden());
    await page.goto(origin + '/bench/');
    await page.locator('#evo-error').waitFor();
    assert.ok(await page.locator('#report').isHidden());
  }
  evolution = data;
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const site of publicOrigins) {
      for (const [path, ready] of [['/', '#results'], ['/bench/', '#report'], ['/console/', '#coverage-tally strong']]) {
        await page.goto(site + path + '?lang=en');
        await page.locator(ready).first().waitFor();
        const filings = page.locator('.site-footer #site-filings');
        const links = filings.locator('a');
        const icpLink = filings.locator('a[data-filing="icp"]');
        const psbLink = filings.locator('a[data-filing="psb"]');
        const psbIcon = psbLink.locator('img.filing-icon');
        for (const language of ['en', 'zh-CN']) {
          assert.equal(await page.locator('html').getAttribute('lang'), language);
          assert.ok(await filings.isVisible(), 'Filings should be visible on ' + site + path);
          assert.equal(await links.count(), 2, 'Both ICP and PSB filings should render on ' + site + path);
          assert.ok(await icpLink.isVisible());
          assert.equal(await icpLink.innerText(), '粤ICP备2026208134号-1');
          assert.equal(await icpLink.getAttribute('href'), 'https://beian.miit.gov.cn/');
          assert.equal(await icpLink.getAttribute('target'), '_blank');
          assert.equal(await icpLink.getAttribute('rel'), 'noopener noreferrer');
          assert.equal(await icpLink.getAttribute('lang'), 'zh-CN');
          assert.ok(await psbLink.isVisible());
          assert.equal(await psbLink.innerText(), '粤公网安备44030002021539号');
          assert.equal(await psbLink.getAttribute('href'), 'https://beian.mps.gov.cn/#/query/webSearch?code=44030002021539');
          assert.equal(await psbLink.getAttribute('target'), '_blank');
          assert.equal(await psbLink.getAttribute('rel'), 'noopener noreferrer');
          assert.equal(await psbLink.getAttribute('lang'), 'zh-CN');
          assert.equal(await psbIcon.getAttribute('src'), '/brand/mps-beian.png');
          assert.ok(await psbIcon.evaluate(img => img.complete && img.naturalWidth > 0),
            'PSB badge icon should load on ' + site + path);
          const icp = await icpLink.boundingBox();
          const psb = await psbLink.boundingBox();
          assert.ok(icp.x >= 0 && icp.x + icp.width <= width,
            'ICP link overflows viewport on ' + site + path + ' at ' + width + 'px');
          assert.ok(psb.x >= 0 && psb.x + psb.width <= width,
            'PSB link overflows viewport on ' + site + path + ' at ' + width + 'px');
          if (path === '/' && width >= 768) {
            const brand = await page.locator('.site-footer .brand').boundingBox();
            assert.ok(icp.x >= brand.x + brand.width && psb.x >= icp.x + icp.width && psb.x + psb.width <= width);
            assert.ok(Math.abs(brand.y + brand.height / 2 - icp.y - icp.height / 2) < 1,
              'Footer brand and ICP link should share a row at ' + width + 'px');
            assert.ok(Math.abs(icp.y + icp.height / 2 - psb.y - psb.height / 2) < 1,
              'Footer ICP and PSB links should share a row at ' + width + 'px');
          }
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            'Public page overflows at ' + site + path + ' ' + width + 'px ' + language);
          await page.locator('.lang-btn').click();
        }
      }
    }
    for (const [path, ready] of [['/', '#results'], ['/bench/', '#report'], ['/console/', '#coverage-tally strong'],
      ['/console/#query', '#query-tbody tr'], ['/console/#replicas', '.tablet-card'], ['/console/#governance', '#gov-churn-tbody tr'],
      ['/blog/', '.post-card.featured'], ['/blog/zh/', '.post-card.featured'],
      ['/blog/building-hourwing-with-ai/', '#workflow-viz'], ['/blog/zh/building-hourwing-with-ai/', '#workflow-viz'],
      ['/blog/churn-memory/', '#vis-bars .bar-row'], ['/blog/zh/churn-memory/', '#vis-bars .bar-row']]) {
      await page.goto(origin + path);
      await page.locator(ready).first().waitFor();
      assert.ok(await page.locator('#site-filings').isHidden(),
        'Filings must stay hidden on non-public origin ' + path);
      const isBlog = path.startsWith('/blog/');
      for (const language of (isBlog ? ['single'] : ['en', 'zh'])) {
        if (path === '/') {
          for (const period of ['days', 'day']) {
            await growth.locator('[data-period=' + period + ']').click();
            assert.ok(await growth.evaluate(section => section.scrollWidth <= section.clientWidth),
              'History comparison overflows at ' + width + 'px ' + language);
          }
          for (const mode of ['cluster', 'single']) {
            await page.locator('[data-memory="' + mode + '"]').click();
            assert.ok(await page.locator('#memory').evaluate(section =>
              section.scrollWidth <= section.clientWidth && section.querySelector('svg').clientWidth > 0
            ), 'Memory section overflows at ' + width + 'px ' + language + ' ' + mode);
          }
          for (const mode of ['pushdown', 'freshness']) {
            await alerting.locator('[data-alerting="' + mode + '"]').click();
            assert.ok(await alerting.evaluate(section => section.scrollWidth <= section.clientWidth),
              'Alerting section overflows at ' + width + 'px ' + language + ' ' + mode);
          }
          for (const mode of ['tenants', 'disk', 'ingest']) {
            await comparison.locator('[data-comparison="' + mode + '"]').click();
            assert.ok(await comparison.evaluate(section => section.scrollWidth <= section.clientWidth),
              'Comparison overflows at ' + width + 'px ' + language + ' ' + mode);
          }
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'Page overflows at ' + path + ' ' + width + 'px ' + language);
        if (!isBlog) await page.locator('.lang-btn').click();
      }
    }
  }
  // Unified site-wide language behavior under a zh-CN browser locale:
  // default EN everywhere, cross-page sync across /, /bench/, /console/, and /blog/*.
  const zhContext = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block' });
  try {
    await zhContext.route('**/*', routeHandler);
    const zhPage = await zhContext.newPage();
    zhPage.setDefaultTimeout(7000);
    zhPage.on('pageerror', error => failures.push('zhContext: ' + error.message));

    // 1. Clean localStorage always defaults to English even with zh-CN browser locale.
    await zhPage.goto(origin + '/');
    await zhPage.locator('#results').waitFor();
    await zhPage.evaluate(() => localStorage.clear());
    for (const [path, ready, blogSel] of [
      ['/', '#results', 'header nav a[data-blog-link]'],
      ['/bench/', '#report', '#blog-link'],
      ['/console/', '#coverage-tally strong', 'header nav a[data-blog-link]'],
      ['/blog/', '.post-card.featured a.post-cta[href="/blog/churn-memory/"]', null],
    ]) {
      await zhPage.goto(origin + path);
      await zhPage.locator(ready).first().waitFor();
      assert.equal(new URL(zhPage.url()).pathname, path, 'Clean storage must not redirect ' + path);
      assert.equal(await zhPage.locator('html').getAttribute('lang'), 'en', 'Default lang must be en on ' + path);
      if (blogSel) {
        assert.equal(await zhPage.locator(blogSel).getAttribute('href'), '/blog/');
        assert.equal(await zhPage.locator(blogSel).textContent(), 'Blog');
      }
    }

    // 2. Switching to zh on / syncs Blog nav href, /blog/ auto-redirect, /bench/, and /console/.
    await zhPage.goto(origin + '/');
    await zhPage.locator('#results').waitFor();
    await zhPage.locator('#lang-toggle').click();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').getAttribute('href'), '/blog/zh/');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').textContent(), '博客');

    await zhPage.goto(origin + '/blog/');
    await zhPage.waitForURL(origin + '/blog/zh/');
    await zhPage.locator('.post-card.featured a.post-cta[href="/blog/zh/churn-memory/"]').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');

    await zhPage.goto(origin + '/blog/churn-memory/#lesson5');
    await zhPage.waitForURL(origin + '/blog/zh/churn-memory/#lesson5');
    await zhPage.locator('#vis-bars .bar-row').first().waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');

    await zhPage.goto(origin + '/blog/building-hourwing-with-ai/#collide');
    await zhPage.waitForURL(origin + '/blog/zh/building-hourwing-with-ai/#collide');
    await zhPage.locator('#workflow-viz').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');

    await zhPage.goto(origin + '/bench/');
    await zhPage.locator('#report').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.locator('#blog-link').getAttribute('href'), '/blog/zh/');
    assert.equal(await zhPage.locator('#blog-link').textContent(), '博客');

    await zhPage.goto(origin + '/console/');
    await zhPage.locator('#coverage-tally strong').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').getAttribute('href'), '/blog/zh/');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').textContent(), '博客');

    // 3. Clicking EN on /blog/zh/churn-memory/ persists en and returns to / in en.
    await zhPage.goto(origin + '/blog/zh/churn-memory/');
    await zhPage.locator('#vis-bars .bar-row').first().waitFor();
    await zhPage.locator('.tools .lang-btn').click();
    await zhPage.waitForURL(origin + '/blog/churn-memory/');
    await zhPage.locator('#vis-bars .bar-row').first().waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'en');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');

    await zhPage.goto(origin + '/');
    await zhPage.locator('#results').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'en');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').getAttribute('href'), '/blog/');

    // 4. Direct visit to /blog/zh/ with empty storage stays on zh without looping,
    // and clicking Chinese top-nav Home preserves zh on /.
    await zhPage.evaluate(() => localStorage.clear());
    await zhPage.goto(origin + '/blog/zh/');
    await zhPage.locator('.post-card.featured a.post-cta[href="/blog/zh/churn-memory/"]').waitFor();
    assert.equal(new URL(zhPage.url()).pathname, '/blog/zh/');
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    await zhPage.locator('header nav a[href="/"]').click();
    await zhPage.waitForURL(origin + '/');
    await zhPage.locator('#results').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');

    // 5. Explicit ?lang= overrides on blog pages persist preference and preserve hash.
    await zhPage.goto(origin + '/blog/?lang=en');
    await zhPage.locator('.post-card.featured a.post-cta[href="/blog/churn-memory/"]').waitFor();
    assert.equal(new URL(zhPage.url()).pathname, '/blog/');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');

    await zhPage.goto(origin + '/blog/?lang=zh#upcoming-title');
    await zhPage.waitForURL(origin + '/blog/zh/#upcoming-title');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');

    await zhPage.goto(origin + '/blog/zh/churn-memory/?lang=en#bench');
    await zhPage.waitForURL(origin + '/blog/churn-memory/#bench');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');

    await zhPage.goto(origin + '/blog/building-hourwing-with-ai/?lang=zh#workflow');
    await zhPage.waitForURL(origin + '/blog/zh/building-hourwing-with-ai/#workflow');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');

    await zhPage.goto(origin + '/blog/zh/building-hourwing-with-ai/?lang=en#start');
    await zhPage.waitForURL(origin + '/blog/building-hourwing-with-ai/#start');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');
  } finally {
    await zhContext.close();
  }

  assert.deepEqual(failures, []);
  console.log('Passed navigation, responsive layouts, RF=2 simulation, replica states, query scopes, measurements and visitor runs.');
} finally {
  await browser.close();
}
