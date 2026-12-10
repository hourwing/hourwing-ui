import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOURWING_PLAYWRIGHT || 'playwright');
const origin = new URL(process.argv[2] || 'http://127.0.0.1:18080').origin;
const browser = await chromium.launch({
  executablePath: process.env.HOURWING_CHROMIUM,
  args: ['--no-proxy-server'],
});

try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const errors = [];
  const resources = new Set();
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      resources.add(url.pathname);
      await route.continue();
    } else {
      errors.push(`Unexpected external resource: ${url.origin}`);
      await route.abort();
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });

  const navigate = async (path) => {
    assert.equal((await page.goto(origin + path)).status(), 200);
    assert.equal(await page.title(), 'Prometheus');
  };
  const afterApi = async (endpoint, action) => {
    const [response] = await Promise.all([
      page.waitForResponse(item => new URL(item.url()).pathname === '/api/v1/' + endpoint),
      action(),
    ]);
    assert.equal(response.status(), 200, endpoint);
    const body = await response.json();
    assert.equal(body.status, 'success', endpoint);
    return body.data;
  };
  const queryOption = async (name) => {
    await page.getByRole('button', { name: 'Show query options' }).click();
    await page.getByRole('menuitem', { name }).click();
  };

  await navigate('/query');
  const editor = page.locator('.cm-content');
  const demo = 'hourwing_demo_signal{instance="s0000"}';
  const execute = () => page.getByRole('button', { name: 'Execute', exact: true }).click();
  await editor.fill(demo);
  const instant = await afterApi('query', execute);
  assert.equal(instant.resultType, 'vector');
  assert.equal(instant.result[0].metric.instance, 's0000');
  await page.getByRole('cell', { name: instant.result[0].value[1], exact: true }).waitFor();

  const range = await afterApi('query_range', () => page.getByRole('tab', { name: 'Graph' }).click());
  assert.equal(range.resultType, 'matrix');
  assert.ok(range.result[0].values.length >= 3);
  await page.locator('.uplot canvas').first().waitFor();

  await editor.fill(`sum( ${demo} )`);
  const formatted = await afterApi('format_query', () => queryOption('Format expression'));
  assert.equal(formatted, `sum(${demo})`);
  await page.waitForFunction(expected => document.querySelector('.cm-content').textContent === expected, formatted);
  await afterApi('query_range', execute);
  const syntax = await afterApi('parse_query', () => queryOption('Show tree view'));
  assert.equal(syntax.type, 'aggregation');
  await page.getByRole('button', { name: 'Close tree view' }).waitFor();

  const metadata = await afterApi('metadata', () => queryOption('Explore metrics'));
  assert.ok(metadata.hourwing_demo_signal.some(item => item.type === 'gauge' && item.help));
  const explorer = page.getByRole('dialog', { name: 'Explore metrics' });
  await explorer.getByPlaceholder('Enter text to filter metric names by...').fill('hourwing_demo_signal');
  await explorer.getByText('hourwing_demo_signal', { exact: true }).waitFor();

  const pages = new Map([
    ['/alerts', 'No rules found'],
    ['/targets', 'No scrape pools found'],
    ['/rules', 'No rules found'],
    ['/service-discovery', 'No scrape pools found'],
    ['/status', 'Build information'],
    ['/tsdb-status', 'Top 10 series count by metric names'],
    ['/flags', 'Filter by flag name or value'],
    ['/config', null],
    ['/alertmanager-discovery', 'No active alertmanagers'],
  ]);
  for (const [path, text] of pages) {
    await navigate(path);
    const main = page.getByRole('main');
    if (path === '/flags') {
      await main.getByPlaceholder(text).waitFor();
    } else if (path === '/config') {
      await main.locator('pre').waitFor();
    } else {
      await main.getByText(text, { exact: true }).waitFor();
    }
  }
  await navigate('/tsdb-status');
  await page.reload();
  await page.getByRole('main').getByText('Top 10 series count by metric names', { exact: true }).waitFor();
  const fonts = await page.evaluate(async () => (await document.fonts.load('16px codicon')).map(font => font.status));
  assert.ok(fonts.includes('loaded'), 'The original Codicon font did not load');
  await page.getByRole('link', { name: 'Consoles', exact: true }).first().click();
  await page.waitForURL(origin + '/bench/');
  await page.locator('#comparison-panel').waitFor();
  await page.locator('#rounds-body tr').first().waitFor();
  assert.deepEqual(errors, []);
  assert.ok([...resources].some(path => /^\/assets\/.+\.ttf$/.test(path)));
  console.log(JSON.stringify({ routes: pages.size + 1, table: true, graph: true, format: true, syntax: true,
    metric_metadata: true, tsdb_refresh: true, codicon: true, consoles: true, same_origin: true }));
} finally {
  await browser.close();
}
