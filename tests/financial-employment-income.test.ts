import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
const password = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';

interface ApiResponse {
  status: number;
  data: any;
}

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<ApiResponse> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    ...extraHeaders,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    data: await response.json().catch(() => null),
  };
}

async function login(email: string): Promise<string> {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, `Login failed for ${email}`);
  const data = await response.json();
  assert.equal(typeof data.token, 'string');
  return data.token;
}

async function createLeadWithDraftProfile(
  ownerToken: string,
  assignedRepId: string,
  customerCategory: string = 'salaried'
): Promise<{ leadId: string; profileId: string; profileVersion: number }> {
  const leadRes = await call(ownerToken, 'POST', '/api/leads', {
    name: `Synthetic B03 ${randomUUID().slice(0, 8)}`,
    phone: `+9198${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`,
    assignedRepId,
  });
  assert.equal(leadRes.status, 200, `Failed creating synthetic lead: ${JSON.stringify(leadRes.data)}`);
  const leadId = leadRes.data.id as string;

  const profileRes = await call(ownerToken, 'POST', `/api/leads/${leadId}/financial-profile`, {
    customerCategory,
    residenceType: 'owned_self',
    city: 'Mumbai',
    state: 'Maharashtra',
    ageYears: 34,
    informationSource: 'customer_reported',
    verificationStatus: 'customer_confirmed',
  });
  assert.equal(
    profileRes.status,
    201,
    `Failed creating draft financial profile: ${JSON.stringify(profileRes.data)}`
  );
  return {
    leadId,
    profileId: profileRes.data.id as string,
    profileVersion: profileRes.data.version as number,
  };
}

describe('DP-CRM-002-B03: Employment & Income Profiling API, Aggregation, RBAC, Concurrency & Audit', () => {
  test('supports salaried, self-employed professional, business owner, multiple sources, primary uniqueness, lifecycle, aggregation, unknown vs zero income, validation, idempotency, verification invalidation, and sanitized audit logs', async () => {
    const owner = await login('rahul@telecrm.in');
    const tl = await login('priya@telecrm.in');
    const tlHead = await login('ananya@telecrm.in');
    const callerMumbai = await login('amit@telecrm.in');
    const callerDelhi = await login('sneha@telecrm.in');
    const cto = await login('vikas@telecrm.in');
    const it = await login('karan@telecrm.in');
    const platformAdmin = await login('admin@platform.internal');
    const platformSupport = await login('support@platform.internal');
    const platformSecurity = await login('security@platform.internal');
    const foreignOwner = await login('sameer@zenithedtech.in');

    // Create two synthetic leads under tenant-apex (leadA in team-mumbai, leadB in team-delhi)
    const leadA = await createLeadWithDraftProfile(owner, 'usr-3', 'salaried');
    const leadB = await createLeadWithDraftProfile(owner, 'usr-4', 'self_employed_business');

    const incomesA = `/api/leads/${leadA.leadId}/financial-profile/incomes`;
    const incomesB = `/api/leads/${leadB.leadId}/financial-profile/incomes`;

    // -------------------------------------------------------------------------
    // 1. Strict RBAC denial for telecaller, IT, CTO, platform staff, undelegated TL/TL Head, cross-tenant
    // -------------------------------------------------------------------------
    for (const [label, token] of [
      ['telecaller (assigned)', callerMumbai],
      ['telecaller (other team)', callerDelhi],
      ['it (undelegated)', it],
      ['cto (undelegated)', cto],
      ['tl (undelegated)', tl],
      ['tl_head (undelegated)', tlHead],
      ['platform_admin', platformAdmin],
      ['platform_support', platformSupport],
      ['platform_security', platformSecurity],
    ] as const) {
      assert.equal(
        (await call(token, 'GET', incomesA)).status,
        403,
        `Expected 403 on GET incomes for ${label}`
      );
      assert.equal(
        (
          await call(token, 'POST', incomesA, {
            employmentType: 'salaried',
            employerOrBusinessName: 'Synthetic Denied Corp',
            grossMonthlyIncomeMinor: 10_000_000,
            netMonthlyIncomeMinor: 8_000_000,
          })
        ).status,
        403,
        `Expected 403 on POST incomes for ${label}`
      );
    }

    // Cross-tenant read & write denied (404 non-disclosure)
    assert.equal((await call(foreignOwner, 'GET', incomesA)).status, 404);
    assert.equal(
      (
        await call(foreignOwner, 'POST', incomesA, {
          employmentType: 'salaried',
          employerOrBusinessName: 'Cross Tenant Corp',
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
        })
      ).status,
      404
    );

    // -------------------------------------------------------------------------
    // 2. Validation rejections (negative, fractional, unsafe integer, net > gross,
    //    currency mismatch, invalid category, invalid tenure, unknown+amount,
    //    prohibited KYC/decision fields, client-supplied aggregate fields)
    // -------------------------------------------------------------------------
    const invalidPayloads: Array<{ label: string; payload: Record<string, unknown> }> = [
      {
        label: 'negative net income',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: -100,
        },
      },
      {
        label: 'fractional minor units',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: 10_000_000.5,
          netMonthlyIncomeMinor: 8_000_000,
        },
      },
      {
        label: 'unsafe integer',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: Number.MAX_SAFE_INTEGER + 10,
          netMonthlyIncomeMinor: 8_000_000,
        },
      },
      {
        label: 'net exceeds gross',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: 7_000_000,
          netMonthlyIncomeMinor: 8_000_000,
        },
      },
      {
        label: 'currency mismatch with profile',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          currency: 'USD',
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
        },
      },
      {
        label: 'invalid employment category',
        payload: {
          employmentType: 'crypto_day_trader',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
        },
      },
      {
        label: 'currentTenureMonths exceeds totalExperienceMonths',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          currentTenureMonths: 48,
          totalExperienceMonths: 24,
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
        },
      },
      {
        label: 'unknown income with non-null amount',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          incomeKnown: false,
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
        },
      },
      {
        label: 'prohibited KYC field (PAN)',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
          panNumber: 'ABCDE1234F',
        },
      },
      {
        label: 'prohibited bank account field',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
          bankAccountNumber: '000011112222',
        },
      },
      {
        label: 'client-supplied aggregate total',
        payload: {
          employmentType: 'salaried',
          employerOrBusinessName: 'Synth Corp',
          grossMonthlyIncomeMinor: 10_000_000,
          netMonthlyIncomeMinor: 8_000_000,
          monthlyNetIncomeMinor: 99_999_999,
        },
      },
    ];

    for (const { label, payload } of invalidPayloads) {
      const res = await call(owner, 'POST', incomesA, payload);
      assert.equal(res.status, 400, `Expected 400 for ${label}, got ${res.status}: ${JSON.stringify(res.data)}`);
    }

    // -------------------------------------------------------------------------
    // 3. Create salaried primary income + verify profile verification invalidation
    // -------------------------------------------------------------------------
    const idempotencyKey = `b03-idem-${randomUUID().replace(/-/g, '')}`;
    const salariedPayload = {
      employmentType: 'salaried',
      employerOrBusinessName: 'Synthetic FinTech Systems Pvt Ltd',
      industrySector: 'Information Technology',
      designationOrRole: 'Principal Engineer',
      currentTenureMonths: 36,
      totalExperienceMonths: 108,
      currency: 'INR',
      incomeKnown: true,
      grossMonthlyIncomeMinor: 18_500_075, // ₹1,85,000.75
      netMonthlyIncomeMinor: 14_250_025, // ₹1,42,500.25
      incomeProofAvailability: 'salary_slip_available',
      isPrimary: true,
    };

    const createdSalaried = await call(owner, 'POST', incomesA, salariedPayload, {
      'Idempotency-Key': idempotencyKey,
    });
    assert.equal(createdSalaried.status, 201);
    assert.equal(createdSalaried.data.data.employmentType, 'salaried');
    assert.equal(createdSalaried.data.data.netMonthlyIncomeMinor, 14_250_025);
    assert.equal(createdSalaried.data.data.grossMonthlyIncomeMinor, 18_500_075);
    assert.equal(createdSalaried.data.data.isPrimary, true);
    assert.equal(createdSalaried.data.data.active, true);
    assert.equal(createdSalaried.data.data.version, 1);
    assert.equal(createdSalaried.data.aggregateActiveNetMonthlyIncomeMinor, 14_250_025);
    // Profile started as 'customer_confirmed' -> MUST be invalidated to 'unverified'!
    assert.equal(createdSalaried.data.verificationStatus, 'unverified');
    assert.equal(createdSalaried.data.profileVersion, leadA.profileVersion + 1);

    const salariedId = createdSalaried.data.data.id as string;

    // Duplicate request handling via Idempotency-Key: same key + same payload replays safely without duplicating row
    const replayedSalaried = await call(owner, 'POST', incomesA, salariedPayload, {
      'Idempotency-Key': idempotencyKey,
    });
    assert.equal(replayedSalaried.status, 201);
    assert.equal(replayedSalaried.data.id, salariedId);
    assert.equal(replayedSalaried.data.replayed, true);

    // Same Idempotency-Key + different payload MUST fail with 409 Conflict
    const conflictingReplay = await call(
      owner,
      'POST',
      incomesA,
      { ...salariedPayload, netMonthlyIncomeMinor: 12_000_000 },
      { 'Idempotency-Key': idempotencyKey }
    );
    assert.equal(conflictingReplay.status, 409);

    // Confirm basic GET /financial-profile (B02 compatibility) STILL hides sensitive income totals
    const b02ProfileView = await call(callerMumbai, 'GET', `/api/leads/${leadA.leadId}/financial-profile`);
    assert.equal(b02ProfileView.status, 200);
    assert.equal(b02ProfileView.data.monthlyNetIncomeMinor, undefined);
    assert.equal(b02ProfileView.data.verificationStatus, 'unverified');

    // -------------------------------------------------------------------------
    // 4. Add multiple income sources: self-employed professional + business owner with annual turnover
    //    + unknown income + explicit zero income
    // -------------------------------------------------------------------------
    const createdProfessional = await call(owner, 'POST', incomesA, {
      employmentType: 'self_employed_professional',
      employerOrBusinessName: 'Synthetic Advisory Practice',
      industrySector: 'Consulting',
      designationOrRole: 'Independent Consultant',
      currentTenureMonths: 24,
      totalExperienceMonths: 108,
      currency: 'INR',
      incomeKnown: true,
      grossMonthlyIncomeMinor: 4_500_050, // ₹45,000.50
      netMonthlyIncomeMinor: 3_750_050, // ₹37,500.50
      annualTurnoverMinor: 60_000_000, // ₹6,00,000.00 (MUST NOT be divided by 12 into personal income!)
      incomeProofAvailability: 'itr_available',
      isPrimary: false,
    });
    assert.equal(createdProfessional.status, 201);
    assert.equal(createdProfessional.data.data.annualTurnoverMinor, 60_000_000);
    // Exact aggregate = 14,250,025 + 3,750,050 = 18,000,075 (turnover NOT mixed in!)
    assert.equal(createdProfessional.data.aggregateActiveNetMonthlyIncomeMinor, 18_000_075);
    const professionalId = createdProfessional.data.data.id as string;

    // Unknown income (incomeKnown: false, null amounts) -> excluded from sum, distinct from 0
    const createdUnknown = await call(owner, 'POST', incomesA, {
      employmentType: 'rental',
      employerOrBusinessName: 'Synthetic Commercial Unit',
      currency: 'INR',
      incomeKnown: false,
      incomeProofAvailability: 'not_declared',
      isPrimary: false,
    });
    assert.equal(createdUnknown.status, 201);
    assert.equal(createdUnknown.data.data.incomeKnown, false);
    assert.equal(createdUnknown.data.data.grossMonthlyIncomeMinor, null);
    assert.equal(createdUnknown.data.data.netMonthlyIncomeMinor, null);
    assert.equal(createdUnknown.data.aggregateActiveNetMonthlyIncomeMinor, 18_000_075);
    const unknownId = createdUnknown.data.data.id as string;

    // Explicit zero income (incomeKnown: true, gross=0, net=0) -> distinct from unknown
    const createdZero = await call(owner, 'POST', incomesA, {
      employmentType: 'other',
      employerOrBusinessName: 'Synthetic Seasonal Stipend',
      currency: 'INR',
      incomeKnown: true,
      grossMonthlyIncomeMinor: 0,
      netMonthlyIncomeMinor: 0,
      incomeProofAvailability: 'not_declared',
      isPrimary: false,
    });
    assert.equal(createdZero.status, 201);
    assert.equal(createdZero.data.data.incomeKnown, true);
    assert.equal(createdZero.data.data.grossMonthlyIncomeMinor, 0);
    assert.equal(createdZero.data.data.netMonthlyIncomeMinor, 0);
    assert.equal(createdZero.data.aggregateActiveNetMonthlyIncomeMinor, 18_000_075);

    // Business owner income on leadB (verifying business category + turnover exclusion)
    const createdBusiness = await call(owner, 'POST', incomesB, {
      employmentType: 'self_employed_business',
      employerOrBusinessName: 'Synthetic Precision Manufacturing LLP',
      industrySector: 'Manufacturing',
      designationOrRole: 'Managing Partner',
      currentTenureMonths: 60,
      totalExperienceMonths: 144,
      currency: 'INR',
      incomeKnown: true,
      grossMonthlyIncomeMinor: 32_000_000,
      netMonthlyIncomeMinor: 25_000_000,
      annualTurnoverMinor: 4_800_000_000, // ₹4.8 Cr turnover
      incomeProofAvailability: 'audited_financials_available',
      isPrimary: true,
    });
    assert.equal(createdBusiness.status, 201);
    assert.equal(createdBusiness.data.data.annualTurnoverMinor, 4_800_000_000);
    assert.equal(createdBusiness.data.aggregateActiveNetMonthlyIncomeMinor, 25_000_000);
    const businessId = createdBusiness.data.data.id as string;

    // Cross-profile access denial: requesting leadB's incomeId under leadA's route MUST return 404
    assert.equal((await call(owner, 'GET', `${incomesA}/${businessId}`)).status, 404);
    assert.equal(
      (await call(owner, 'PUT', `${incomesA}/${businessId}`, { version: 1, netMonthlyIncomeMinor: 1_000_000 })).status,
      404
    );
    assert.equal((await call(owner, 'POST', `${incomesA}/${businessId}/deactivate`, { version: 1 })).status, 404);

    // -------------------------------------------------------------------------
    // 5. Primary income uniqueness & atomic reassignment + single GET + list
    // -------------------------------------------------------------------------
    const reassignedPrimary = await call(owner, 'POST', `${incomesA}/${professionalId}/set-primary`, {
      version: 1,
    });
    assert.equal(reassignedPrimary.status, 200);
    assert.equal(reassignedPrimary.data.data.isPrimary, true);
    assert.equal(reassignedPrimary.data.data.version, 2);

    const listAfterPrimary = await call(owner, 'GET', incomesA);
    assert.equal(listAfterPrimary.status, 200);
    assert.equal(listAfterPrimary.data.primaryIncomeId, professionalId);
    const activePrimaries = listAfterPrimary.data.items.filter(
      (item: { active: boolean; isPrimary: boolean }) => item.active && item.isPrimary
    );
    assert.equal(activePrimaries.length, 1, 'At most one active primary income may exist');

    // Previous primary (salariedId) had its isPrimary cleared and version incremented to 2
    const salariedRead = await call(owner, 'GET', `${incomesA}/${salariedId}`);
    assert.equal(salariedRead.status, 200);
    assert.equal(salariedRead.data.data.isPrimary, false);
    assert.equal(salariedRead.data.data.version, 2);

    // -------------------------------------------------------------------------
    // 6. Income update, stale version 409, concurrent update race consistency
    // -------------------------------------------------------------------------
    // Stale version 1 on salariedId (currently version 2) MUST return 409
    const staleUpdate = await call(owner, 'PUT', `${incomesA}/${salariedId}`, {
      version: 1,
      netMonthlyIncomeMinor: 15_000_000,
    });
    assert.equal(staleUpdate.status, 409);

    // Concurrent updates with same version 2: exactly ONE succeeds (200) and ONE conflicts (409)
    const concurrentUpdates = await Promise.all([
      call(owner, 'PUT', `${incomesA}/${salariedId}`, {
        version: 2,
        netMonthlyIncomeMinor: 15_000_000,
      }),
      call(owner, 'PUT', `${incomesA}/${salariedId}`, {
        version: 2,
        netMonthlyIncomeMinor: 16_000_000,
      }),
    ]);
    assert.deepEqual(
      concurrentUpdates.map((r) => r.status).sort(),
      [200, 409],
      'Concurrent updates on same version must serialize cleanly with one 200 and one 409'
    );
    const winningUpdate = concurrentUpdates.find((r) => r.status === 200)!;
    const winningSalariedNet = winningUpdate.data.data.netMonthlyIncomeMinor as number;
    assert.equal(
      winningUpdate.data.aggregateActiveNetMonthlyIncomeMinor,
      winningSalariedNet + 3_750_050
    );

    // Transition unknown income -> known income cleanly
    const unknownToKnown = await call(owner, 'PUT', `${incomesA}/${unknownId}`, {
      version: 1,
      incomeKnown: true,
      grossMonthlyIncomeMinor: 2_000_000,
      netMonthlyIncomeMinor: 1_500_000,
    });
    assert.equal(unknownToKnown.status, 200);
    assert.equal(unknownToKnown.data.data.incomeKnown, true);
    assert.equal(
      unknownToKnown.data.aggregateActiveNetMonthlyIncomeMinor,
      winningSalariedNet + 3_750_050 + 1_500_000
    );

    // -------------------------------------------------------------------------
    // 7. Re-confirm profile, then verify deactivate + reactivate invalidate confirmation
    //    and accurately exclude/re-include inactive records from aggregate
    // -------------------------------------------------------------------------
    const currentProfile = await call(owner, 'GET', `/api/leads/${leadA.leadId}/financial-profile`);
    const reconfirmed = await call(owner, 'PUT', `/api/leads/${leadA.leadId}/financial-profile`, {
      version: currentProfile.data.version,
      verificationStatus: 'customer_confirmed',
    });
    assert.equal(reconfirmed.status, 200);
    assert.equal(reconfirmed.data.verificationStatus, 'customer_confirmed');

    // Deactivate primary (professionalId, currently version 2) -> clears primary, excludes from sum, invalidates verification
    const deactivated = await call(owner, 'POST', `${incomesA}/${professionalId}/deactivate`, {
      version: 2,
    });
    assert.equal(deactivated.status, 200);
    assert.equal(deactivated.data.data.active, false);
    assert.equal(deactivated.data.data.isPrimary, false);
    assert.equal(deactivated.data.data.version, 3);
    assert.equal(deactivated.data.aggregateActiveNetMonthlyIncomeMinor, winningSalariedNet + 1_500_000);
    assert.equal(deactivated.data.verificationStatus, 'unverified');

    // Cannot set an inactive income record as primary (409)
    assert.equal(
      (await call(owner, 'POST', `${incomesA}/${professionalId}/set-primary`, { version: 3 })).status,
      409
    );

    // Cannot deactivate an already inactive record (409)
    assert.equal(
      (await call(owner, 'POST', `${incomesA}/${professionalId}/deactivate`, { version: 3 })).status,
      409
    );

    // Filter active-only via ?includeInactive=false
    const activeOnlyList = await call(owner, 'GET', `${incomesA}?includeInactive=false`);
    assert.equal(activeOnlyList.status, 200);
    assert.equal(activeOnlyList.data.activeIncomeCount, 3);
    assert.equal(activeOnlyList.data.totalIncomeCount, 4);
    assert.equal(activeOnlyList.data.items.length, 3);
    assert.equal(activeOnlyList.data.primaryIncomeId, null);

    // Reactivate professionalId (version 3 -> 4, active=true, isPrimary remains false)
    const reactivated = await call(owner, 'POST', `${incomesA}/${professionalId}/reactivate`, {
      version: 3,
    });
    assert.equal(reactivated.status, 200);
    assert.equal(reactivated.data.data.active, true);
    assert.equal(reactivated.data.data.isPrimary, false);
    assert.equal(reactivated.data.data.version, 4);
    assert.equal(
      reactivated.data.aggregateActiveNetMonthlyIncomeMinor,
      winningSalariedNet + 1_500_000 + 3_750_050
    );

    // -------------------------------------------------------------------------
    // 8. Owner-delegated financial:edit for TL (team-scoped!) & immediate revocation
    // -------------------------------------------------------------------------
    const settingsRes = await call(owner, 'GET', '/api/settings');
    assert.equal(settingsRes.status, 200);
    const originalRolePermissions = settingsRes.data.rolePermissions;

    try {
      const granted = originalRolePermissions.map((r: { role: string; actions: string[] }) =>
        r.role === 'tl'
          ? { ...r, actions: [...new Set([...r.actions, 'financial:edit'])] }
          : r
      );
      assert.equal(
        (await call(owner, 'PUT', '/api/settings/roles', { rolePermissions: granted })).status,
        200
      );

      // Priya (TL for team-mumbai) CAN now view and mutate leadA (team-mumbai)
      const tlListA = await call(tl, 'GET', incomesA);
      assert.equal(tlListA.status, 200);
      assert.equal(tlListA.data.canEditFinancial, true);

      const tlUpdateA = await call(tl, 'PUT', `${incomesA}/${professionalId}`, {
        version: 4,
        designationOrRole: 'Senior Independent Consultant',
      });
      assert.equal(tlUpdateA.status, 200);
      assert.equal(tlUpdateA.data.data.version, 5);

      // Priya (TL for team-mumbai) MUST STILL BE DENIED on leadB (team-delhi — out of team scope!)
      assert.equal((await call(tl, 'GET', incomesB)).status, 403);
      assert.equal(
        (
          await call(tl, 'PUT', `${incomesB}/${businessId}`, {
            version: 1,
            designationOrRole: 'Unauthorized Out-of-Team Edit',
          })
        ).status,
        403
      );

      // Telecaller STILL denied even when TL was granted financial:edit
      assert.equal((await call(callerMumbai, 'GET', incomesA)).status, 403);
    } finally {
      assert.equal(
        (
          await call(owner, 'PUT', '/api/settings/roles', {
            rolePermissions: originalRolePermissions,
          })
        ).status,
        200
      );
    }

    // Immediate revocation takes effect without re-login!
    assert.equal((await call(tl, 'GET', incomesA)).status, 403);
    assert.equal(
      (
        await call(tl, 'PUT', `${incomesA}/${professionalId}`, {
          version: 5,
          designationOrRole: 'After Revocation Should Fail',
        })
      ).status,
      403
    );

    // -------------------------------------------------------------------------
    // 9. Sanitized Audit Logs: all B03 events recorded, ZERO raw salary amounts leaked
    // -------------------------------------------------------------------------
    const auditRes = await call(owner, 'GET', '/api/audit-logs');
    assert.equal(auditRes.status, 200);
    const logs: Array<{ eventType: string; resourceId?: string; metadata?: Record<string, unknown> }> =
      Array.isArray(auditRes.data) ? auditRes.data : auditRes.data.logs ?? auditRes.data.items ?? [];

    const expectedEvents = [
      'FINANCIAL_INCOME_VIEWED',
      'FINANCIAL_INCOME_CREATED',
      'FINANCIAL_INCOME_UPDATED',
      'FINANCIAL_INCOME_DEACTIVATED',
      'FINANCIAL_INCOME_REACTIVATED',
      'FINANCIAL_INCOME_PRIMARY_CHANGED',
      'FINANCIAL_INCOME_AGGREGATE_RECOMPUTED',
      'FINANCIAL_VERIFICATION_INVALIDATED',
    ];
    const recordedEventTypes = new Set(logs.map((entry) => entry.eventType));
    for (const eventType of expectedEvents) {
      assert.ok(recordedEventTypes.has(eventType), `Expected audit event ${eventType} to be recorded`);
    }

    // Ensure no raw income amounts or turnover values appear in any B03 audit event metadata
    const b03Logs = logs.filter((entry) => expectedEvents.includes(entry.eventType));
    const serializedB03Logs = JSON.stringify(b03Logs);
    for (const sensitiveValue of [
      '18500075',
      '14250025',
      '3750050',
      '60000000',
      '4800000000',
      'Synthetic FinTech Systems',
    ]) {
      assert.equal(
        serializedB03Logs.includes(sensitiveValue),
        false,
        `Audit logs must not expose raw salary/employer value "${sensitiveValue}"`
      );
    }
  });
});
