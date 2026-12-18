import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_CRAWLER_USER_AGENTS,
  isAiCrawler,
  generateRobotsTxtContent,
  getAiCrawlerBlockHtml,
  logBlockedCrawlerAttempt,
  getRecentCrawlerBlocks,
  clearCrawlerBlocks
} from '../server/crawlerAgents';
import {
  isDevToolsDimensionExceeded,
  DEVTOOLS_DIMENSION_THRESHOLD,
  isMobileOrTabletDevice,
  detectDebuggerTimingAnomaly,
  isDevToolsActive,
  attachKeyboardDeterrence,
  attachContextMenuDeterrence
} from '../src/utils/deterrence';
import { detectBrowserAutomation } from '../src/utils/automationDetection';

const BASE_URL = (process.env.TEST_URL || 'http://localhost:3000').replace(/\/+$/, '');

// 1. AI Crawler Signatures Unit Test
test('AI Crawler signatures list includes all major LLM and scraper agents', () => {
  const requiredAgents = [
    'GPTBot',
    'ChatGPT-User',
    'CCBot',
    'Google-Extended',
    'PerplexityBot',
    'Bytespider',
    'anthropic-ai',
    'ClaudeBot',
    'Claude-Web',
    'cohere-ai',
    'Omgilibot',
    'Diffbot',
    'FacebookBot',
    'Amazonbot'
  ];

  for (const agent of requiredAgents) {
    assert.ok((AI_CRAWLER_USER_AGENTS as readonly string[]).includes(agent), `Missing required agent signature: ${agent}`);
  }
});

// 2. Crawler Detection Logic Test
test('isAiCrawler correctly identifies crawler User-Agents (case-insensitive substring)', () => {
  const testCases = [
    { ua: 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)', expected: true, agent: 'GPTBot' },
    { ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', expected: true, agent: 'ClaudeBot' },
    { ua: 'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)', expected: true, agent: 'PerplexityBot' },
    { ua: 'Mozilla/5.0 (compatible; Google-Extended; +https://developers.google.com/search/docs/crawling-indexing/overview-google-extended)', expected: true, agent: 'Google-Extended' },
    { ua: 'Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)', expected: true, agent: 'Bytespider' },
    { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', expected: false },
    { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15', expected: false },
    { ua: '', expected: false }
  ];

  for (const tc of testCases) {
    const result = isAiCrawler(tc.ua);
    assert.strictEqual(result.isCrawler, tc.expected, `Mismatch for User-Agent: "${tc.ua}"`);
    if (tc.expected && tc.agent) {
      assert.strictEqual(result.matchedAgent?.toLowerCase(), tc.agent.toLowerCase());
    }
  }
});

// 3. robots.txt Content Synchronization Test
test('generateRobotsTxtContent formats valid Disallow: / directives for all crawlers', () => {
  const robotsTxt = generateRobotsTxtContent();
  for (const agent of AI_CRAWLER_USER_AGENTS) {
    assert.ok(robotsTxt.includes(`User-agent: ${agent}`), `robots.txt missing User-agent: ${agent}`);
    assert.ok(robotsTxt.includes('Disallow: /'), 'robots.txt missing Disallow directive');
  }
  assert.ok(robotsTxt.includes('User-agent: *'), 'robots.txt missing default search engine fallback');
});

// 4. Block Page HTML Structure Test
test('getAiCrawlerBlockHtml returns compliant HTML with notice message', () => {
  const html = getAiCrawlerBlockHtml();
  assert.ok(html.includes('Automated AI access to this site is not permitted.'), 'Missing primary warning message');
  assert.ok(html.includes('If you are a person seeing this in error, please contact'), 'Missing contact instructions');
  assert.ok(!html.includes('bundle.js'), 'Block HTML must not leak application client assets');
  assert.ok(!html.includes('dialpulse-app'), 'Block HTML must not serve SPA root element');
});

// 5. Dedicated Crawler Telemetry Log Test
test('Dedicated crawler telemetry logs blocked attempts separately from business audit log', () => {
  clearCrawlerBlocks();
  assert.strictEqual(getRecentCrawlerBlocks().length, 0);

  logBlockedCrawlerAttempt({
    userAgent: 'Mozilla/5.0 (compatible; GPTBot/1.2)',
    path: '/api/leads',
    ip: '198.51.100.42',
    matchedAgent: 'GPTBot'
  });

  const logs = getRecentCrawlerBlocks();
  assert.strictEqual(logs.length, 1);
  assert.strictEqual(logs[0].matchedAgent, 'GPTBot');
  assert.strictEqual(logs[0].path, '/api/leads');
  assert.strictEqual(logs[0].ip, '[REDACTED]');
  assert.strictEqual(logs[0].userAgent, 'GPTBot');
  assert.strictEqual(typeof logs[0].timestamp, 'string');
});

// 6. Live HTTP Request Tests against TEST_URL (never swallowed as fake passes)
test('HTTP middleware blocks AI crawler with HTTP 403 and HTML page', async () => {
  const response = await fetch(`${BASE_URL}/`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)'
    }
  });

  assert.strictEqual(response.status, 403, 'Expected HTTP 403 for GPTBot');
  const contentType = response.headers.get('content-type') || '';
  assert.ok(contentType.includes('text/html'), `Expected text/html, got: ${contentType}`);
  const body = await response.text();
  assert.ok(body.includes('Automated AI access to this site is not permitted.'), 'Body does not contain required crawler block copy');
});

test('HTTP /robots.txt endpoint serves synchronized robots directives with HTTP 200', async () => {
  const response = await fetch(`${BASE_URL}/robots.txt`);
  assert.strictEqual(response.status, 200, 'Expected HTTP 200 for robots.txt');
  const text = await response.text();
  assert.ok(text.includes('User-agent: GPTBot'), 'robots.txt should include GPTBot');
  assert.ok(text.includes('User-agent: ClaudeBot'), 'robots.txt should include ClaudeBot');
});

// 7. DevTools Dimension Disparity Heuristic Test
test('DevTools dimension threshold calculates dock drawer heuristic correctly', () => {
  assert.strictEqual(DEVTOOLS_DIMENSION_THRESHOLD, 160);
  // In node environment, window is undefined and should safely return false without crashing
  assert.strictEqual(isDevToolsDimensionExceeded(), false);
});

// 8. Browser Automation Detection Test
test('Browser automation detection function executes safely without throwing', () => {
  const result = detectBrowserAutomation();
  assert.strictEqual(typeof result.isAutomated, 'boolean');
  assert.ok(Array.isArray(result.reasons));
});

// 9. Mobile & Tablet Safe Viewport Detection Test
test('isMobileOrTabletDevice safely evaluates without error', () => {
  const isMobile = isMobileOrTabletDevice();
  assert.strictEqual(typeof isMobile, 'boolean');
});

// 10. Debugger Timing & Composite Heuristic Probe Test
test('detectDebuggerTimingAnomaly and isDevToolsActive execute safely', () => {
  const timingAnomaly = detectDebuggerTimingAnomaly();
  assert.strictEqual(typeof timingAnomaly, 'boolean');
  const devToolsActive = isDevToolsActive();
  assert.strictEqual(typeof devToolsActive, 'boolean');
});

// 11. Event Listener Deterrence Attachers Cleanup Test
test('attachKeyboardDeterrence and attachContextMenuDeterrence return cleanup handlers', () => {
  const cleanupKeyboard = attachKeyboardDeterrence();
  assert.strictEqual(typeof cleanupKeyboard, 'function');
  cleanupKeyboard();

  const cleanupMenu = attachContextMenuDeterrence();
  assert.strictEqual(typeof cleanupMenu, 'function');
  cleanupMenu();
});

// 12. Security Event Telemetry Endpoint Live HTTP Test
test('POST /api/security/events enforces auth (401) and accepts valid event when authenticated (202)', async () => {
  const eventPayload = {
    eventType: 'CLIENT_DEVTOOLS_RESTRICTION_TRIGGERED',
    detectionCategory: 'devtools_restriction',
    metadata: { timestamp: new Date().toISOString() }
  };

  const unauthRes = await fetch(`${BASE_URL}/api/security/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(eventPayload)
  });
  assert.strictEqual(unauthRes.status, 401, 'Expected HTTP 401 for unauthenticated security event telemetry');

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'rahul@telecrm.in',
      password: process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123'
    })
  });
  assert.strictEqual(loginRes.status, 200, 'Expected seeded owner login to succeed for live telemetry test');
  const loginBody = await loginRes.json();
  assert.strictEqual(typeof loginBody.token, 'string', 'Expected JWT token from login');

  const authRes = await fetch(`${BASE_URL}/api/security/events`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginBody.token}`
    },
    body: JSON.stringify(eventPayload)
  });
  assert.strictEqual(authRes.status, 202, 'Expected HTTP 202 for authenticated client security event telemetry');
  const body = await authRes.json();
  assert.strictEqual(body.received, true);
  assert.strictEqual(body.event, 'CLIENT_DEVTOOLS_RESTRICTION_TRIGGERED');
});
