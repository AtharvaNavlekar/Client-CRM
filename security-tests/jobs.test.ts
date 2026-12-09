// security-tests/jobs.test.ts
// Category: Background Jobs & Tenant Isolation
//
// Explicitly separates two verified operational modes without weakening either:
// 1. Redis available (or SECURITY_TEST_REQUIRE_REDIS=true in CI redis-integration):
//    Verifies real BullMQ job enqueue (202), authorized job status retrieval (200),
//    and cross-tenant status isolation (403/404).
// 2. Redis unavailable (local/preview or core-regression without Redis):
//    Verifies queue-dependent operations fail closed with HTTP 503 JOB_QUEUE_UNAVAILABLE
//    instead of fabricating success.

import { request, getAuthToken, TestResult } from './helpers';

export async function runJobsTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const adminToken = await getAuthToken('admin');
  const requireRedis = process.env.SECURITY_TEST_REQUIRE_REDIS === 'true';

  // Detect live Redis availability from readiness endpoint.
  const readyRes = await request('/health/ready', { method: 'GET' });
  const redisUp = readyRes.status === 200 && readyRes.data?.checks?.redis === 'UP';

  // --------------------------------------------------------------------------
  // TEST 12.1: Background Job Queueing & Status Retrieval / Fail-Closed Gate
  // --------------------------------------------------------------------------
  {
    const start = Date.now();
    try {
      const exportRes = await request('/api/leads/export?format=csv', {
        method: 'GET',
        token: adminToken
      });

      if (redisUp || requireRedis) {
        const jobId = exportRes.data?.jobId;
        const queuedSuccessfully = exportRes.status === 202 && Boolean(jobId);

        if (!queuedSuccessfully) {
          console.error('Enqueue failed (Redis expected UP):', exportRes.status, exportRes.data);
        }

        let jobFetchSuccess = false;
        let crossTenantDenied = false;

        if (jobId) {
          const fetchRes = await request(`/api/jobs/${jobId}`, {
            method: 'GET',
            token: adminToken
          });
          jobFetchSuccess = fetchRes.status === 200 && fetchRes.data?.id === jobId;
          if (!jobFetchSuccess) {
            console.error('Fetch failed:', fetchRes.status, fetchRes.data);
          }

          // Verify unauthorized non-creator rep and cross-tenant admin cannot read job status
          const repToken = await getAuthToken('rep1');
          const repRes = await request(`/api/jobs/${jobId}`, {
            method: 'GET',
            token: repToken
          });
          const repDenied = repRes.status === 403 || repRes.status === 404;

          const tenantBLogin = await request('/api/auth/login', {
            method: 'POST',
            body: {
              email: 'sameer@zenithedtech.in',
              password: process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123'
            }
          });
          let tenantBDenied = false;
          if (tenantBLogin.status === 200 && tenantBLogin.data?.token) {
            const crossRes = await request(`/api/jobs/${jobId}`, {
              method: 'GET',
              token: tenantBLogin.data.token
            });
            tenantBDenied = crossRes.status === 403 || crossRes.status === 404;
            if (!tenantBDenied) {
              console.error('Cross-tenant job access was NOT denied:', crossRes.status, crossRes.data);
            }
          }
          crossTenantDenied = repDenied && tenantBDenied;
          if (!repDenied) {
            console.error('Unauthorized rep job access was NOT denied:', repRes.status, repRes.data);
          }
        }

        const passed = redisUp && queuedSuccessfully && jobFetchSuccess && crossTenantDenied;
        results.push({
          category: 'Background Jobs',
          name: 'Job Enqueuing and Status Retrieval (Redis Available)',
          passed,
          severity: 'High',
          details: passed
            ? 'Secure (Redis UP): Export job queued (202), authorized status retrieved (200), and cross-tenant status access denied.'
            : !redisUp
              ? 'FAILED: SECURITY_TEST_REQUIRE_REDIS=true requires live Redis, but /health/ready reported Redis unavailable.'
              : 'VULNERABILITY: Live Redis job enqueuing, authorized status retrieval, or cross-tenant isolation failed.',
          executionTimeMs: Date.now() - start
        });
      } else {
        // Redis is intentionally unavailable in this environment (e.g. local/preview).
        // Verify queue-dependent operations fail closed with HTTP 503 JOB_QUEUE_UNAVAILABLE.
        const exportFailedClosed =
          exportRes.status === 503 && exportRes.data?.code === 'JOB_QUEUE_UNAVAILABLE';

        const importRes = await request('/api/leads/import', {
          method: 'POST',
          token: adminToken,
          body: {
            leads: [{ name: 'Queue Fail Closed Probe', phone: '+919876543210', source: 'Web' }]
          }
        });
        const importFailedClosed =
          importRes.status === 503 && importRes.data?.code === 'JOB_QUEUE_UNAVAILABLE';

        const passed = exportFailedClosed && importFailedClosed;
        results.push({
          category: 'Background Jobs',
          name: 'Job Queue Fail-Closed Behavior (Redis Unavailable)',
          passed,
          severity: 'High',
          details: passed
            ? 'Secure (Redis unavailable): Export and import endpoints failed closed with HTTP 503 JOB_QUEUE_UNAVAILABLE. Live BullMQ enqueue/status verification runs in GitHub Actions redis-integration (SECURITY_TEST_REQUIRE_REDIS=true).'
            : `VULNERABILITY: Expected 503 JOB_QUEUE_UNAVAILABLE when Redis is unavailable (export=${exportRes.status}/${exportRes.data?.code}, import=${importRes.status}/${importRes.data?.code}).`,
          executionTimeMs: Date.now() - start
        });
      }
    } catch (e: any) {
      results.push({
        category: 'Background Jobs',
        name: redisUp || requireRedis
          ? 'Job Enqueuing and Status Retrieval (Redis Available)'
          : 'Job Queue Fail-Closed Behavior (Redis Unavailable)',
        passed: false,
        severity: 'High',
        details: `Test error: ${e.message}`,
        executionTimeMs: Date.now() - start
      });
    }
  }

  return results;
}
