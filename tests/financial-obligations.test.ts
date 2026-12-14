import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  computeObligationAggregate,
  sumExactMinorUnits,
} from '../server/repositories/financialProfilingRepository';
import { MAX_LOAN_AMOUNT_MINOR } from '../server/security/loanProductValidation';
import type { CustomerFinancialObligation } from '../src/types';

const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
const password = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';

interface ApiResponse {
  status: number;
  data: any;
}

async function call(
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<ApiResponse> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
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
  customerCategory = 'salaried'
): Promise<{ leadId: string; profileId: string; profileVersion: number }> {
  const leadRes = await call(ownerToken, 'POST', '/api/leads', {
    name: `Synthetic B04 ${randomUUID().slice(0, 8)}`,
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
    ageYears: 36,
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

async function reconfirmProfile(ownerToken: string, leadId: string): Promise<number> {
  const getRes = await call(ownerToken, 'GET', `/api/leads/${leadId}/financial-profile`);
  assert.equal(getRes.status, 200);
  const putRes = await call(ownerToken, 'PUT', `/api/leads/${leadId}/financial-profile`, {
    version: getRes.data.version,
    informationSource: 'customer_reported',
    verificationStatus: 'customer_confirmed',
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.data.verificationStatus, 'customer_confirmed');
  return putRes.data.version as number;
}

describe('DP-CRM-002-B04: Financial Obligations & Existing Loan Profiling', () => {
  let owner: string;
  let tl: string;
  let tlHead: string;
  let callerMumbai: string;
  let callerDelhi: string;
  let cto: string;
  let it: string;
  let platformAdmin: string;
  let platformSupport: string;
  let platformSecurity: string;
  let foreignOwner: string;

  let leadA: { leadId: string; profileId: string; profileVersion: number };
  let leadB: { leadId: string; profileId: string; profileVersion: number };
  let obligA: string;
  let obligB: string;

  let carLoanId: string;
  let personalLoanId: string;
  let creditCardId: string;
  let bnplId: string;
  let jointHomeLoanId: string;
  let jointUnattributedId: string;
  let guarantorLoanId: string;
  let unknownRepaymentId: string;
  let zeroRepaymentId: string;
  let settledLoanId: string;
  let writtenOffLoanId: string;
  let toBeForeclosedId: string;
  let leadBObligationId: string;

  test('00. Setup synthetic authenticated actors and isolated draft financial profiles', async () => {
    owner = await login('rahul@telecrm.in');
    tl = await login('priya@telecrm.in');
    tlHead = await login('ananya@telecrm.in');
    callerMumbai = await login('amit@telecrm.in');
    callerDelhi = await login('sneha@telecrm.in');
    cto = await login('vikas@telecrm.in');
    it = await login('karan@telecrm.in');
    platformAdmin = await login('admin@platform.internal');
    platformSupport = await login('support@platform.internal');
    platformSecurity = await login('security@platform.internal');
    foreignOwner = await login('sameer@zenithedtech.in');

    leadA = await createLeadWithDraftProfile(owner, 'usr-3', 'salaried');
    leadB = await createLeadWithDraftProfile(owner, 'usr-4', 'self_employed_business');
    obligA = `/api/leads/${leadA.leadId}/financial-profile/obligations`;
    obligB = `/api/leads/${leadB.leadId}/financial-profile/obligations`;

    const leadBCreate = await call(owner, 'POST', obligB, {
      obligationType: 'business_loan',
      lenderName: 'Synthetic Business NBFC',
      monthlyEmiMinor: 2_500_000,
      informationSource: 'customer_reported',
    });
    assert.equal(leadBCreate.status, 201);
    leadBObligationId = leadBCreate.data.data.id;
  });

  // =========================================================================
  // GROUP 1: FUNCTIONAL & LIFECYCLE SCENARIOS
  // =========================================================================
  test('01. Create secured loan obligation (car_loan) with full metadata & verification invalidation', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'car_loan',
      lenderName: 'Synthetic Auto Bank',
      borrowerRelationship: 'primary_borrower',
      loanPurpose: 'Existing hatchback purchase',
      informationSource: 'customer_reported',
      verificationStatus: 'customer_confirmed',
      currency: 'INR',
      repaymentKnown: true,
      monthlyEmiMinor: 1_825_033, // ₹18,250.33
      outstandingPrincipalMinor: 42_000_000,
      originalSanctionedAmountMinor: 65_000_000,
      originalDisbursedAmountMinor: 64_500_000,
      interestRateBps: 925,
      interestRateType: 'fixed',
      originalTenureMonths: 60,
      remainingTenureMonths: 36,
      commencementDate: '2024-04-01',
      expectedMaturityDate: '2029-04-01',
      nextRepaymentDate: '2026-12-05',
      emisPaidCount: 24,
      emisRemainingCount: 36,
      overdueStatus: 'none',
      overdueAmountMinor: 0,
      bounceCount3m: 0,
      bounceCount6m: 0,
      bounceCount12m: 1,
      missedCount3m: 0,
      missedCount6m: 0,
      missedCount12m: 0,
      notes: 'Synthetic primary auto loan',
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    carLoanId = res.data.data.id;
    assert.equal(res.data.data.obligationCategory, 'secured_loan');
    assert.equal(res.data.data.isSecured, true);
    assert.equal(res.data.data.monthlyEmiMinor, 1_825_033);
    assert.equal(res.data.data.version, 1);
    assert.equal(res.data.data.consistencyReviewRequired, false);
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 1_825_033);
    assert.equal(res.data.aggregate.completenessStatus, 'complete');
    // Profile was customer_confirmed -> creating an obligation invalidates profile confirmation
    assert.equal(res.data.verificationStatus, 'unverified');
  });

  test('02. Create unsecured loan obligation (personal_loan) with exact minor-unit summation', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'personal_loan',
      lenderName: 'Synthetic Personal Finserv',
      monthlyEmiMinor: 1_174_967, // ₹11,749.67 -> exact sum with 1_825_033 = 3_000_000
      outstandingPrincipalMinor: 15_000_000,
      originalSanctionedAmountMinor: 25_000_000,
      interestRateBps: 1350,
      interestRateType: 'reducing_balance',
      originalTenureMonths: 36,
      remainingTenureMonths: 18,
      overdueStatus: 'overdue',
      overdueAmountMinor: 500_000,
      bounceCount3m: 1,
      bounceCount6m: 1,
      bounceCount12m: 2,
      missedCount3m: 0,
      missedCount6m: 1,
      missedCount12m: 2,
      commencementDate: '2025-01-10',
      lastMissedRepaymentDate: '2026-08-10',
      isRestructured: true,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    personalLoanId = res.data.data.id;
    assert.equal(res.data.data.obligationCategory, 'unsecured_loan');
    assert.equal(res.data.data.isSecured, false);
    assert.equal(res.data.data.isRestructured, true);
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 3_000_000);
    assert.equal(res.data.aggregate.knownRepaymentCount, 2);
  });

  test('03. Create revolving credit obligation (credit_card) without treating balance or limit as EMI', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'credit_card',
      lenderName: 'Synthetic Card Bank',
      repaymentKnown: true,
      monthlyEmiMinor: 450_025, // declared recurring monthly commitment only
      creditLimitMinor: 50_000_000, // ₹5,00,000 limit - MUST NOT enter monthly sum
      outstandingPrincipalMinor: 12_500_000, // ₹1,25,000 balance - MUST NOT enter monthly sum
      minimumMonthlyRepaymentMinor: 625_000, // min due - MUST NOT override declared monthlyEmiMinor
      informationSource: 'customer_reported',
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    creditCardId = res.data.data.id;
    assert.equal(res.data.data.obligationCategory, 'revolving_credit');
    assert.equal(res.data.data.isSecured, false);
    assert.equal(res.data.data.creditLimitMinor, 50_000_000);
    assert.equal(res.data.data.outstandingPrincipalMinor, 12_500_000);
    assert.equal(res.data.data.minimumMonthlyRepaymentMinor, 625_000);
    // Exact sum: 3_000_000 + 450_025 = 3_450_025
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 3_450_025);
  });

  test('04. Create other declared obligation (bnpl)', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'bnpl',
      lenderName: 'Synthetic PayLater',
      monthlyEmiMinor: 149_975, // exact sum: 3_450_025 + 149_975 = 3_600_000
      remainingTenureMonths: 4,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    bnplId = res.data.data.id;
    assert.equal(res.data.data.obligationCategory, 'other_declared');
    assert.equal(res.data.data.isSecured, null);
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 3_600_000);
  });

  test('05. Record co-borrower obligation WITH attributable share (sums only customer share)', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'home_loan',
      lenderName: 'Synthetic Housing Finance',
      borrowerRelationship: 'co_borrower',
      repaymentKnown: true,
      monthlyEmiMinor: 5_000_000, // total EMI ₹50,000
      customerAttributableMonthlyMinor: 2_000_000, // customer share ₹20,000
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    jointHomeLoanId = res.data.data.id;
    // Must add ONLY 2_000_000 (not 5_000_000): 3_600_000 + 2_000_000 = 5_600_000
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 5_600_000);
    assert.equal(res.data.aggregate.completenessStatus, 'complete');
  });

  test('06. Record guarantor obligation as contingent liability (excluded from direct monthly total)', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'commercial_vehicle_loan',
      lenderName: 'Synthetic Fleet Lender',
      borrowerRelationship: 'guarantor',
      repaymentKnown: true,
      monthlyEmiMinor: 9_000_000,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    guarantorLoanId = res.data.data.id;
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 5_600_000);
    assert.equal(res.data.aggregate.contingentLiabilityCount, 1);
    assert.equal(res.data.aggregate.completenessStatus, 'complete');
  });

  test('07. Record joint_borrower without attributable share -> marks aggregate incomplete (never guesses 100% or 0)', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'loan_against_property',
      lenderName: 'Synthetic LAP Lender',
      borrowerRelationship: 'joint_borrower',
      repaymentKnown: true,
      monthlyEmiMinor: 3_000_000,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    jointUnattributedId = res.data.data.id;
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 5_600_000);
    assert.equal(res.data.aggregate.unknownRepaymentCount, 1);
    assert.equal(res.data.aggregate.completenessStatus, 'incomplete');
  });

  test('08. Distinguish unknown repayment (repaymentKnown: false) from explicit zero repayment (monthlyEmiMinor: 0)', async () => {
    const unknownRes = await call(owner, 'POST', obligA, {
      obligationType: 'informal_borrowing',
      lenderName: 'Synthetic Family Loan',
      repaymentKnown: false,
    });
    assert.equal(unknownRes.status, 201, JSON.stringify(unknownRes.data));
    unknownRepaymentId = unknownRes.data.data.id;
    assert.equal(unknownRes.data.data.repaymentKnown, false);
    assert.equal(unknownRes.data.data.monthlyEmiMinor, null);
    assert.equal(unknownRes.data.aggregate.unknownRepaymentCount, 2);
    assert.equal(unknownRes.data.aggregate.completenessStatus, 'incomplete');

    const zeroRes = await call(owner, 'POST', obligA, {
      obligationType: 'gold_loan',
      lenderName: 'Synthetic Gold Finance',
      repaymentKnown: true,
      monthlyEmiMinor: 0, // bullet repayment gold loan with ₹0 monthly EMI
      outstandingPrincipalMinor: 30_000_000,
    });
    assert.equal(zeroRes.status, 201, JSON.stringify(zeroRes.data));
    zeroRepaymentId = zeroRes.data.data.id;
    assert.equal(zeroRes.data.data.repaymentKnown, true);
    assert.equal(zeroRes.data.data.monthlyEmiMinor, 0);
    assert.equal(zeroRes.data.aggregate.knownActiveMonthlyObligationsMinor, 5_600_000);
    assert.equal(zeroRes.data.aggregate.knownRepaymentCount, 6);
    assert.equal(zeroRes.data.aggregate.unknownRepaymentCount, 2);
  });

  test('09. Record settled & written_off special-status obligations (never treated as repaid closed)', async () => {
    const settledRes = await call(owner, 'POST', obligA, {
      obligationType: 'personal_loan',
      lenderName: 'Synthetic Settled Lender',
      lifecycleStatus: 'settled',
      isSettled: true,
      repaymentKnown: false,
      closureDate: '2025-11-15',
    });
    assert.equal(settledRes.status, 201, JSON.stringify(settledRes.data));
    settledLoanId = settledRes.data.data.id;
    assert.equal(settledRes.data.data.lifecycleStatus, 'settled');
    assert.equal(settledRes.data.data.isSettled, true);
    assert.equal(settledRes.data.aggregate.unresolvedSpecialStatusCount, 1);
    assert.equal(settledRes.data.aggregate.closedObligationCount, 0);

    const writtenOffRes = await call(owner, 'POST', obligA, {
      obligationType: 'credit_card',
      lenderName: 'Synthetic WrittenOff Bank',
      lifecycleStatus: 'written_off',
      repaymentKnown: false,
    });
    assert.equal(writtenOffRes.status, 201, JSON.stringify(writtenOffRes.data));
    writtenOffLoanId = writtenOffRes.data.data.id;
    assert.equal(writtenOffRes.data.aggregate.unresolvedSpecialStatusCount, 2);
    assert.equal(writtenOffRes.data.aggregate.closedObligationCount, 0);
  });

  test('10. Record toBeForeclosed active loan (REMAINS included in current monthly sum; toggling flag does not drop liability)', async () => {
    const res = await call(owner, 'POST', obligA, {
      obligationType: 'two_wheeler_loan',
      lenderName: 'Synthetic Bike Finance',
      monthlyEmiMinor: 400_000,
      toBeForeclosed: true,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    toBeForeclosedId = res.data.data.id;
    // Active loan planned for foreclosure MUST remain included in current monthly liabilities
    assert.equal(res.data.aggregate.knownActiveMonthlyObligationsMinor, 6_000_000);
    assert.equal(res.data.aggregate.plannedForeclosureCount, 1);
    assert.equal(res.data.aggregate.plannedForeclosureKnownMonthlyMinor, 400_000);

    // Toggle toBeForeclosed to false -> current monthly liability MUST NOT change (remains 6_000_000)
    const toggled = await call(owner, 'PUT', `${obligA}/${toBeForeclosedId}`, {
      version: 1,
      toBeForeclosed: false,
    });
    assert.equal(toggled.status, 200);
    assert.equal(toggled.data.aggregate.knownActiveMonthlyObligationsMinor, 6_000_000);
    assert.equal(toggled.data.aggregate.plannedForeclosureCount, 0);
    assert.equal(toggled.data.aggregate.plannedForeclosureKnownMonthlyMinor, 0);

    // Toggle back to true -> current monthly liability STILL stays 6_000_000 (planned foreclosure metadata updates only)
    const restored = await call(owner, 'PUT', `${obligA}/${toBeForeclosedId}`, {
      version: 2,
      toBeForeclosed: true,
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.aggregate.knownActiveMonthlyObligationsMinor, 6_000_000);
    assert.equal(restored.data.aggregate.plannedForeclosureCount, 1);
    assert.equal(restored.data.aggregate.plannedForeclosureKnownMonthlyMinor, 400_000);
  });

  test('11. Real-world consistencyReviewRequired flag when outstandingPrincipalMinor > originalSanctionedAmountMinor', async () => {
    const res = await call(owner, 'PUT', `${obligA}/${personalLoanId}`, {
      version: 1,
      outstandingPrincipalMinor: 28_000_000, // exceeds originalSanctionedAmountMinor (25_000_000) due to capitalized interest
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.data.consistencyReviewRequired, true);
    assert.equal(res.data.data.version, 2);

    const singleRes = await call(owner, 'GET', `${obligA}/${personalLoanId}`);
    assert.equal(singleRes.status, 200);
    assert.equal(singleRes.data.data.consistencyReviewRequired, true);
  });

  test('12. List obligations with category, relationship, lifecycle, and includeInactive filters', async () => {
    const byCategory = await call(owner, 'GET', `${obligA}?obligationCategory=revolving_credit`);
    assert.equal(byCategory.status, 200);
    assert.equal(byCategory.data.items.length, 2);
    assert.equal(byCategory.data.aggregate.knownActiveMonthlyObligationsMinor, 6_000_000);

    const byRel = await call(owner, 'GET', `${obligA}?borrowerRelationship=guarantor`);
    assert.equal(byRel.status, 200);
    assert.equal(byRel.data.items.length, 1);
    assert.equal(byRel.data.items[0].id, guarantorLoanId);

    const byLifecycle = await call(owner, 'GET', `${obligA}?lifecycleStatus=settled`);
    assert.equal(byLifecycle.status, 200);
    assert.equal(byLifecycle.data.items.length, 1);
    assert.equal(byLifecycle.data.items[0].id, settledLoanId);
  });

  test('13. Resolve unknown repayments -> aggregate completeness transitions to requires_review (due to settled/written_off)', async () => {
    // Provide customerAttributableMonthlyMinor on jointUnattributedId
    const upd1 = await call(owner, 'PUT', `${obligA}/${jointUnattributedId}`, {
      version: 1,
      customerAttributableMonthlyMinor: 1_500_000,
    });
    assert.equal(upd1.status, 200);
    assert.equal(upd1.data.aggregate.knownActiveMonthlyObligationsMinor, 7_500_000);
    assert.equal(upd1.data.aggregate.unknownRepaymentCount, 1);
    assert.equal(upd1.data.aggregate.completenessStatus, 'incomplete');

    // Provide known monthlyEmiMinor on unknownRepaymentId
    const upd2 = await call(owner, 'PUT', `${obligA}/${unknownRepaymentId}`, {
      version: 1,
      repaymentKnown: true,
      monthlyEmiMinor: 300_000,
    });
    assert.equal(upd2.status, 200);
    assert.equal(upd2.data.aggregate.knownActiveMonthlyObligationsMinor, 7_800_000);
    assert.equal(upd2.data.aggregate.unknownRepaymentCount, 0);
    // Settled + written_off still active -> completeness is requires_review
    assert.equal(upd2.data.aggregate.completenessStatus, 'requires_review');
  });

  test('14. Deactivate and reactivate obligation without marking closed, with verification invalidation', async () => {
    await reconfirmProfile(owner, leadA.leadId);

    // Deactivate bnplId (monthlyEmiMinor: 149_975) -> lifecycleStatus MUST remain 'active'
    const deact = await call(owner, 'POST', `${obligA}/${bnplId}/deactivate`, { version: 1 });
    assert.equal(deact.status, 200, JSON.stringify(deact.data));
    assert.equal(deact.data.data.active, false);
    assert.equal(deact.data.data.lifecycleStatus, 'active');
    assert.equal(deact.data.data.version, 2);
    assert.equal(deact.data.aggregate.knownActiveMonthlyObligationsMinor, 7_800_000 - 149_975);
    assert.equal(deact.data.verificationStatus, 'unverified');

    // Double deactivate rejected (409)
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${bnplId}/deactivate`, { version: 2 })).status,
      409
    );

    // Closing an inactive obligation is rejected (409)
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${bnplId}/close`, { version: 2 })).status,
      409
    );

    // Active-only filter excludes bnplId
    const activeOnly = await call(owner, 'GET', `${obligA}?includeInactive=false`);
    assert.equal(activeOnly.status, 200);
    assert.equal(
      activeOnly.data.items.some((x: { id: string }) => x.id === bnplId),
      false
    );

    await reconfirmProfile(owner, leadA.leadId);

    // Reactivate bnplId -> restores exact aggregate and invalidates confirmation
    const react = await call(owner, 'POST', `${obligA}/${bnplId}/reactivate`, { version: 2 });
    assert.equal(react.status, 200, JSON.stringify(react.data));
    assert.equal(react.data.data.active, true);
    assert.equal(react.data.data.version, 3);
    assert.equal(react.data.aggregate.knownActiveMonthlyObligationsMinor, 7_800_000);
    assert.equal(react.data.verificationStatus, 'unverified');

    // Double reactivate rejected (409)
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${bnplId}/reactivate`, { version: 3 })).status,
      409
    );
  });

  test('15. Controlled closure workflow (closed & foreclosed), historical preservation & invalid closure rejections', async () => {
    await reconfirmProfile(owner, leadA.leadId);

    // Reject closing settled or written_off obligation as repaid (409)
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${settledLoanId}/close`, { version: 1 })).status,
      409
    );
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${writtenOffLoanId}/close`, { version: 1 })).status,
      409
    );

    // Reject closureDate earlier than commencementDate (400)
    assert.equal(
      (
        await call(owner, 'POST', `${obligA}/${carLoanId}/close`, {
          version: 1,
          closureStatus: 'foreclosed',
          closureDate: '2020-01-01',
        })
      ).status,
      400
    );

    // Close carLoanId as foreclosed -> preserves EMI/sanctioned/tenure, excludes 1_825_033 from active monthly total
    const foreclosed = await call(owner, 'POST', `${obligA}/${carLoanId}/close`, {
      version: 1,
      closureStatus: 'foreclosed',
      closureDate: '2026-12-01',
      notes: 'Foreclosed prior to new vehicle purchase',
    });
    assert.equal(foreclosed.status, 200, JSON.stringify(foreclosed.data));
    assert.equal(foreclosed.data.data.lifecycleStatus, 'foreclosed');
    assert.equal(foreclosed.data.data.closureDate, '2026-12-01');
    assert.equal(foreclosed.data.data.monthlyEmiMinor, 1_825_033); // preserved!
    assert.equal(foreclosed.data.data.originalSanctionedAmountMinor, 65_000_000); // preserved!
    assert.equal(foreclosed.data.data.version, 2);
    assert.equal(foreclosed.data.aggregate.closedObligationCount, 1);
    assert.equal(foreclosed.data.aggregate.knownActiveMonthlyObligationsMinor, 7_800_000 - 1_825_033);
    assert.equal(foreclosed.data.verificationStatus, 'unverified');

    // Re-closing already foreclosed obligation rejected (409)
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${carLoanId}/close`, { version: 2 })).status,
      409
    );

    // Close bnplId as closed
    const closedBnpl = await call(owner, 'POST', `${obligA}/${bnplId}/close`, {
      version: 3,
      closureStatus: 'closed',
      closureDate: '2026-12-10',
    });
    assert.equal(closedBnpl.status, 200);
    assert.equal(closedBnpl.data.data.lifecycleStatus, 'closed');
    assert.equal(closedBnpl.data.aggregate.closedObligationCount, 2);
    assert.equal(
      closedBnpl.data.aggregate.knownActiveMonthlyObligationsMinor,
      7_800_000 - 1_825_033 - 149_975
    );
  });

  test('16. Generic PUT rejects setting active, closing/foreclosing, setting closureDate, or reopening/editing closed obligations', async () => {
    // Attempt to set active via generic PUT -> 400
    assert.equal(
      (
        await call(owner, 'PUT', `${obligA}/${creditCardId}`, {
          version: 1,
          active: false,
        })
      ).status,
      400
    );

    // Attempt to transition to closed or foreclosed via generic PUT -> 400
    assert.equal(
      (
        await call(owner, 'PUT', `${obligA}/${creditCardId}`, {
          version: 1,
          lifecycleStatus: 'closed',
        })
      ).status,
      400
    );
    assert.equal(
      (
        await call(owner, 'PUT', `${obligA}/${creditCardId}`, {
          version: 1,
          lifecycleStatus: 'foreclosed',
        })
      ).status,
      400
    );

    // Attempt to set closureDate via generic PUT -> 400
    assert.equal(
      (
        await call(owner, 'PUT', `${obligA}/${creditCardId}`, {
          version: 1,
          closureDate: '2026-12-10',
        })
      ).status,
      400
    );

    // Attempt to reopen or edit an already foreclosed obligation via PUT -> 409
    assert.equal(
      (
        await call(owner, 'PUT', `${obligA}/${carLoanId}`, {
          version: 2,
          lifecycleStatus: 'active',
        })
      ).status,
      409
    );
    assert.equal(
      (
        await call(owner, 'PUT', `${obligA}/${carLoanId}`, {
          version: 2,
          lenderName: 'Tampered Lender Name',
        })
      ).status,
      409
    );
  });

  test('17. Obligation verificationStatus requires informationSource and resets to unverified on subsequent edit', async () => {
    // Reject customer_confirmed when informationSource is not_recorded
    const badConfirm = await call(owner, 'POST', obligA, {
      obligationType: 'personal_loan',
      monthlyEmiMinor: 100_000,
      informationSource: 'not_recorded',
      verificationStatus: 'customer_confirmed',
    });
    assert.equal(badConfirm.status, 400);

    // Edit creditCardId with customer_confirmed + customer_reported -> confirmed
    const confirmed = await call(owner, 'PUT', `${obligA}/${creditCardId}`, {
      version: 1,
      informationSource: 'customer_reported',
      verificationStatus: 'customer_confirmed',
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.data.data.verificationStatus, 'customer_confirmed');

    // Subsequent edit without explicit verificationStatus resets obligation verificationStatus -> unverified
    const edited = await call(owner, 'PUT', `${obligA}/${creditCardId}`, {
      version: 2,
      notes: 'Updated card statement note',
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.data.verificationStatus, 'unverified');
  });

  // =========================================================================
  // GROUP 2: FINANCIAL ACCURACY, VALIDATION & PROHIBITED FIELD REJECTIONS
  // =========================================================================
  test('18. Validation rejects negative, fractional, string, unsafe integers, and contradictory monetary/repayment inputs', async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['negative monthlyEmiMinor', { obligationType: 'car_loan', monthlyEmiMinor: -100 }],
      ['fractional monthlyEmiMinor', { obligationType: 'car_loan', monthlyEmiMinor: 1000.5 }],
      ['string monthlyEmiMinor', { obligationType: 'car_loan', monthlyEmiMinor: '100000' }],
      [
        'unsafe integer monthlyEmiMinor',
        { obligationType: 'car_loan', monthlyEmiMinor: Number.MAX_SAFE_INTEGER + 10 },
      ],
      ['repaymentKnown false with EMI', { obligationType: 'car_loan', repaymentKnown: false, monthlyEmiMinor: 100 }],
      ['repaymentKnown true with null EMI', { obligationType: 'car_loan', repaymentKnown: true, monthlyEmiMinor: null }],
      [
        'attributable share exceeds total EMI',
        {
          obligationType: 'home_loan',
          borrowerRelationship: 'co_borrower',
          monthlyEmiMinor: 1_000_000,
          customerAttributableMonthlyMinor: 1_500_000,
        },
      ],
      ['currency mismatch USD on INR profile', { obligationType: 'car_loan', currency: 'USD', monthlyEmiMinor: 100_000 }],
    ];

    for (const [label, payload] of cases) {
      const res = await call(owner, 'POST', obligA, payload);
      assert.equal(res.status, 400, `Expected 400 for ${label}, got ${res.status}: ${JSON.stringify(res.data)}`);
    }
  });

  test('19. Validation rejects category/type mismatch, isSecured contradiction, tenure/rate/bounce/missed/date/overdue contradictions', async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['category/type mismatch', { obligationCategory: 'secured_loan', obligationType: 'credit_card', monthlyEmiMinor: 100_000 }],
      ['secured_loan with isSecured false', { obligationType: 'car_loan', isSecured: false, monthlyEmiMinor: 100_000 }],
      ['unsecured_loan with isSecured true', { obligationType: 'personal_loan', isSecured: true, monthlyEmiMinor: 100_000 }],
      [
        'remainingTenure > originalTenure',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, originalTenureMonths: 36, remainingTenureMonths: 40 },
      ],
      [
        'emisPaidCount > originalTenure',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, originalTenureMonths: 24, emisPaidCount: 25 },
      ],
      ['interestRateBps > 100000', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, interestRateBps: 100001 }],
      [
        'bounceCount3m > bounceCount6m',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, bounceCount3m: 3, bounceCount6m: 2 },
      ],
      [
        'bounceCount6m > bounceCount12m',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, bounceCount6m: 4, bounceCount12m: 2 },
      ],
      [
        'missedCount3m > missedCount12m',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, missedCount3m: 2, missedCount12m: 1 },
      ],
      [
        'invalid calendar date 2025-02-30',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, commencementDate: '2025-02-30' },
      ],
      [
        'commencementDate > expectedMaturityDate',
        {
          obligationType: 'car_loan',
          monthlyEmiMinor: 100_000,
          commencementDate: '2026-06-01',
          expectedMaturityDate: '2026-01-01',
        },
      ],
      [
        'lastMissedRepaymentDate < commencementDate',
        {
          obligationType: 'car_loan',
          monthlyEmiMinor: 100_000,
          commencementDate: '2026-06-01',
          lastMissedRepaymentDate: '2026-05-01',
        },
      ],
      [
        'overdueStatus none with positive overdueAmount',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, overdueStatus: 'none', overdueAmountMinor: 500 },
      ],
      [
        'overdueStatus unknown with non-null overdueAmount',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, overdueStatus: 'unknown', overdueAmountMinor: 0 },
      ],
      [
        'lifecycleStatus settled with isSettled false',
        { obligationType: 'personal_loan', lifecycleStatus: 'settled', isSettled: false, repaymentKnown: false },
      ],
      [
        'closureDate on active loan',
        { obligationType: 'car_loan', monthlyEmiMinor: 100_000, lifecycleStatus: 'active', closureDate: '2026-12-01' },
      ],
    ];

    for (const [label, payload] of cases) {
      const res = await call(owner, 'POST', obligA, payload);
      assert.equal(res.status, 400, `Expected 400 for ${label}, got ${res.status}: ${JSON.stringify(res.data)}`);
    }
  });

  test('20. Validation rejects prohibited KYC, loan account/card/CVV/PIN/OTP, underwriting (FOIR/DTI/LTV), client aggregates, and unknown query params', async () => {
    const prohibitedPayloads: Array<[string, Record<string, unknown>]> = [
      ['loanAccountNumber', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, loanAccountNumber: 'LN-999999' }],
      ['cardNumber', { obligationType: 'credit_card', monthlyEmiMinor: 100_000, cardNumber: '4111111111111111' }],
      ['cvv', { obligationType: 'credit_card', monthlyEmiMinor: 100_000, cvv: '123' }],
      ['pin', { obligationType: 'credit_card', monthlyEmiMinor: 100_000, pin: '1234' }],
      ['otp', { obligationType: 'credit_card', monthlyEmiMinor: 100_000, otp: '654321' }],
      ['aadhaarNumber', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, aadhaarNumber: '123412341234' }],
      ['panNumber', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, panNumber: 'ABCDE1234F' }],
      ['foir', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, foir: 42 }],
      ['dtiRatio', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, dtiRatio: 0.4 }],
      ['ltvRatio', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, ltvRatio: 0.8 }],
      ['disposableIncome', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, disposableIncome: 500_000 }],
      ['monthlyExistingObligationsMinor', { obligationType: 'car_loan', monthlyEmiMinor: 100_000, monthlyExistingObligationsMinor: 0 }],
    ];

    for (const [label, payload] of prohibitedPayloads) {
      const res = await call(owner, 'POST', obligA, payload);
      assert.equal(res.status, 400, `Expected 400 for prohibited field ${label}, got ${res.status}`);
    }

    // Unknown query parameter rejected
    assert.equal((await call(owner, 'GET', `${obligA}?unexpectedFilter=1`)).status, 400);
    // Invalid filter enum rejected
    assert.equal((await call(owner, 'GET', `${obligA}?obligationCategory=invalid_cat`)).status, 400);
    assert.equal((await call(owner, 'GET', `${obligA}?includeInactive=maybe`)).status, 400);
  });

  test('21. Pure exact aggregator rejects arithmetic overflow and mixed currencies directly', () => {
    assert.throws(
      () => sumExactMinorUnits([MAX_LOAN_AMOUNT_MINOR, 1], 'monthlyExistingObligationsMinor'),
      /exceeds supported monetary bounds/
    );

    const syntheticRow: CustomerFinancialObligation = {
      id: 'cfo_unit_1',
      tenantId: 'tenant-apex',
      financialProfileId: 'cfp_unit_1',
      obligationCategory: 'secured_loan',
      obligationType: 'car_loan',
      isSecured: true,
      lenderName: 'Synthetic Unit Bank',
      borrowerRelationship: 'primary_borrower',
      loanPurpose: null,
      informationSource: 'customer_reported',
      verificationStatus: 'unverified',
      currency: 'USD',
      repaymentKnown: true,
      monthlyEmiMinor: 100_000,
      customerAttributableMonthlyMinor: null,
      outstandingPrincipalMinor: null,
      originalSanctionedAmountMinor: null,
      originalDisbursedAmountMinor: null,
      creditLimitMinor: null,
      minimumMonthlyRepaymentMinor: null,
      interestRateBps: null,
      interestRateType: null,
      originalTenureMonths: null,
      remainingTenureMonths: null,
      commencementDate: null,
      expectedMaturityDate: null,
      nextRepaymentDate: null,
      emisPaidCount: null,
      emisRemainingCount: null,
      overdueStatus: 'unknown',
      overdueAmountMinor: null,
      bounceCount3m: null,
      bounceCount6m: null,
      bounceCount12m: null,
      missedCount3m: null,
      missedCount6m: null,
      missedCount12m: null,
      lastMissedRepaymentDate: null,
      isRestructured: false,
      isSettled: false,
      lifecycleStatus: 'active',
      closureDate: null,
      toBeForeclosed: false,
      active: true,
      version: 1,
      notes: null,
      createdBy: null,
      updatedBy: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    assert.throws(
      () => computeObligationAggregate([syntheticRow], 'INR'),
      /mismatched currencies/
    );
  });

  // =========================================================================
  // GROUP 3: SECURITY, RBAC, TENANT ISOLATION & AUDIT SANITIZATION
  // =========================================================================
  test('22. Unauthenticated requests rejected (401) across obligation endpoints', async () => {
    assert.equal((await call(null, 'GET', obligA)).status, 401);
    assert.equal((await call(null, 'POST', obligA, { obligationType: 'car_loan', monthlyEmiMinor: 100 })).status, 401);
    assert.equal((await call(null, 'GET', `${obligA}/${creditCardId}`)).status, 401);
    assert.equal((await call(null, 'PUT', `${obligA}/${creditCardId}`, { version: 3, notes: 'x' })).status, 401);
    assert.equal((await call(null, 'POST', `${obligA}/${creditCardId}/deactivate`, { version: 3 })).status, 401);
    assert.equal((await call(null, 'POST', `${obligA}/${creditCardId}/close`, { version: 3 })).status, 401);
  });

  test('23. Strict RBAC denies telecaller, undelegated TL/TL Head/CTO/IT, platform staff; basic profile never leaks obligation totals to telecaller', async () => {
    // Telecaller can view basic B02 profile for assigned lead, but MUST NOT receive obligation totals
    const teleBasicProfile = await call(callerMumbai, 'GET', `/api/leads/${leadA.leadId}/financial-profile`);
    assert.equal(teleBasicProfile.status, 200);
    assert.equal('monthlyExistingObligationsMinor' in teleBasicProfile.data, false);
    assert.equal('monthlyNetIncomeMinor' in teleBasicProfile.data, false);

    for (const [label, token] of [
      ['telecaller (assigned)', callerMumbai],
      ['telecaller (other team)', callerDelhi],
      ['tl (undelegated)', tl],
      ['tl_head (undelegated)', tlHead],
      ['cto (undelegated)', cto],
      ['it (undelegated)', it],
      ['platform_admin', platformAdmin],
      ['platform_support', platformSupport],
      ['platform_security', platformSecurity],
    ] as const) {
      assert.equal((await call(token, 'GET', obligA)).status, 403, `GET list should be 403 for ${label}`);
      assert.equal((await call(token, 'GET', `${obligA}/${creditCardId}`)).status, 403, `GET single should be 403 for ${label}`);
      assert.equal(
        (await call(token, 'POST', obligA, { obligationType: 'car_loan', monthlyEmiMinor: 100_000 })).status,
        403,
        `POST create should be 403 for ${label}`
      );
      assert.equal(
        (await call(token, 'PUT', `${obligA}/${creditCardId}`, { version: 3, notes: 'denied' })).status,
        403,
        `PUT update should be 403 for ${label}`
      );
      assert.equal(
        (await call(token, 'POST', `${obligA}/${creditCardId}/deactivate`, { version: 3 })).status,
        403,
        `POST deactivate should be 403 for ${label}`
      );
      assert.equal(
        (await call(token, 'POST', `${obligA}/${creditCardId}/close`, { version: 3 })).status,
        403,
        `POST close should be 403 for ${label}`
      );
    }
  });

  test('24. Cross-tenant non-disclosure (404) and cross-profile obligation ID isolation (404)', async () => {
    // Foreign tenant owner gets 404 (not 403/200) on all routes
    assert.equal((await call(foreignOwner, 'GET', obligA)).status, 404);
    assert.equal((await call(foreignOwner, 'GET', `${obligA}/${creditCardId}`)).status, 404);
    assert.equal(
      (await call(foreignOwner, 'POST', obligA, { obligationType: 'car_loan', monthlyEmiMinor: 100_000 })).status,
      404
    );
    assert.equal(
      (await call(foreignOwner, 'PUT', `${obligA}/${creditCardId}`, { version: 3, notes: 'x' })).status,
      404
    );
    assert.equal(
      (await call(foreignOwner, 'POST', `${obligA}/${creditCardId}/close`, { version: 3 })).status,
      404
    );

    // Same tenant, wrong profile: accessing leadB's obligation via leadA's route returns 404
    assert.equal((await call(owner, 'GET', `${obligA}/${leadBObligationId}`)).status, 404);
    assert.equal(
      (await call(owner, 'PUT', `${obligA}/${leadBObligationId}`, { version: 1, notes: 'cross' })).status,
      404
    );
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${leadBObligationId}/close`, { version: 1 })).status,
      404
    );

    // Non-existent obligation ID returns 404; invalid identifier format returns 400
    assert.equal((await call(owner, 'GET', `${obligA}/cfo_does_not_exist`)).status, 404);
    assert.equal((await call(owner, 'GET', `${obligA}/bad$id!`)).status, 400);
  });

  test('25. Owner-delegated financial:edit grants team-scoped obligation access and revokes immediately', async () => {
    const settingsRes = await call(owner, 'GET', '/api/settings');
    assert.equal(settingsRes.status, 200);
    const originalRolePermissions = settingsRes.data.rolePermissions;

    try {
      const granted = originalRolePermissions.map((r: { role: string; actions: string[] }) =>
        r.role === 'tl' ? { ...r, actions: [...new Set([...r.actions, 'financial:edit'])] } : r
      );
      assert.equal(
        (await call(owner, 'PUT', '/api/settings/roles', { rolePermissions: granted })).status,
        200
      );

      // Priya (TL for team-mumbai) CAN access and update leadA (team-mumbai)
      const tlListA = await call(tl, 'GET', obligA);
      assert.equal(tlListA.status, 200);
      assert.equal(tlListA.data.canEditFinancial, true);

      const tlUpdateA = await call(tl, 'PUT', `${obligA}/${creditCardId}`, {
        version: 3,
        notes: 'Delegated TL obligation note',
      });
      assert.equal(tlUpdateA.status, 200);
      assert.equal(tlUpdateA.data.data.version, 4);

      // Priya (TL for team-mumbai) STILL DENIED on leadB (team-delhi — out of team scope!)
      assert.equal((await call(tl, 'GET', obligB)).status, 403);
      assert.equal(
        (await call(tl, 'PUT', `${obligB}/${leadBObligationId}`, { version: 1, notes: 'denied' })).status,
        403
      );

      // Telecaller STILL denied even while TL holds delegation
      assert.equal((await call(callerMumbai, 'GET', obligA)).status, 403);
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

    // Immediate revocation takes effect without re-login
    assert.equal((await call(tl, 'GET', obligA)).status, 403);
    assert.equal(
      (await call(tl, 'PUT', `${obligA}/${creditCardId}`, { version: 4, notes: 'post-revoke' })).status,
      403
    );
  });

  // =========================================================================
  // GROUP 4: IDEMPOTENCY, CONCURRENCY, PERSISTENCE & SANITIZED AUDIT LOGS
  // =========================================================================
  test('26. Idempotency-Key replays safely without duplicate obligations and rejects payload mismatch or invalid key', async () => {
    const idempKey = `b04_idem_${randomUUID().replace(/-/g, '')}`;
    const payload = {
      obligationType: 'education_loan',
      lenderName: 'Synthetic Edu Finance',
      monthlyEmiMinor: 250_000,
    };

    const first = await call(owner, 'POST', obligA, payload, { 'Idempotency-Key': idempKey });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    const expectedTotalAfterFirst = first.data.aggregate.knownActiveMonthlyObligationsMinor;

    // Replay with exact same key & payload -> returns receipt without inserting a second row
    const replay = await call(owner, 'POST', obligA, payload, { 'Idempotency-Key': idempKey });
    assert.equal(replay.status, 201);
    assert.equal(replay.data.replayed, true);
    assert.equal(replay.data.id, first.data.data.id);

    // Aggregate MUST NOT double
    const afterReplay = await call(owner, 'GET', obligA);
    assert.equal(afterReplay.status, 200);
    assert.equal(afterReplay.data.aggregate.knownActiveMonthlyObligationsMinor, expectedTotalAfterFirst);

    // Same key with DIFFERENT payload -> 409 CONFLICT
    const mismatch = await call(
      owner,
      'POST',
      obligA,
      { ...payload, monthlyEmiMinor: 350_000 },
      { 'Idempotency-Key': idempKey }
    );
    assert.equal(mismatch.status, 409);

    // Malformed short key -> 400 VALIDATION_ERROR
    assert.equal(
      (await call(owner, 'POST', obligA, payload, { 'Idempotency-Key': 'short' })).status,
      400
    );
  });

  test('27. Optimistic concurrency: stale version rejected (409) and concurrent PUT/close/create races serialize cleanly', async () => {
    // Stale version rejected across PUT, deactivate, close
    assert.equal(
      (await call(owner, 'PUT', `${obligA}/${creditCardId}`, { version: 1, notes: 'stale' })).status,
      409
    );
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${creditCardId}/deactivate`, { version: 1 })).status,
      409
    );
    assert.equal(
      (await call(owner, 'POST', `${obligA}/${creditCardId}/close`, { version: 1 })).status,
      409
    );

    // Concurrent conflicting PUTs on same obligation version (4) -> exactly 1 wins (200), 1 fails (409)
    const [put1, put2] = await Promise.all([
      call(owner, 'PUT', `${obligA}/${creditCardId}`, { version: 4, monthlyEmiMinor: 500_000 }),
      call(owner, 'PUT', `${obligA}/${creditCardId}`, { version: 4, monthlyEmiMinor: 600_000 }),
    ]);
    const putStatuses = [put1.status, put2.status].sort();
    assert.deepEqual(putStatuses, [200, 409]);

    // Concurrent PUT vs close race on zeroRepaymentId (version 1) -> exactly 1 wins (200), 1 fails (409)
    const [racePut, raceClose] = await Promise.all([
      call(owner, 'PUT', `${obligA}/${zeroRepaymentId}`, { version: 1, notes: 'race-edit' }),
      call(owner, 'POST', `${obligA}/${zeroRepaymentId}/close`, {
        version: 1,
        closureStatus: 'closed',
        closureDate: '2026-12-12',
      }),
    ]);
    assert.deepEqual([racePut.status, raceClose.status].sort(), [200, 409]);

    // Concurrent creates on leadB -> both succeed and exact aggregate includes both (no lost update!)
    const beforeB = await call(owner, 'GET', obligB);
    assert.equal(beforeB.status, 200);
    const baseTotalB = beforeB.data.aggregate.knownActiveMonthlyObligationsMinor as number;

    const [c1, c2] = await Promise.all([
      call(owner, 'POST', obligB, {
        obligationType: 'equipment_loan',
        lenderName: 'Synthetic Concurrent 1',
        monthlyEmiMinor: 777_700,
      }),
      call(owner, 'POST', obligB, {
        obligationType: 'overdraft',
        lenderName: 'Synthetic Concurrent 2',
        monthlyEmiMinor: 222_300,
      }),
    ]);
    assert.equal(c1.status, 201);
    assert.equal(c2.status, 201);

    const afterB = await call(owner, 'GET', obligB);
    assert.equal(afterB.status, 200);
    assert.equal(
      afterB.data.aggregate.knownActiveMonthlyObligationsMinor,
      baseTotalB + 777_700 + 222_300
    );
  });

  test('28. Sanitized audit logs capture all B04 events and leak ZERO raw amounts, balances, limits, or lender names', async () => {
    const auditRes = await call(owner, 'GET', '/api/audit-logs');
    assert.equal(auditRes.status, 200);
    const logs: Array<{ eventType: string; metadata?: Record<string, unknown> }> = Array.isArray(
      auditRes.data
    )
      ? auditRes.data
      : auditRes.data.logs ?? auditRes.data.items ?? [];

    const expectedEvents = [
      'FINANCIAL_OBLIGATION_VIEWED',
      'FINANCIAL_OBLIGATION_CREATED',
      'FINANCIAL_OBLIGATION_UPDATED',
      'FINANCIAL_OBLIGATION_DEACTIVATED',
      'FINANCIAL_OBLIGATION_REACTIVATED',
      'FINANCIAL_OBLIGATION_CLOSED',
      'FINANCIAL_OBLIGATION_LIFECYCLE_CHANGED',
      'FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED',
      'FINANCIAL_VERIFICATION_INVALIDATED',
    ];

    const recorded = new Set(logs.map((entry) => entry.eventType));
    for (const evt of expectedEvents) {
      assert.ok(recorded.has(evt), `Expected audit event ${evt} to be recorded`);
    }

    const b04Logs = logs.filter((entry) => expectedEvents.includes(entry.eventType));
    const serialized = JSON.stringify(b04Logs);
    for (const sensitive of [
      '1825033',
      '1174967',
      '50000000',
      '12500000',
      '65000000',
      'Synthetic Auto Bank',
      'Synthetic Personal Finserv',
      'Synthetic Card Bank',
      'Foreclosed prior to new vehicle purchase',
    ]) {
      assert.equal(
        serialized.includes(sensitive),
        false,
        `Audit log metadata must not leak raw obligation figure or text "${sensitive}"`
      );
    }
  });

  // =========================================================================
  // GROUP 5: DP-CRM-002-B04-H01 FINANCIAL ACCURACY & COMPATIBILITY HOTFIX
  // =========================================================================
  test('29. Active planned-foreclosure loan with unknown repayment keeps aggregate incomplete (never masks missing EMI)', async () => {
    const before = await call(owner, 'GET', obligB);
    assert.equal(before.status, 200);
    const beforeTotal = before.data.aggregate.knownActiveMonthlyObligationsMinor as number;
    const beforeUnknown = before.data.aggregate.unknownRepaymentCount as number;
    const beforePlannedCount = before.data.aggregate.plannedForeclosureCount as number;

    const unknownPlanned = await call(owner, 'POST', obligB, {
      obligationType: 'gold_loan',
      lenderName: 'Synthetic Gold Finance',
      repaymentKnown: false,
      monthlyEmiMinor: null,
      toBeForeclosed: true,
    });
    assert.equal(unknownPlanned.status, 201, JSON.stringify(unknownPlanned.data));
    assert.equal(unknownPlanned.data.aggregate.knownActiveMonthlyObligationsMinor, beforeTotal);
    assert.equal(unknownPlanned.data.aggregate.unknownRepaymentCount, beforeUnknown + 1);
    assert.equal(unknownPlanned.data.aggregate.plannedForeclosureCount, beforePlannedCount + 1);
    assert.equal(unknownPlanned.data.aggregate.completenessStatus, 'incomplete');
  });

  test('30. Confirmed foreclosure on a planned-foreclosure loan excludes its monthly repayment and clears plannedForeclosure metadata', async () => {
    const before = await call(owner, 'GET', obligA);
    assert.equal(before.status, 200);
    const beforeTotal = before.data.aggregate.knownActiveMonthlyObligationsMinor as number;
    const beforePlannedCount = before.data.aggregate.plannedForeclosureCount as number;
    const beforePlannedMinor = before.data.aggregate.plannedForeclosureKnownMonthlyMinor as number;
    assert.ok(beforePlannedCount >= 1);
    assert.ok(beforePlannedMinor >= 400_000);

    // Close toBeForeclosedId (version 3, monthlyEmiMinor: 400_000) as confirmed foreclosed
    const closed = await call(owner, 'POST', `${obligA}/${toBeForeclosedId}/close`, {
      version: 3,
      closureStatus: 'foreclosed',
      closureDate: '2026-12-13',
      notes: 'Confirmed foreclosure receipt verified',
    });
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    assert.equal(closed.data.data.lifecycleStatus, 'foreclosed');
    assert.equal(closed.data.data.toBeForeclosed, false);
    assert.equal(closed.data.data.monthlyEmiMinor, 400_000); // historical EMI preserved
    assert.equal(closed.data.aggregate.knownActiveMonthlyObligationsMinor, beforeTotal - 400_000);
    assert.equal(closed.data.aggregate.plannedForeclosureCount, beforePlannedCount - 1);
    assert.equal(
      closed.data.aggregate.plannedForeclosureKnownMonthlyMinor,
      beforePlannedMinor - 400_000
    );
  });

  test('31. Joint/co-borrower planned-foreclosure loan includes ONLY declared customerAttributableMonthlyMinor and remains incomplete when unattributed', async () => {
    const before = await call(owner, 'GET', obligB);
    assert.equal(before.status, 200);
    const beforeTotal = before.data.aggregate.knownActiveMonthlyObligationsMinor as number;
    const beforePlannedMinor = before.data.aggregate.plannedForeclosureKnownMonthlyMinor as number;

    // Joint planned-foreclosure WITH explicit attributable share -> includes attributable share only (not full EMI)
    const attributed = await call(owner, 'POST', obligB, {
      obligationType: 'home_loan',
      lenderName: 'Synthetic Joint Planned Bank',
      borrowerRelationship: 'joint_borrower',
      repaymentKnown: true,
      monthlyEmiMinor: 3_000_000,
      customerAttributableMonthlyMinor: 1_250_000,
      toBeForeclosed: true,
    });
    assert.equal(attributed.status, 201, JSON.stringify(attributed.data));
    assert.equal(attributed.data.aggregate.knownActiveMonthlyObligationsMinor, beforeTotal + 1_250_000);
    assert.equal(
      attributed.data.aggregate.plannedForeclosureKnownMonthlyMinor,
      beforePlannedMinor + 1_250_000
    );

    // Co-borrower planned-foreclosure WITHOUT attributable share -> does NOT add full EMI, increments unknownRepaymentCount
    const unattributed = await call(owner, 'POST', obligB, {
      obligationType: 'car_loan',
      lenderName: 'Synthetic Joint Unattributed Planned Bank',
      borrowerRelationship: 'co_borrower',
      repaymentKnown: true,
      monthlyEmiMinor: 900_000,
      customerAttributableMonthlyMinor: null,
      toBeForeclosed: true,
    });
    assert.equal(unattributed.status, 201, JSON.stringify(unattributed.data));
    assert.equal(
      unattributed.data.aggregate.knownActiveMonthlyObligationsMinor,
      beforeTotal + 1_250_000
    );
    assert.equal(unattributed.data.aggregate.completenessStatus, 'incomplete');
  });

  test('32. Guarantor remains strictly contingent even if toBeForeclosed is set; settled/written_off reject toBeForeclosed and contradictory isSettled', async () => {
    const before = await call(owner, 'GET', obligB);
    assert.equal(before.status, 200);
    const beforeTotal = before.data.aggregate.knownActiveMonthlyObligationsMinor as number;
    const beforeContingent = before.data.aggregate.contingentLiabilityCount as number;
    const beforePlannedCount = before.data.aggregate.plannedForeclosureCount as number;

    const guarantorPlanned = await call(owner, 'POST', obligB, {
      obligationType: 'business_loan',
      lenderName: 'Synthetic Guarantor Planned Bank',
      borrowerRelationship: 'guarantor',
      monthlyEmiMinor: 2_500_000,
      toBeForeclosed: true,
    });
    assert.equal(guarantorPlanned.status, 201, JSON.stringify(guarantorPlanned.data));
    assert.equal(guarantorPlanned.data.aggregate.knownActiveMonthlyObligationsMinor, beforeTotal);
    assert.equal(guarantorPlanned.data.aggregate.contingentLiabilityCount, beforeContingent + 1);
    assert.equal(guarantorPlanned.data.aggregate.plannedForeclosureCount, beforePlannedCount);

    // Settled or written_off with toBeForeclosed=true MUST be rejected (400)
    assert.equal(
      (
        await call(owner, 'POST', obligB, {
          obligationType: 'personal_loan',
          monthlyEmiMinor: 100_000,
          lifecycleStatus: 'settled',
          isSettled: true,
          toBeForeclosed: true,
        })
      ).status,
      400
    );
    assert.equal(
      (
        await call(owner, 'POST', obligB, {
          obligationType: 'personal_loan',
          monthlyEmiMinor: 100_000,
          lifecycleStatus: 'written_off',
          toBeForeclosed: true,
        })
      ).status,
      400
    );

    // Contradictory isSettled=true with lifecycleStatus='active' MUST be rejected (400)
    assert.equal(
      (
        await call(owner, 'POST', obligB, {
          obligationType: 'personal_loan',
          monthlyEmiMinor: 100_000,
          lifecycleStatus: 'active',
          isSettled: true,
        })
      ).status,
      400
    );
  });

  test('33. Persisted obligations recompute to exact server aggregate and profileVersion stays in sync without leaking totals on basic profile', async () => {
    const [profileRes, obligationsRes] = await Promise.all([
      call(owner, 'GET', `/api/leads/${leadB.leadId}/financial-profile`),
      call(owner, 'GET', `${obligB}?includeInactive=true`),
    ]);
    assert.equal(profileRes.status, 200);
    assert.equal(obligationsRes.status, 200);
    // Basic profile keeps version synchronized and never leaks raw monetary totals
    assert.equal(profileRes.data.version, obligationsRes.data.profileVersion);
    assert.equal('monthlyExistingObligationsMinor' in profileRes.data, false);
    // Independent exact recomputation over persisted server items matches server aggregate bit-for-bit
    const recomputed = computeObligationAggregate(
      obligationsRes.data.items.map((item: Record<string, unknown>) => ({
        ...item,
        tenantId: 'tenant-apex',
      })),
      obligationsRes.data.currency
    );
    assert.deepEqual(obligationsRes.data.aggregate, recomputed);
  });

  test('34. Historical obligation types (home_loan, auto_loan, car_loan, credit_card, personal_loan, other) map deterministically and support retrieve & update', async () => {
    const historicalCases: Array<{
      obligationType: string;
      expectedCategory: string;
      expectedSecured: boolean | null;
    }> = [
      { obligationType: 'home_loan', expectedCategory: 'secured_loan', expectedSecured: true },
      { obligationType: 'auto_loan', expectedCategory: 'secured_loan', expectedSecured: true },
      { obligationType: 'car_loan', expectedCategory: 'secured_loan', expectedSecured: true },
      { obligationType: 'credit_card', expectedCategory: 'revolving_credit', expectedSecured: false },
      { obligationType: 'personal_loan', expectedCategory: 'unsecured_loan', expectedSecured: false },
      { obligationType: 'other', expectedCategory: 'other_declared', expectedSecured: null },
    ];

    for (const tc of historicalCases) {
      const created = await call(owner, 'POST', obligB, {
        obligationType: tc.obligationType,
        lenderName: `Synthetic Historical ${tc.obligationType}`,
        monthlyEmiMinor: 100_000,
      });
      assert.equal(created.status, 201, `${tc.obligationType}: ${JSON.stringify(created.data)}`);
      assert.equal(created.data.data.obligationCategory, tc.expectedCategory);
      assert.equal(created.data.data.isSecured, tc.expectedSecured);

      // Retrieve and update without resending obligationType/obligationCategory
      const fetched = await call(owner, 'GET', `${obligB}/${created.data.data.id}`);
      assert.equal(fetched.status, 200);
      assert.equal(fetched.data.data.obligationCategory, tc.expectedCategory);

      const updated = await call(owner, 'PUT', `${obligB}/${created.data.data.id}`, {
        version: 1,
        notes: `Updated historical ${tc.obligationType}`,
      });
      assert.equal(updated.status, 200, `${tc.obligationType} update: ${JSON.stringify(updated.data)}`);
      assert.equal(updated.data.data.obligationCategory, tc.expectedCategory);
      assert.equal(updated.data.data.version, 2);
    }
  });
});
