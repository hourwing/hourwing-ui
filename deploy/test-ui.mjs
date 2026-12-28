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
  ['/roadmap/', 'roadmap/index.html'], ['/roadmap/roadmap.css', 'roadmap/roadmap.css'],
  ['/roadmap/roadmap.js', 'roadmap/roadmap.js'], ['/roadmap/data.json', 'roadmap/data.json'],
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
  let evolutionRequests = 0;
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
        evolutionRequests++;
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
  await page.locator('#modes').waitFor();
  assert.ok(await page.locator('#site-filings').isHidden());
  assert.equal(evolutionRequests, 0, 'Homepage must not fetch /bench/api/evolution');
  const publicNavPaths = ['/', '/roadmap/', '/blog/'];
  const publicZhNavPaths = ['/', '/roadmap/', '/blog/zh/'];
  const consolePaths = ['/', '/bench/', '/console/', '/blog/', '/grafana/'];
  const nav = page.locator('header nav');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicNavPaths);
  const heroBlogCta = page.locator('.hero a.button[data-blog-link]');
  assert.equal(await heroBlogCta.getAttribute('href'), '/blog/');
  assert.equal(await heroBlogCta.textContent(), 'Read the Blog');
  for (const removed of ['#scale', '#history', '.rate', '#alerting', '#compare', '#memory', '#victoriametrics', '#results', '#bench-error']) {
    assert.equal(await page.locator(removed).count(), 0, 'Outdated section must be removed: ' + removed);
  }
  assert.deepEqual(await page.locator('#modes h2').allTextContents(), ['Single node', 'Cluster']);
  assert.match(await page.locator('#modes a').first().getAttribute('href'), /#single-node-mode$/);
  assert.equal(await page.locator('#modes a').last().getAttribute('href'), '#quickstart');
  assert.match(await page.locator('.mode-note').textContent(), /cannot convert/);
  assert.equal(await page.locator('.hero #simulate').count(), 0);
  const faqText = await page.locator('.faq').textContent();
  for (const staleClaim of ['240885db', '5.87', '10.4×', '0-refusal', 'ten million']) {
    assert.ok(!faqText.includes(staleClaim), 'Stale FAQ claim should be removed: ' + staleClaim);
  }
  assert.equal(await page.locator('.faq a[href="/roadmap/"]').count(), 2);
  assert.equal(await page.locator('#ack-code').textContent(), 'HTTP 204');
  assert.equal(await page.locator('.pillars .pillar').count(), 3, 'Homepage must explain Hourwing in three pillars');
  assert.equal(await page.locator('a[data-blog-post="churn-memory"]').getAttribute('href'), '/blog/churn-memory/');
  await page.locator('#simulate').click();
  assert.equal(await page.locator('#ack-code').textContent(), 'HTTP 503');
  assert.equal(await page.locator('#architecture').getAttribute('data-state'), 'refused');
  await page.locator('#lang-toggle').click();
  assert.equal(await page.locator('a[data-blog-post="churn-memory"]').getAttribute('href'), '/blog/zh/churn-memory/');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicZhNavPaths);
  assert.equal(await heroBlogCta.getAttribute('href'), '/blog/zh/');
  assert.equal(await heroBlogCta.textContent(), '阅读博客');
  assert.deepEqual(await page.locator('#modes h2').allTextContents(), ['单机版', '集群版']);
  assert.match(await page.locator('.mode-note').textContent(), /不能原地/);
  assert.match(await page.locator('#ack-status').textContent(), /无法确认/);
  await page.locator('#simulate').click();
  await page.locator('#lang-toggle').click();
  assert.equal(await heroBlogCta.getAttribute('href'), '/blog/');
  await page.locator('[data-step=query]').click();
  assert.match(await page.locator('pre:visible').textContent(), /job="hourwing-cluster"/);
  await page.locator('[data-step=stop]').click();
  assert.equal(await page.locator('pre:visible').textContent(), 'docker compose stop');
  await heroBlogCta.click();
  await page.waitForURL(origin + '/blog/');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicNavPaths);
  await page.goto(origin + '/console/');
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
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), consolePaths);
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
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  // Verify formal left-sidebar multi-collection publication shell on EN /blog/
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await page.locator('.track-guide').count(), 0, 'Old dual-card track-guide must be removed');
  assert.ok(await page.locator('aside.blog-sidebar').isVisible(), 'Left sidebar must be visible on desktop');
  assert.ok(await page.locator('details.mobile-blog-nav').isHidden(), 'Mobile nav must be hidden on desktop');
  {
    const sb = await page.locator('aside.blog-sidebar').boundingBox();
    const feed = await page.locator('main.blog-feed').boundingBox();
    assert.ok(sb && feed && sb.x + sb.width <= feed.x, 'Sidebar and feed must not overlap on desktop');
  }
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 2);
  assert.equal(await page.locator('.planned-row:not([hidden])').count(), 3);
  assert.equal(await page.locator('.entry-row[data-collection="engineering-log"] a.post-cta[href="/blog/building-hourwing-with-ai/"]').count(), 1);
  assert.equal(await page.locator('.entry-row[data-collection="storage-internals"] a.post-cta[href="/blog/churn-memory/"]').count(), 1);
  assert.deepEqual(await page.locator('.entry-row .entry-readtime').allTextContents(), ['18 min read', '40 min read']);
  // Test interactive collection filtering on EN /blog/
  await page.locator('aside.blog-sidebar button[data-filter-collection="engineering-log"]').click();
  assert.equal(new URL(page.url()).hash, '#engineering-log');
  assert.equal(await page.locator('#blog-feed-title').textContent(), 'Engineering Log');
  assert.ok(await page.locator('#blog-filter-strip').isVisible());
  assert.match(await page.locator('#blog-filter-label').textContent(), /^Showing.*Engineering Log.*1 post$/);
  assert.equal((await page.locator('#blog-filter-reset').textContent()).trim().startsWith('Clear filter'), true);
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 1);
  assert.equal(await page.locator('.planned-row:not([hidden])').count(), 1);
  await page.locator('aside.blog-sidebar button[data-filter-collection="storage-internals"]').click();
  assert.equal(new URL(page.url()).hash, '#storage-internals');
  assert.equal(await page.locator('#blog-feed-title').textContent(), 'Storage Internals');
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 1);
  assert.equal(await page.locator('.planned-row:not([hidden])').count(), 2);
  await page.locator('aside.blog-sidebar button[data-filter-collection="all"]').click();
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(await page.locator('#blog-feed-title').textContent(), 'Engineering Blog');
  assert.ok(await page.locator('#blog-filter-strip').isHidden());
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 2);
  assert.equal(await page.locator('.planned-row:not([hidden])').count(), 3);
  // Verify direct #engineering-log hash deep link
  await page.goto(origin + '/blog/#engineering-log');
  await page.locator('.entry-row[data-collection="engineering-log"]').waitFor();
  assert.equal(await page.locator('#blog-feed-title').textContent(), 'Engineering Log');
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 1);
  await page.locator('#blog-filter-reset').click();
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 2);
  // Collection pills in entry metadata double as filter links
  await page.locator('.entry-row[data-collection="storage-internals"] a.entry-collection-pill').click();
  await page.waitForURL(origin + '/blog/#storage-internals');
  await page.locator('#blog-filter-strip:not([hidden])').waitFor();
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 1);
  assert.equal(await page.locator('#blog-feed-title').textContent(), 'Storage Internals');
  await page.locator('#blog-filter-reset').click();
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 2);

  // Verify Issue #01 bilingual engineering log, 3-column shell, left sidebar highlight, breadcrumb, pager, & Figure 3 tabs
  await page.locator('.entry-row[data-collection="engineering-log"] a.post-cta[href="/blog/building-hourwing-with-ai/"]').click();
  await page.waitForURL(origin + '/blog/building-hourwing-with-ai/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicNavPaths);
  assert.ok(await page.locator('aside.blog-sidebar').isVisible());
  assert.ok(await page.locator('nav.article-toc').isVisible());
  {
    const sb = await page.locator('aside.blog-sidebar').boundingBox();
    const main = await page.locator('main.article-main').boundingBox();
    const toc = await page.locator('nav.article-toc').boundingBox();
    assert.ok(sb && main && toc && sb.x + sb.width <= main.x && main.x + main.width <= toc.x,
      'Article 3-column shell columns must not overlap at 1440px');
  }
  assert.equal(await page.locator('aside.blog-sidebar a.sidebar-post.is-active[aria-current="page"]').getAttribute('href'),
    '/blog/building-hourwing-with-ai/');
  assert.equal(await page.locator('.series-bar a[href="/blog/#engineering-log"]').count(), 1);
  assert.equal(await page.locator('.article-pager a[href="/blog/#engineering-log"]').count(), 1);
  assert.equal(await page.locator('.article-pager .pager-card.is-upcoming').count(), 1);
  assert.equal(await page.locator('.article-pager a.pager-companion[href="/blog/churn-memory/"]').count(), 1);
  for (const pane of ['split', 'team', 'early']) {
    await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).click();
    assert.equal(await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator(`#workflow-viz .viz-pane[data-pane="${pane}"]`).isVisible());
  }
  await page.locator('.tools .lang-btn').click();
  await page.waitForURL(origin + '/blog/zh/building-hourwing-with-ai/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicZhNavPaths);
  assert.equal(await page.locator('aside.blog-sidebar a.sidebar-post.is-active[aria-current="page"]').getAttribute('href'),
    '/blog/zh/building-hourwing-with-ai/');
  assert.equal(await page.locator('.series-bar a[href="/blog/zh/#engineering-log"]').count(), 1);
  assert.equal(await page.locator('.article-pager a[href="/blog/zh/#engineering-log"]').count(), 1);
  assert.equal(await page.locator('.article-pager .pager-card.is-upcoming').count(), 1);
  assert.equal(await page.locator('.article-pager a.pager-companion[href="/blog/zh/churn-memory/"]').count(), 1);
  for (const pane of ['split', 'team', 'early']) {
    await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).click();
    assert.equal(await page.locator(`#workflow-viz .viz-tabs button[data-pane="${pane}"]`).getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator(`#workflow-viz .viz-pane[data-pane="${pane}"]`).isVisible());
  }
  // Clicking another article in left sidebar navigates directly while preserving ZH language
  await page.locator('aside.blog-sidebar a.sidebar-post[href="/blog/zh/churn-memory/"]').click();
  await page.waitForURL(origin + '/blog/zh/churn-memory/');
  await page.locator('#vis-bars .bar-row').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.equal(await page.locator('aside.blog-sidebar a.sidebar-post.is-active[aria-current="page"]').getAttribute('href'),
    '/blog/zh/churn-memory/');
  await page.locator('aside.blog-sidebar a.sidebar-overview-link[href="/blog/zh/"]').click();
  await page.waitForURL(origin + '/blog/zh/');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicZhNavPaths);
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  // Test interactive collection filtering on ZH /blog/zh/
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 2);
  await page.locator('aside.blog-sidebar button[data-filter-collection="engineering-log"]').click();
  assert.equal(await page.locator('#blog-feed-title').textContent(), '工程手记');
  assert.match(await page.locator('#blog-filter-label').textContent(), /^当前筛选：.*工程手记.*1 篇$/);
  assert.equal((await page.locator('#blog-filter-reset').textContent()).trim().startsWith('显示全部'), true);
  assert.deepEqual(await page.locator('.entry-row .entry-readtime').allTextContents(), ['约 18 分钟阅读', '约 40 分钟阅读']);
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 1);
  assert.equal(await page.locator('.planned-row:not([hidden])').count(), 1);
  await page.locator('aside.blog-sidebar button[data-filter-collection="storage-internals"]').click();
  assert.equal(await page.locator('#blog-feed-title').textContent(), '存储内核深潜');
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 1);
  assert.equal(await page.locator('.planned-row:not([hidden])').count(), 2);
  await page.locator('aside.blog-sidebar button[data-filter-collection="all"]').click();
  assert.equal(await page.locator('#blog-feed-title').textContent(), '工程博客');
  assert.equal(await page.locator('.entry-row:not([hidden])').count(), 2);
  assert.equal(await page.locator('.entry-row[data-collection="engineering-log"] a.post-cta[href="/blog/zh/building-hourwing-with-ai/"]').count(), 1);
  assert.equal(await page.locator('.entry-row[data-collection="storage-internals"] a.post-cta[href="/blog/zh/churn-memory/"]').count(), 1);
  await page.locator('.entry-row[data-collection="storage-internals"] a.post-cta[href="/blog/zh/churn-memory/"]').click();
  await page.waitForURL(origin + '/blog/zh/churn-memory/');
  await page.locator('#vis-bars .bar-row').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicZhNavPaths);
  assert.equal(await page.locator('.series-bar a[href="/blog/zh/#storage-internals"]').count(), 1);
  assert.equal(await page.locator('.article-pager a[href="/blog/zh/#storage-internals"]').count(), 1);
  assert.equal(await page.locator('.article-pager .pager-card.is-upcoming').count(), 1);
  assert.equal(await page.locator('.article-pager a.pager-companion[href="/blog/zh/building-hourwing-with-ai/"]').count(), 1);
  await page.locator('.tools .lang-btn').click();
  await page.waitForURL(origin + '/blog/churn-memory/');
  await page.locator('#vis-bars .bar-row').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicNavPaths);
  assert.equal(await page.locator('aside.blog-sidebar a.sidebar-post.is-active[aria-current="page"]').getAttribute('href'),
    '/blog/churn-memory/');
  assert.equal(await page.locator('.series-bar a[href="/blog/#storage-internals"]').count(), 1);
  assert.equal(await page.locator('.article-pager a[href="/blog/#storage-internals"]').count(), 1);
  assert.equal(await page.locator('.article-pager .pager-card.is-upcoming').count(), 1);
  assert.equal(await page.locator('.article-pager a.pager-companion[href="/blog/building-hourwing-with-ai/"]').count(), 1);
  // Clicking another article in left sidebar on EN preserves EN
  await page.locator('aside.blog-sidebar a.sidebar-post[href="/blog/building-hourwing-with-ai/"]').click();
  await page.waitForURL(origin + '/blog/building-hourwing-with-ai/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await page.locator('aside.blog-sidebar a.sidebar-post[href="/blog/churn-memory/"]').click();
  await page.waitForURL(origin + '/blog/churn-memory/');
  await page.locator('#vis-bars .bar-row').first().waitFor();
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

  // Site-wide 1280px / 76px pixel-locked frame & reader-first UX assertions at 1440x900
  await page.setViewportSize({ width: 1440, height: 900 });
  const alignedPages = [
    { path: '/', ready: '#modes', outer: 'main .wrap', kind: 'home' },
    { path: '/roadmap/', ready: '#timeline-list .tl-item', outer: 'main .rm-wrap', kind: 'roadmap' },
    { path: '/blog/', ready: '.entry-row', outer: '.blog-shell', kind: 'index' },
    { path: '/blog/zh/', ready: '.entry-row', outer: '.blog-shell', kind: 'index' },
    { path: '/blog/building-hourwing-with-ai/', ready: '#workflow-viz', outer: '.article-shell', kind: 'article' },
    { path: '/blog/zh/building-hourwing-with-ai/', ready: '#workflow-viz', outer: '.article-shell', kind: 'article' },
    { path: '/blog/churn-memory/', ready: '#vis-bars .bar-row', outer: '.article-shell', kind: 'article' },
    { path: '/blog/zh/churn-memory/', ready: '#vis-bars .bar-row', outer: '.article-shell', kind: 'article' },
  ];
  let refHeader = null;
  let refBrandLeft = null;
  for (const spec of alignedPages) {
    await page.evaluate(() => localStorage.clear());
    await page.goto(origin + spec.path);
    await page.locator(spec.ready).first().waitFor();
    const geom = await page.evaluate(outerSel => {
      const box = sel => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, height: r.height, top: r.top };
      };
      return {
        header: box('.header-inner'),
        brand: box('.site-header .brand'),
        outer: box(outerSel),
        footer: box('.site-footer'),
      };
    }, spec.outer);
    assert.ok(geom.header && geom.brand && geom.outer && geom.footer,
      'Missing frame elements on ' + spec.path + ': ' + JSON.stringify(geom));
    assert.ok(Math.abs(geom.header.width - 1280) <= 1,
      'Expected 1280px header width on ' + spec.path + ', got ' + geom.header.width);
    assert.ok(Math.abs(geom.header.height - 76) <= 1,
      'Expected 76px header height on ' + spec.path + ', got ' + geom.header.height);
    if (!refHeader) {
      refHeader = geom.header;
      refBrandLeft = geom.brand.left;
    } else {
      for (const prop of ['left', 'right', 'width', 'height']) {
        assert.ok(Math.abs(geom.header[prop] - refHeader[prop]) <= 1,
          `.header-inner ${prop} drift on ${spec.path}: ${geom.header[prop]} vs ${refHeader[prop]}`);
      }
      assert.ok(Math.abs(geom.brand.left - refBrandLeft) <= 1,
        `.site-header .brand left drift on ${spec.path}: ${geom.brand.left} vs ${refBrandLeft}`);
    }
    assert.ok(Math.abs(geom.outer.left - geom.header.left) <= 1,
      `${spec.outer} left (${geom.outer.left}) != .header-inner left (${geom.header.left}) on ${spec.path}`);
    assert.ok(Math.abs(geom.outer.right - geom.header.right) <= 1,
      `${spec.outer} right (${geom.outer.right}) != .header-inner right (${geom.header.right}) on ${spec.path}`);
    assert.ok(Math.abs(geom.footer.left - geom.header.left) <= 1,
      `.site-footer left (${geom.footer.left}) != .header-inner left (${geom.header.left}) on ${spec.path}`);
    assert.ok(Math.abs(geom.footer.right - geom.header.right) <= 1,
      `.site-footer right (${geom.footer.right}) != .header-inner right (${geom.header.right}) on ${spec.path}`);

    if (spec.kind === 'roadmap') {
      assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicNavPaths);
      // Layer 1: Top v0.1.0 Current Milestone Board loaded from /roadmap/data.json
      assert.equal(await page.locator('#roadmap-load-error').isHidden(), true);
      assert.equal(await page.locator('#board-done-count').textContent(), '5 / 15 completed');
      assert.equal(await page.locator('#board-tally').textContent(), '0 in progress · 10 up next · 5 completed');
      assert.equal(await page.locator('#board-deferred-tally').textContent(), '1 deferred (excluded)');
      const boardText = await page.locator('#milestone-board').textContent();
      assert.ok(!boardText.includes('33.3%'), 'Milestone board must never display 33.3% pass-rate');
      assert.ok(!boardText.includes('Both share the current integrated regression run.'),
        'Stale joint-run activeNote must not render when in_progress === 0');
      assert.equal(await page.locator('#board-step-bar svg.step-bar-svg rect').count(), 15);
      assert.equal(await page.locator('#board-step-bar svg.step-bar-svg rect.step-seg-done').count(), 5);
      assert.equal(await page.locator('#board-step-bar svg.step-bar-svg rect.step-seg-in-progress').count(), 0);
      assert.equal(await page.locator('#board-step-bar svg.step-bar-svg rect.step-seg-up-next').count(), 10);
      assert.equal(await page.locator('#milestone-board [data-card-id]').count(), 16);
      assert.ok(await page.locator('#board-active-band').isVisible(),
        'Row A should render a calm idle status strip when in_progress === 0');
      assert.equal(await page.locator('#board-active-band').getAttribute('data-state'), 'idle');
      assert.equal(await page.locator('#board-active-band .board-band-title').textContent(), 'Active Now · 0 in progress');
      assert.equal(await page.locator('#board-active-band .board-idle-note').textContent(),
        'No verification runs are currently active; 10 items are queued in Up Next.');
      assert.equal(await page.locator('#board-active-band .board-active-grid').count(), 0);
      assert.equal(await page.locator('#board-active-band .board-band-note').count(), 0);
      assert.equal(await page.locator('#board-active-band [data-status="in_progress"]').count(), 0);
      assert.equal(await page.locator('#board-split-band [data-status="done"]').count(), 5);
      assert.equal(await page.locator('#board-split-band [data-status="up_next"]').count(), 10);
      assert.equal(await page.locator('#board-deferred-strip [data-card-id="tenant-isolation-check"][data-status="deferred"]').count(), 1);
      assert.match(await page.locator('#board-scope-note').textContent(), /dates on Up Next cards are not ETAs/i);

      // Layer 1b: Calm 1h / 1d Progress History strip (baseline anchor + multi-point fixture rendering)
      assert.equal(await page.locator('#history-granularity button[data-history-granularity="daily"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#history-chart svg.history-svg circle.history-dot-milestone').count(), 1);
      assert.equal(await page.locator('#history-chart svg.history-svg polyline').count(), 0,
        'Single baseline snapshot must not fabricate polyline segments');
      assert.match(await page.locator('#history-note').textContent(), /Baseline snapshot recorded at 2026-12-28 16:00 \(UTC\+8\)/);
      await page.locator('#history-granularity button[data-history-granularity="hourly"]').click();
      assert.equal(await page.locator('#history-granularity button[data-history-granularity="hourly"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#history-chart').getAttribute('data-granularity'), 'hourly');
      assert.equal(await page.locator('#history-chart svg.history-svg text.history-axis-label').last().textContent(), '12-28 16:00');
      // Multi-point progressHistory verification (>= 3 hourly & daily points, without mutating data.json)
      await page.evaluate(() => {
        window.__hourwingRoadmap.previewProgressHistory({
          timezone: 'Asia/Shanghai',
          hourly: [
            { ts: '2026-12-28T16:00+08:00', label: '12-28 16:00', milestoneDone: 5, milestoneInProgress: 2, milestoneUpNext: 8, milestoneTotal: 15, maturityScore: 42, maturityMax: 80 },
            { ts: '2026-12-28T17:00+08:00', label: '12-28 17:00', milestoneDone: 6, milestoneInProgress: 2, milestoneUpNext: 7, milestoneTotal: 15, maturityScore: 43, maturityMax: 80 },
            { ts: '2026-12-28T18:00+08:00', label: '12-28 18:00', milestoneDone: 7, milestoneInProgress: 1, milestoneUpNext: 7, milestoneTotal: 15, maturityScore: 44, maturityMax: 80 },
          ],
          daily: [
            { date: '2026-12-28', label: '12-28', milestoneDone: 5, milestoneInProgress: 2, milestoneUpNext: 8, milestoneTotal: 15, maturityScore: 42, maturityMax: 80 },
            { date: '2026-12-29', label: '12-29', milestoneDone: 8, milestoneInProgress: 2, milestoneUpNext: 5, milestoneTotal: 15, maturityScore: 45, maturityMax: 80 },
            { date: '2026-12-30', label: '12-30', milestoneDone: 11, milestoneInProgress: 1, milestoneUpNext: 3, milestoneTotal: 15, maturityScore: 48, maturityMax: 80 },
          ],
        });
      });
      assert.equal(await page.locator('#history-chart svg.history-svg polyline.history-line-milestone').count(), 1);
      assert.equal(await page.locator('#history-chart svg.history-svg polyline.history-line-maturity').count(), 1);
      assert.equal(await page.locator('#history-chart svg.history-svg path.history-area-milestone').count(), 1);
      assert.equal(await page.locator('#history-chart svg.history-svg circle.history-dot-milestone').count(), 3);
      assert.match(await page.locator('#history-note').textContent(), /3 hourly \(1h\) snapshots.*7 \/ 15 completed \(\+2\)/);
      await page.locator('#history-granularity button[data-history-granularity="daily"]').click();
      assert.equal(await page.locator('#history-chart').getAttribute('data-granularity'), 'daily');
      assert.equal(await page.locator('#history-chart svg.history-svg polyline.history-line-milestone').count(), 1);
      assert.equal(await page.locator('#history-chart svg.history-svg circle.history-dot-milestone').count(), 3);
      assert.match(await page.locator('#history-note').textContent(), /3 daily \(1d\) snapshots.*11 \/ 15 completed \(\+6\)/);
      await page.evaluate(() => window.__hourwingRoadmap.resetProgressHistory());
      assert.equal(await page.locator('#history-chart svg.history-svg polyline').count(), 0);
      assert.equal(await page.locator('#history-chart svg.history-svg circle.history-dot-milestone').count(), 1);

      assert.equal(await page.locator('#maturity-pct').textContent(), '52.5%');
      assert.equal(await page.locator('#maturity-fraction').textContent(), '42 / 80');
      assert.match(await page.locator('#maturity-caveat-pill').textContent(), /Engineering maturity estimate/);
      assert.match(await page.locator('#maturity-panel-sub').textContent(), /^Latest activity 2026-12-28/);
      assert.equal(await page.locator('#maturity-tracks details.track-row').count(), 5);
      assert.equal(await page.locator('#maturity-tracks details.track-row .subitem-row').count(), 20);
      assert.equal(await page.locator('#maturity-tracks details.track-row[open]').count(), 0);
      assert.equal(await page.locator('#maturity-tracks svg.m-bar rect.m-bar-fill').count(), 5);
      assert.equal(await page.locator('#maturity-tracks svg.m-bar rect.m-bar-delta').count(), 0,
        'First baseline snapshot must not show fake score delta segments');
      assert.equal(await page.locator('#maturity-tracks .track-delta-chip').count(), 0,
        'First baseline snapshot must not show fake score delta chips');
      assert.ok(await page.locator('#maturity-total-delta').isHidden(),
        'First baseline snapshot must hide total score delta');
      assert.match(await page.locator('#baseline-control .baseline-pill').textContent(),
        /2026-12-28 initial/);
      assert.equal(await page.locator('#maturity-tracks details[data-track="m4-multi-signal"] .track-updated').textContent(),
        '12-28 · Design update');
      assert.equal(await page.locator('#maturity-tracks details[data-track="m1-production"] .subitem-row[data-activity-kind="none"] .subitem-date').textContent(),
        'No updates yet');
      assert.equal(await page.locator('#maturity-tracks details[data-track="m1-preview"] .subitem-row[data-area-id="tenant-isolation"] .activity-tag').textContent(),
        'Validation blocked');
      assert.equal(await page.locator('#maturity-tracks details[data-track="m1-preview"] .subitem-row[data-area-id="preview-readiness"][data-activity-kind="blocked"] .activity-tag').textContent(),
        'Blocked');
      assert.equal(await page.locator('#maturity-summary-table').count(), 0,
        'Duplicate 6-row summary table below dashboard must be removed');
      assert.equal(await page.locator('#maturity-rubric .rubric-item').count(), 5);

      // Multi-baseline delta comparison infrastructure verification (zero fake deltas on live 1-snapshot state)
      await page.evaluate(() => {
        const current = window.__hourwingRoadmap.getSnapshots()[0];
        const prior = {
          id: '2026-12-21',
          date: '2026-12-21',
          label: { en: '2026-12-21 (Prior)', zh: '2026-12-21（上期）' },
          scores: { ...current.scores, 'high-cardinality-memory': 2, 's3-archival-tiered': 1 },
        };
        window.__hourwingRoadmap.previewSnapshots([prior, current]);
      });
      assert.equal(await page.locator('#baseline-compare-select').count(), 1);
      assert.ok(await page.locator('#maturity-total-delta').isVisible());
      assert.match(await page.locator('#maturity-total-delta').textContent(), /^\+2 \(\+2\.5%\)$/);
      assert.equal(await page.locator('#maturity-tracks svg.m-bar rect.m-bar-delta').count(), 2,
        'Dual-segment delta SVG bars must render for the 2 tracks with score gains');
      assert.equal(await page.locator('#maturity-tracks .track-delta-chip').count(), 2);
      await page.locator('#baseline-compare-select').selectOption('none');
      assert.ok(await page.locator('#maturity-total-delta').isHidden());
      assert.equal(await page.locator('#maturity-tracks svg.m-bar rect.m-bar-delta').count(), 0);
      await page.evaluate(() => window.__hourwingRoadmap.resetSnapshots());
      assert.equal(await page.locator('#baseline-compare-select').count(), 0);
      assert.ok(await page.locator('#maturity-total-delta').isHidden());
      assert.equal(await page.locator('#maturity-tracks svg.m-bar rect.m-bar-delta').count(), 0);

      // Dashboard quick filter bar: All 20 -> Active now 0 -> Active (7d) 16 -> Open (<4/4) 16 -> All 20
      assert.equal(await page.locator('#dashboard-filters button[data-dash-filter]').count(), 4);
      assert.deepEqual(
        await page.locator('#dashboard-filters button[data-dash-filter]').evaluateAll(btns => btns.map(b => b.dataset.dashFilter)),
        ['all', 'active-now', 'recent-7d', 'needs-attention']
      );
      assert.ok(await page.locator('#dashboard-filter-status').isHidden());
      await page.locator('#dashboard-filters button[data-dash-filter="active-now"]').click();
      assert.equal(await page.locator('#dashboard-filters button[data-dash-filter="active-now"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#dashboard-filters button[data-dash-filter="active-now"] .dash-filter-count').textContent(), '0');
      assert.equal(await page.locator('#maturity-tracks details.track-row').count(), 0);
      assert.equal(await page.locator('#maturity-tracks .subitem-row').count(), 0);
      assert.ok(await page.locator('#maturity-tracks .maturity-empty').isVisible());
      assert.match(await page.locator('#maturity-tracks .maturity-empty').textContent(),
        /No areas have active verification runs right now/);
      assert.equal(await page.locator('#toggle-all-tracks').isDisabled(), true);
      assert.equal(
        await page.locator('#dashboard-filter-status').textContent(),
        'Showing 0 of 20 areas · No active checks or regressions underway right now.'
      );

      await page.locator('#dashboard-filters button[data-dash-filter="recent-7d"]').click();
      assert.equal(await page.locator('#dashboard-filters button[data-dash-filter="recent-7d"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#toggle-all-tracks').isDisabled(), false);
      assert.equal(await page.locator('#maturity-tracks details.track-row').count(), 4);
      assert.equal(await page.locator('#maturity-tracks details.track-row[open]').count(), 4);
      assert.equal(await page.locator('#maturity-tracks .subitem-row').count(), 16);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="write-path-wal"][data-score="4"][data-active-now="false"]').count(), 1);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="write-path-wal"] .activity-tag').textContent(), 'Targeted check done');
      assert.match(await page.locator('#maturity-tracks .subitem-row[data-area-id="write-path-wal"] .subitem-summary').textContent(),
        /Series-key compression passed single-host checks/);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="crash-recovery"][data-score="3"][data-active-now="false"]').count(), 1);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="crash-recovery"] .activity-tag').textContent(), 'Needs re-check');
      assert.match(await page.locator('#maturity-tracks .subitem-row[data-area-id="crash-recovery"] .subitem-summary').textContent(),
        /Primary failover passed in this run, while expansion writes and node drain still had failures/);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="preview-readiness"][data-score="3"][data-active-now="false"][data-activity-kind="blocked"]').count(), 1);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="preview-readiness"] .activity-tag').textContent(), 'Blocked');
      assert.match(await page.locator('#maturity-tracks .subitem-row[data-area-id="preview-readiness"] .subitem-summary').textContent(),
        /Full parallel regression on the integrated build did not pass/);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-activity-kind="design"]').count(), 0);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-activity-kind="none"]').count(), 0);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-activity-kind="blocked"]').count(), 2);
      assert.match(await page.locator('#dashboard-filter-status').textContent(), /Showing 16 of 20 areas/);

      await page.locator('#dashboard-filters button[data-dash-filter="needs-attention"]').click();
      assert.equal(await page.locator('#maturity-tracks details.track-row').count(), 5);
      assert.equal(await page.locator('#maturity-tracks details.track-row[open]').count(), 5);
      assert.equal(await page.locator('#maturity-tracks .subitem-row').count(), 16);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-score="4"]').count(), 0);
      assert.equal(
        await page.locator('#dashboard-filter-status').textContent(),
        'Showing 16 of 20 areas · Lists areas below 4/4; switch to “Active now” or “Active (7d)” to see current work, including ongoing optimization in verified areas.'
      );

      await page.locator('#dashboard-filters button[data-dash-filter="all"]').click();
      assert.equal(await page.locator('#maturity-tracks details.track-row').count(), 5);
      assert.equal(await page.locator('#maturity-tracks details.track-row[open]').count(), 0);
      assert.equal(await page.locator('#maturity-tracks .subitem-row').count(), 20);
      assert.ok(await page.locator('#dashboard-filter-status').isHidden());

      // Bidirectional Dashboard <-> Timeline jump and highlight linking
      const m1Row = page.locator('#maturity-tracks details[data-track="m1-preview"]');
      await m1Row.locator('summary').click();
      assert.equal(await m1Row.evaluate(el => el.open), true);
      await page.locator('#timeline-filters button[data-category="durability"]').click();
      assert.equal(await page.locator('#timeline-list .tl-item').count(), 3);
      await m1Row.locator('a.subitem-tl-link[data-timeline-target="m-2026-12-20"]').click();
      assert.equal(await page.locator('#timeline-list .tl-item').count(), 12,
        'Jumping to a filtered-out milestone must reset timeline category to all');
      assert.equal(await page.locator('#m-2026-12-20.is-highlighted').count(), 1,
        'Target timeline milestone must receive .is-highlighted class');
      await m1Row.locator('summary').click();
      assert.equal(await m1Row.evaluate(el => el.open), false);
      // Reverse jump: Timeline card -> auto-opens parent track and highlights target sub-item
      await page.locator('#m-2026-12-20 a.tl-back-link[data-area-target="alert-pushdown"]').click();
      assert.equal(await m1Row.evaluate(el => el.open), true,
        'Timeline reverse link must auto-open collapsed parent track');
      assert.equal(await page.locator('#area-alert-pushdown.is-highlighted').count(), 1,
        'Target dashboard sub-item must receive .is-highlighted class');
      await m1Row.locator('summary').click();

      const m2Row = page.locator('#maturity-tracks details[data-track="m2-cold-storage"]');
      await m2Row.locator('summary').click();
      assert.equal(await m2Row.evaluate(el => el.open), true);
      assert.equal(await m2Row.locator('.subitem-row').count(), 2);
      // Expand all / Collapse all toggles all 5 tracks
      await page.locator('#toggle-all-tracks').click();
      assert.equal(await page.locator('#maturity-tracks details.track-row[open]').count(), 5);
      assert.equal(await page.locator('#toggle-all-tracks').getAttribute('aria-expanded'), 'true');
      await page.locator('#toggle-all-tracks').click();
      assert.equal(await page.locator('#maturity-tracks details.track-row[open]').count(), 0);
      assert.equal(await page.locator('#toggle-all-tracks').getAttribute('aria-expanded'), 'false');
      // Timeline milestones, filters, and sort toggle
      assert.equal(await page.locator('#timeline-list .tl-item').count(), 12);
      assert.equal(await page.locator('#timeline-list .tl-item').first().getAttribute('data-date'), '2026-12-28');
      assert.equal(await page.locator('#timeline-list .tl-item').last().getAttribute('data-date'), '2026-11-09');
      assert.equal(await page.locator('#timeline-count').textContent(), 'Showing 12 of 12 milestones');
      for (const [cat, expected] of [['durability', 3], ['scale', 4], ['promql', 3], ['governance', 2], ['all', 12]]) {
        await page.locator(`#timeline-filters button[data-category="${cat}"]`).click();
        assert.equal(await page.locator('#timeline-list .tl-item').count(), expected);
        assert.equal(await page.locator('#timeline-count').textContent(), `Showing ${expected} of 12 milestones`);
      }
      await page.locator('#timeline-sort-btn').click();
      assert.equal(await page.locator('#timeline-sort-btn').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#timeline-list .tl-item').first().getAttribute('data-date'), '2026-11-09');
      assert.equal(await page.locator('#timeline-list .tl-item').last().getAttribute('data-date'), '2026-12-28');
      // Language toggle updates BOTH maturity dashboard (dates/tags/summaries) and timeline & persists preference
      await m2Row.locator('summary').click();
      await page.locator('#lang-toggle').click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
      assert.equal(await page.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');
      assert.equal(await page.locator('#roadmap-title').textContent(), '产品进展与演进路线');
      assert.equal(await page.locator('#board-done-count').textContent(), '已完成 5 / 15 项');
      assert.equal(await page.locator('#board-tally').textContent(), '进行中 0 · 待验证 10 · 已完成 5');
      assert.equal(await page.locator('#board-deferred-tally').textContent(), '另 1 项延期不计分母');
      assert.equal(await page.locator('#board-active-band .board-band-title').textContent(), '此刻进行中 · 0 项');
      assert.equal(await page.locator('#board-active-band .board-idle-note').textContent(),
        '当前无正在执行的验证，10 项处于待验证队列中。');
      const boardTextZh = await page.locator('#milestone-board').textContent();
      assert.ok(!boardTextZh.includes('33.3%'));
      assert.ok(!boardTextZh.includes('两张进行中共用同一轮整合回归'));
      assert.match(await page.locator('#history-note').textContent(), /首期快照记录于 2026-12-28 16:00（北京时间）/);
      assert.match(await page.locator('#board-scope-note').textContent(), /日期为完成日或最近实质更新日/);
      assert.equal(await page.locator('#maturity-pct').textContent(), '52.5%');
      assert.equal(await page.locator('#maturity-fraction').textContent(), '42 / 80 分');
      assert.match(await page.locator('#maturity-caveat-pill').textContent(), /研发阶段估计/);
      assert.match(await page.locator('#maturity-panel-sub').textContent(), /^最近动态 2026-12-28/);
      assert.match(await page.locator('#baseline-control .baseline-pill').textContent(), /2026-12-28 首期/);
      assert.equal(await page.locator('#maturity-tracks details[data-track="m4-multi-signal"] .track-updated').textContent(),
        '12-28 · 仅设计');
      assert.equal(await page.locator('#maturity-tracks details[data-track="m1-production"] .subitem-row[data-activity-kind="none"] .subitem-date').textContent(),
        '暂无更新');
      assert.equal(await page.locator('#maturity-tracks details[data-track="m1-preview"] .subitem-row[data-area-id="tenant-isolation"] .activity-tag').textContent(),
        '验证受阻');
      assert.equal(await page.locator('#maturity-tracks details[data-track="m1-preview"] .subitem-row[data-area-id="preview-readiness"] .activity-tag').textContent(),
        '回归受阻');
      assert.equal(await page.locator('#maturity-tracks details[data-track="m2-cold-storage"]').evaluate(el => el.open), true);
      assert.match(await page.locator('#maturity-tracks details[data-track="m2-cold-storage"] .track-name').textContent(), /M2 · 冷存储与规模/);
      assert.match(await page.locator('#maturity-tracks details[data-track="m2-cold-storage"] .subitem-name').first().textContent(), /归档恢复/);
      assert.match(await page.locator('#maturity-tracks details[data-track="m2-cold-storage"] .subitem-summary').first().textContent(), /离线规划/);
      // Verify ZH Active now 0 empty state, crash-recovery Needs re-check, preview-readiness Blocked, & write-path-wal Targeted check done
      await page.locator('#dashboard-filters button[data-dash-filter="active-now"]').click();
      assert.equal(await page.locator('#maturity-tracks .subitem-row').count(), 0);
      assert.ok(await page.locator('#maturity-tracks .maturity-empty').isVisible());
      assert.match(await page.locator('#maturity-tracks .maturity-empty').textContent(),
        /当前暂无正在执行的验证项/);
      assert.equal(
        await page.locator('#dashboard-filter-status').textContent(),
        '显示 0 / 20 项 · 当前暂无正在执行的复核或回归。'
      );
      await page.locator('#dashboard-filters button[data-dash-filter="recent-7d"]').click();
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="write-path-wal"][data-active-now="false"]').count(), 1);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="write-path-wal"] .activity-tag').textContent(), '专项验证完成');
      assert.match(await page.locator('#maturity-tracks .subitem-row[data-area-id="write-path-wal"] .subitem-summary').textContent(),
        /序列键压缩已完成单机对照/);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="crash-recovery"][data-active-now="false"]').count(), 1);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="crash-recovery"] .activity-tag').textContent(), '待复核');
      assert.match(await page.locator('#maturity-tracks .subitem-row[data-area-id="crash-recovery"] .subitem-summary').textContent(),
        /主节点故障切换场景本轮通过，扩容写入和节点疏散仍有失败/);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="preview-readiness"][data-active-now="false"][data-activity-kind="blocked"]').count(), 1);
      assert.equal(await page.locator('#maturity-tracks .subitem-row[data-area-id="preview-readiness"] .activity-tag').textContent(), '回归受阻');
      assert.match(await page.locator('#maturity-tracks .subitem-row[data-area-id="preview-readiness"] .subitem-summary').textContent(),
        /整合版完整并行回归未通过/);
      await page.locator('#dashboard-filters button[data-dash-filter="needs-attention"]').click();
      assert.equal(
        await page.locator('#dashboard-filter-status').textContent(),
        '显示 16 / 20 项 · 待推进列出尚未满分的能力；查看当前工作请切换「正在验证」或「近 7 天工程」（包含已验范围内的持续优化）。'
      );
      await page.locator('#dashboard-filters button[data-dash-filter="all"]').click();
      assert.equal(await page.locator('#timeline-count').textContent(), '显示 12 / 12 个里程碑');
      assert.deepEqual(await nav.locator('a').evaluateAll(links => links.map(link => link.pathname)), publicZhNavPaths);
      assert.equal(await page.locator('.rm-crosslinks a[data-blog-link]').getAttribute('href'), '/blog/zh/');
      assert.equal(await page.locator('#timeline-list .tl-item').first().getAttribute('data-date'), '2026-11-09');
      await page.locator('#lang-toggle').click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'en');
      assert.equal(await page.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');
      await m2Row.locator('summary').click();
      await page.locator('#timeline-sort-btn').click();
      assert.equal(await page.locator('#timeline-list .tl-item').first().getAttribute('data-date'), '2026-12-28');
    } else if (spec.kind === 'index') {
      assert.equal(await page.locator('aside.blog-sidebar .sidebar-post').count(), 0,
        'Blog index sidebar must not duplicate article list on ' + spec.path);
      assert.equal(await page.locator('aside.blog-sidebar .is-planned').count(), 0,
        'Blog index sidebar must not render planned placeholders on ' + spec.path);
      assert.equal(await page.locator('.entry-note').count(), 0,
        'Blog index must not render bulky .entry-note blocks on ' + spec.path);
    } else if (spec.kind === 'article') {
      assert.equal(await page.locator('aside.blog-sidebar .is-planned').count(), 0,
        'Article sidebar must not render planned placeholders on ' + spec.path);
      assert.equal(await page.locator('main.article-main .eyebrow').count(), 0,
        'Redundant .eyebrow must be removed on ' + spec.path);
      assert.equal(await page.locator('main.article-main .status-bar').count(), 0,
        'Bulky .status-bar must be removed on ' + spec.path);
      const firstH2Top = await page.locator('main.article-main section h2').first().evaluate(
        el => el.getBoundingClientRect().top
      );
      assert.ok(firstH2Top < 780,
        `First article section heading must appear above fold (<780px) on ${spec.path}, got ${firstH2Top}`);
      assert.match(await page.locator('.article-byline').textContent(), spec.path.includes('/zh/') ? /约 \d+ 分钟阅读/ : /\d+ min read/,
        'Article byline must show reading time on ' + spec.path);
      // Shareable section anchors on every numbered section heading
      const sectionHeadings = await page.locator('main.article-main section[id] > h2').count();
      assert.ok(sectionHeadings >= 5, 'Expected numbered sections on ' + spec.path);
      assert.equal(await page.locator('main.article-main section[id] > h2 > a.heading-anchor').count(), sectionHeadings,
        'Every section h2 needs a heading anchor on ' + spec.path);
      assert.deepEqual(await page.locator('main.article-main section[id] > h2 > a.heading-anchor').evaluateAll(
        links => links.map(a => a.getAttribute('href') === '#' + a.closest('section').id)), Array(sectionHeadings).fill(true));
      // TOC scroll-spy follows the reading position with class + aria-current only
      const tocHashes = await page.locator('nav.article-toc a').evaluateAll(links => links.map(a => a.hash));
      assert.equal(await page.locator('nav.article-toc a.is-active[aria-current="location"]').count(), 1);
      assert.equal(await page.locator('nav.article-toc a.is-active').getAttribute('href'), tocHashes[0]);
      for (const hash of [tocHashes[2], tocHashes[tocHashes.length - 2]]) {
        await page.locator(hash).evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await page.waitForFunction(h => document.querySelector('nav.article-toc a.is-active')?.hash === h, hash);
        assert.equal(await page.locator('nav.article-toc a[aria-current]').count(), 1);
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForFunction(h => document.querySelector('nav.article-toc a.is-active')?.hash === h, tocHashes[0]);
      const disclosure = page.locator('details.scope-disclosure');
      assert.equal(await disclosure.count(), 1, 'Expected single .scope-disclosure on ' + spec.path);
      assert.equal(await disclosure.evaluate(el => el.open), false,
        '.scope-disclosure must be collapsed by default on ' + spec.path);
      assert.ok(await disclosure.locator('.scope-body').isHidden());
      await disclosure.locator('summary').click();
      assert.equal(await disclosure.evaluate(el => el.open), true,
        '.scope-disclosure must open when summary is clicked on ' + spec.path);
      assert.ok(await disclosure.locator('.scope-body').isVisible());
    }
  }
  await page.evaluate(() => localStorage.clear());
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
  for (const missing of [null, { ...data, schema_version: 1 }, { ...data, during_joins: {} }]) {
    evolution = missing;
    await page.goto(origin + '/bench/');
    await page.locator('#evo-error').waitFor();
    assert.ok(await page.locator('#report').isHidden());
  }
  evolution = data;
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width <= 400 ? 812 : 900 });
    for (const site of publicOrigins) {
      if (width === 375) continue;
      for (const [path, ready] of [['/', '#modes'], ['/roadmap/', '#timeline-list .tl-item'], ['/bench/', '#report'], ['/console/', '#coverage-tally strong']]) {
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
    for (const [path, ready] of [['/', '#modes'], ['/roadmap/', '#timeline-list .tl-item'], ['/bench/', '#report'], ['/console/', '#coverage-tally strong'],
      ['/console/#query', '#query-tbody tr'], ['/console/#replicas', '.tablet-card'], ['/console/#governance', '#gov-churn-tbody tr'],
      ['/blog/', '.entry-row'], ['/blog/zh/', '.entry-row'],
      ['/blog/building-hourwing-with-ai/', '#workflow-viz'], ['/blog/zh/building-hourwing-with-ai/', '#workflow-viz'],
      ['/blog/churn-memory/', '#vis-bars .bar-row'], ['/blog/zh/churn-memory/', '#vis-bars .bar-row']]) {
      await page.goto(origin + path);
      await page.locator(ready).first().waitFor();
      assert.ok(await page.locator('#site-filings').isHidden(),
        'Filings must stay hidden on non-public origin ' + path);
      const isBlog = path.startsWith('/blog/');
      if (isBlog) {
        if (width >= 1024) {
          assert.ok(await page.locator('aside.blog-sidebar').isVisible(), 'Desktop sidebar must be visible on ' + path);
          assert.ok(await page.locator('details.mobile-blog-nav').isHidden(), 'Mobile nav must be hidden on ' + path);
        } else {
          assert.ok(await page.locator('aside.blog-sidebar').isHidden(), 'Desktop sidebar must be hidden on mobile ' + path);
          assert.ok(await page.locator('details.mobile-blog-nav').isVisible(), 'Mobile nav must be visible on ' + path);
        }
      }
      for (const language of (isBlog ? ['single'] : ['en', 'zh'])) {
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
    await zhPage.locator('#modes').waitFor();
    await zhPage.evaluate(() => localStorage.clear());
    for (const [path, ready, blogSel] of [
      ['/', '#modes', 'header nav a[data-blog-link]'],
      ['/roadmap/', '#timeline-list .tl-item', 'header nav a[data-blog-link]'],
      ['/bench/', '#report', '#blog-link'],
      ['/console/', '#coverage-tally strong', 'header nav a[data-blog-link]'],
      ['/blog/', '.entry-row a.post-cta[href="/blog/churn-memory/"]', null],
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

    // 2. Switching to zh on / syncs Blog nav href, Hero CTA href, /blog/ auto-redirect, /bench/, and /console/.
    await zhPage.goto(origin + '/');
    await zhPage.locator('#modes').waitFor();
    await zhPage.locator('#lang-toggle').click();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').getAttribute('href'), '/blog/zh/');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').textContent(), '博客');
    assert.equal(await zhPage.locator('.hero a.button[data-blog-link]').getAttribute('href'), '/blog/zh/');
    assert.equal(await zhPage.locator('.hero a.button[data-blog-link]').textContent(), '阅读博客');

    await zhPage.goto(origin + '/roadmap/');
    await zhPage.locator('#timeline-list .tl-item').first().waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').getAttribute('href'), '/blog/zh/');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').textContent(), '博客');

    await zhPage.goto(origin + '/blog/');
    await zhPage.waitForURL(origin + '/blog/zh/');
    await zhPage.locator('.entry-row a.post-cta[href="/blog/zh/churn-memory/"]').waitFor();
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
    await zhPage.locator('#modes').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'en');
    assert.equal(await zhPage.locator('header nav a[data-blog-link]').getAttribute('href'), '/blog/');
    assert.equal(await zhPage.locator('.hero a.button[data-blog-link]').getAttribute('href'), '/blog/');

    // 4. Direct visit to /blog/zh/ with empty storage stays on zh without looping,
    // and clicking Chinese top-nav Home preserves zh on /.
    await zhPage.evaluate(() => localStorage.clear());
    await zhPage.goto(origin + '/blog/zh/');
    await zhPage.locator('.entry-row a.post-cta[href="/blog/zh/churn-memory/"]').waitFor();
    assert.equal(new URL(zhPage.url()).pathname, '/blog/zh/');
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    await zhPage.locator('header nav a[href="/"]').click();
    await zhPage.waitForURL(origin + '/');
    await zhPage.locator('#modes').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');

    // 5. Explicit ?lang= overrides on blog pages persist preference and preserve hash.
    await zhPage.goto(origin + '/blog/?lang=en');
    await zhPage.locator('.entry-row a.post-cta[href="/blog/churn-memory/"]').waitFor();
    assert.equal(new URL(zhPage.url()).pathname, '/blog/');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');

    await zhPage.goto(origin + '/blog/?lang=zh#storage-internals');
    await zhPage.waitForURL(origin + '/blog/zh/#storage-internals');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');

    await zhPage.goto(origin + '/blog/zh/?lang=en#engineering-log');
    await zhPage.waitForURL(origin + '/blog/#engineering-log');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');

    await zhPage.goto(origin + '/blog/zh/churn-memory/?lang=en#bench');
    await zhPage.waitForURL(origin + '/blog/churn-memory/#bench');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');

    await zhPage.goto(origin + '/blog/building-hourwing-with-ai/?lang=zh#workflow');
    await zhPage.waitForURL(origin + '/blog/zh/building-hourwing-with-ai/#workflow');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');

    await zhPage.goto(origin + '/blog/zh/building-hourwing-with-ai/?lang=en#start');
    await zhPage.waitForURL(origin + '/blog/building-hourwing-with-ai/#start');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'en');

    // 6. Explicit ?lang= on /roadmap/ persists preference and syncs across / and /blog/.
    await zhPage.goto(origin + '/roadmap/?lang=zh');
    await zhPage.locator('#timeline-list .tl-item').first().waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await zhPage.evaluate(() => localStorage.getItem('hourwing_lang_pref')), 'zh');
    await zhPage.locator('header nav a[data-blog-link]').click();
    await zhPage.waitForURL(origin + '/blog/zh/');
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    await zhPage.locator('header nav a[href="/roadmap/"]').click();
    await zhPage.waitForURL(origin + '/roadmap/');
    await zhPage.locator('#timeline-list .tl-item').first().waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'zh-CN');
    await zhPage.locator('#lang-toggle').click();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'en');
    await zhPage.locator('header nav a[href="/"]').click();
    await zhPage.waitForURL(origin + '/');
    await zhPage.locator('#modes').waitFor();
    assert.equal(await zhPage.locator('html').getAttribute('lang'), 'en');
  } finally {
    await zhContext.close();
  }

  assert.deepEqual(failures, []);
  console.log('Passed navigation, responsive layouts, RF=2 simulation, replica states, query scopes, measurements and visitor runs.');
} finally {
  await browser.close();
}
