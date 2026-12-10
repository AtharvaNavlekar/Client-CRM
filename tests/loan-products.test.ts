import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  formatMinorCurrency,
  formatMinorUnitsInput,
  MAX_LOAN_AMOUNT_MINOR,
  parseMajorToMinorUnits,
} from '../src/components/loanProducts/loanProductFormatters';
import {
  ALLOWED_CUSTOMER_CATEGORIES,
  MAX_DOCUMENT_REQUIREMENTS,
  MAX_ELIGIBILITY_RULES,
  MAX_RULE_IN_VALUES,
  MAX_WORKFLOW_STAGES,
  validateCreateLoanProductPayload,
  validateCreatePolicyRevisionPayload,
  validateDocumentRequirementsList,
  validateDocumentsUpdatePayload,
  validateEligibilityRulesList,
  validateEligibilityUpdatePayload,
  validateListLoanProductsQuery,
  validateStatusTogglePayload,
  validateUpdateLoanProductPayload,
  validateWorkflowStagesList,
  validateWorkflowUpdatePayload,
} from '../server/security/loanProductValidation';

const BASE_URL = process.env.TEST_URL || 'http://127.0.0.1:3000';
const DEMO_PASSWORD = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';

async function login(email: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: DEMO_PASSWORD }),
  });
  assert.equal(res.status, 200, `Expected 200 login for ${email}, got ${res.status}`);
  const data = await res.json();
  assert.ok(data.token, `Missing token for ${email}`);
  return data.token;
}

async function apiReq(
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = { ...(extraHeaders || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test('Financial Security: exact minor-unit conversion, overflow bounds, and safe-integer guards', () => {
  // Exact decimal parsing without IEEE-754 drift (e.g. 19.99 * 100 === 1998.9999999999998 in float!)
  assert.equal(parseMajorToMinorUnits('19.99'), 1999);
  assert.equal(parseMajorToMinorUnits('0.01'), 1);
  assert.equal(parseMajorToMinorUnits('0.1'), 10);
  assert.equal(parseMajorToMinorUnits('100000'), 10_000_000);
  assert.equal(parseMajorToMinorUnits('25,00,000.50'), 250_000_050);
  assert.equal(parseMajorToMinorUnits('0'), 0);
  assert.equal(parseMajorToMinorUnits('100000000000.00'), MAX_LOAN_AMOUNT_MINOR); // exact upper bound: ₹100B

  // Reject negative, excessive precision, overflow, scientific notation, and malformed inputs
  for (const bad of [
    '-0.01',
    '-50',
    '+100',
    '10.999',
    '0.001',
    '100000000000.01', // exceeds MAX_LOAN_AMOUNT_MINOR
    '999999999999999999999', // exceeds BIGINT/MAX_SAFE_INTEGER
    '1e5',
    '100.',
    '.50',
    'NaN',
    'Infinity',
    'abc',
    '',
    '   ',
  ]) {
    assert.equal(parseMajorToMinorUnits(bad), null, `Expected parseMajorToMinorUnits("${bad}") to return null`);
  }

  // Exact formatting round-trips
  assert.equal(formatMinorUnitsInput(0), '0');
  assert.equal(formatMinorUnitsInput(1), '0.01');
  assert.equal(formatMinorUnitsInput(1999), '19.99');
  assert.equal(formatMinorUnitsInput(10_000_000), '100000');
  assert.equal(formatMinorUnitsInput(9_999_999_999_999), '99999999999.99');
  assert.equal(formatMinorCurrency(15_000_000, 'INR'), '₹1,50,000');
  assert.equal(formatMinorCurrency(15_000_050, 'INR'), '₹1,50,000.50');
  assert.equal(formatMinorCurrency(9_999_999_999_999, 'INR'), '₹99,99,99,99,999.99');

  // Guard against unsafe floating-point / out-of-range numbers passed to formatters
  assert.equal(formatMinorUnitsInput(-1), '');
  assert.equal(formatMinorUnitsInput(100.5), '');
  assert.equal(formatMinorUnitsInput(Number.MAX_SAFE_INTEGER + 1), '');
  assert.equal(formatMinorCurrency(-1, 'INR'), '—');
  assert.equal(formatMinorCurrency(100.5, 'INR'), '—');
  assert.equal(formatMinorCurrency(Number.MAX_SAFE_INTEGER + 1, 'INR'), '—');
});

test('Validation Security: strict allowlist validators block floats, overflow, spoofed fields, and prototype keys', () => {
  const baseValid = {
    code: 'CAR_LOAN_BASE',
    name: 'New Car Loan',
    category: 'car_loan',
    minAmountMinor: 10_000_000,
    maxAmountMinor: 250_000_000,
    minTenureMonths: 12,
    maxTenureMonths: 84,
  };
  assert.equal(validateCreateLoanProductPayload(baseValid).code, 'CAR_LOAN_BASE');

  for (const bad of [
    { minAmountMinor: -1 },
    { minAmountMinor: 100.5 },
    { minAmountMinor: '100000' },
    { minAmountMinor: true },
    { minAmountMinor: Number.NaN },
    { minAmountMinor: Number.POSITIVE_INFINITY },
    { maxAmountMinor: 9_000_000 }, // min > max
    { maxAmountMinor: MAX_LOAN_AMOUNT_MINOR + 1 },
    { maxAmountMinor: Number.MAX_SAFE_INTEGER + 2 },
  ]) {
    assert.throws(() => validateCreateLoanProductPayload({ ...baseValid, ...bad }));
  }

  for (const bad of [
    { minTenureMonths: 0 },
    { minTenureMonths: -6 },
    { minTenureMonths: 12.5 },
    { minTenureMonths: 96, maxTenureMonths: 84 },
    { maxTenureMonths: 601 },
  ]) {
    assert.throws(() => validateCreateLoanProductPayload({ ...baseValid, ...bad }));
  }

  for (const spoof of [
    { tenantId: 'tenant-zenith' },
    { id: 'forced-id' },
    { createdBy: 'usr-other' },
    { updatedBy: 'usr-other' },
    { version: 99 },
    { currentRevisionNumber: 10 },
    { interestRatePercent: 8.5 },
    JSON.parse('{"__proto__":{"polluted":true}}'),
    { constructor: 'bad' },
    { prototype: 'bad' },
  ]) {
    assert.throws(() => validateCreateLoanProductPayload({ ...baseValid, ...spoof }));
  }

  assert.throws(() => validateListLoanProductsQuery({ tenantId: 'tenant-zenith' }));
  assert.throws(() => validateListLoanProductsQuery({ category: 'invalid_cat' }));
  assert.throws(() => validateUpdateLoanProductPayload({ name: 'Missing Version' }));
  assert.throws(() => validateUpdateLoanProductPayload({ version: 1, status: 'active' }));
  assert.throws(() => validateUpdateLoanProductPayload({ version: 1 })); // no mutable fields
  assert.throws(() => validateStatusTogglePayload({ version: 0 }));
  assert.throws(() => validateCreatePolicyRevisionPayload({ version: 1 })); // missing changeSummary
  assert.throws(() =>
    validateEligibilityUpdatePayload({
      version: 1,
      eligibilityRules: [{ ruleKey: 'age_check', label: 'Age', ruleType: 'age', operator: 'gte', ruleValue: 'bad' }],
    })
  );
  assert.throws(() =>
    validateDocumentsUpdatePayload({
      version: 1,
      documentRequirements: [
        { documentCode: 'PAN', documentName: 'ID 1', category: 'identity' },
        { documentCode: 'PAN', documentName: 'ID 2', category: 'identity' },
      ],
    })
  );
  assert.throws(() =>
    validateWorkflowUpdatePayload({
      version: 1,
      workflowStages: [
        { stageKey: 'intake', stageName: 'Intake', stageType: 'intake', ownerRole: 'platform_admin' },
      ],
    })
  );
});

test('Loop-Bound Injection Security: enforces safe-integer limits, rejects crafted length objects, and preserves exact max records without truncation', () => {
  const buildRule = (idx: number) => ({
    ruleKey: `rule_${idx}`,
    label: `Rule ${idx}`,
    ruleType: 'age' as const,
    operator: 'gte' as const,
    ruleValue: 21,
    sortOrder: idx,
  });
  const buildDoc = (idx: number) => ({
    documentCode: `DOC_${idx}`,
    documentName: `Document ${idx}`,
    category: 'identity' as const,
    sortOrder: idx,
  });
  const buildStage = (idx: number) => ({
    stageKey: `stage_${idx}`,
    stageName: `Stage ${idx}`,
    stageType: 'custom' as const,
    ownerRole: 'telecaller' as const,
    stageOrder: idx,
  });

  // Positive boundary tests: exact server maximums are preserved with zero silent truncation
  const maxRules = Array.from({ length: MAX_ELIGIBILITY_RULES }, (_, i) => buildRule(i));
  const validatedMaxRules = validateEligibilityRulesList(maxRules);
  assert.equal(validatedMaxRules.length, MAX_ELIGIBILITY_RULES);
  assert.equal(validatedMaxRules[MAX_ELIGIBILITY_RULES - 1].ruleKey, `rule_${MAX_ELIGIBILITY_RULES - 1}`);

  const maxDocs = Array.from({ length: MAX_DOCUMENT_REQUIREMENTS }, (_, i) => buildDoc(i));
  const validatedMaxDocs = validateDocumentRequirementsList(maxDocs);
  assert.equal(validatedMaxDocs.length, MAX_DOCUMENT_REQUIREMENTS);
  assert.equal(validatedMaxDocs[MAX_DOCUMENT_REQUIREMENTS - 1].documentCode, `DOC_${MAX_DOCUMENT_REQUIREMENTS - 1}`);

  const maxStages = Array.from({ length: MAX_WORKFLOW_STAGES }, (_, i) => buildStage(i));
  const validatedMaxStages = validateWorkflowStagesList(maxStages);
  assert.equal(validatedMaxStages.length, MAX_WORKFLOW_STAGES);
  assert.equal(validatedMaxStages[MAX_WORKFLOW_STAGES - 1].stageKey, `stage_${MAX_WORKFLOW_STAGES - 1}`);

  const maxInRule = validateEligibilityRulesList([
    {
      ruleKey: 'allowed_cities',
      label: 'Allowed Cities',
      ruleType: 'custom',
      operator: 'in',
      ruleValue: Array.from({ length: MAX_RULE_IN_VALUES }, (_, i) => `city_${i}`),
    },
  ]);
  assert.equal((maxInRule[0].ruleValue as string[]).length, MAX_RULE_IN_VALUES);

  // Resource-exhaustion / crafted array-like objects with malicious .length must be rejected immediately
  const craftedLengthPayloads: unknown[] = [
    { length: 1_000_000_000 },
    { length: Number.MAX_SAFE_INTEGER },
    { length: Number.POSITIVE_INFINITY },
    { length: -1 },
    { length: Number.NaN },
    { length: '1000000' },
    'not-an-array',
    42,
    null,
  ];
  const startedAt = Date.now();
  for (const malicious of craftedLengthPayloads) {
    assert.throws(() => validateEligibilityRulesList(malicious));
    assert.throws(() => validateDocumentRequirementsList(malicious));
    assert.throws(() => validateWorkflowStagesList(malicious));
    if (malicious !== null) {
      assert.throws(() =>
        validateEligibilityRulesList([
          {
            ruleKey: 'in_attack',
            label: 'In Attack',
            ruleType: 'custom',
            operator: 'in',
            ruleValue: malicious,
          },
        ])
      );
    }
    assert.throws(() =>
      validateCreateLoanProductPayload({
        code: 'CAT_ATTACK',
        name: 'Cat Attack',
        category: 'car_loan',
        minAmountMinor: 1000,
        maxAmountMinor: 2000,
        minTenureMonths: 12,
        maxTenureMonths: 24,
        applicableCustomerCategories: malicious,
      })
    );
  }
  assert.ok(Date.now() - startedAt < 200, 'Crafted loop-bound payloads must fail fast without iterating');

  // Over-limit genuine arrays must reject with 400 (never silently truncate)
  assert.throws(() =>
    validateEligibilityRulesList(Array.from({ length: MAX_ELIGIBILITY_RULES + 1 }, (_, i) => buildRule(i)))
  );
  assert.throws(() =>
    validateDocumentRequirementsList(Array.from({ length: MAX_DOCUMENT_REQUIREMENTS + 1 }, (_, i) => buildDoc(i)))
  );
  assert.throws(() =>
    validateWorkflowStagesList(Array.from({ length: MAX_WORKFLOW_STAGES + 1 }, (_, i) => buildStage(i)))
  );
  assert.throws(() =>
    validateEligibilityRulesList([
      {
        ruleKey: 'too_many_in',
        label: 'Too Many In',
        ruleType: 'custom',
        operator: 'in',
        ruleValue: Array.from({ length: MAX_RULE_IN_VALUES + 1 }, (_, i) => `v_${i}`),
      },
    ])
  );
  assert.throws(() =>
    validateCreateLoanProductPayload({
      code: 'TOO_MANY_CATS',
      name: 'Too Many Categories',
      category: 'car_loan',
      minAmountMinor: 1000,
      maxAmountMinor: 2000,
      minTenureMonths: 12,
      maxTenureMonths: 24,
      applicableCustomerCategories: [...ALLOWED_CUSTOMER_CATEGORIES, 'salaried'],
    })
  );

  // Unsafe / infinite / negative numeric inputs for ordering, SLA, and version guards
  for (const badNum of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2]) {
    assert.throws(() => validateEligibilityRulesList([{ ...buildRule(0), sortOrder: badNum }]));
    assert.throws(() => validateDocumentRequirementsList([{ ...buildDoc(0), sortOrder: badNum }]));
    assert.throws(() => validateWorkflowStagesList([{ ...buildStage(0), stageOrder: badNum }]));
    assert.throws(() => validateWorkflowStagesList([{ ...buildStage(0), slaHours: badNum }]));
    assert.throws(() => validateStatusTogglePayload({ version: badNum }));
  }
});

describe('Loan Product Management — Individual Endpoint Positive & Negative Verification (All 11 Endpoints)', () => {
  const runSuffix = randomBytes(4).toString('hex').toUpperCase();
  const productCode = `CAR_E2E_${runSuffix}`;
  const highPrecisionCode = `BIGINT_${runSuffix}`;

  let apexOwnerToken: string;
  let apexTlToken: string;
  let apexTelecallerToken: string;
  let zenithOwnerToken: string;
  let platformAdminToken: string;

  let productId: string;
  let zenithProductId: string;
  let currentVersion = 1;
  let currentRevision = 1;

  before(async () => {
    [apexOwnerToken, apexTlToken, apexTelecallerToken, zenithOwnerToken, platformAdminToken] =
      await Promise.all([
        login('rahul@telecrm.in'),
        login('priya@telecrm.in'),
        login('amit@telecrm.in'),
        login('sameer@zenithedtech.in'),
        login('admin@platform.internal'),
      ]);
  });

  test('Endpoint 1: POST /api/loan-products — positive creation, BIGINT round-trip, tenant uniqueness & negative auth/validation', async () => {
    // Negative: unauthenticated -> 401
    assert.equal((await apiReq(null, 'POST', '/api/loan-products', {})).status, 401);
    // Negative: platform staff -> 403
    assert.equal((await apiReq(platformAdminToken, 'POST', '/api/loan-products', {
      code: `PLAT_${runSuffix}`, name: 'Platform', category: 'car_loan',
      minAmountMinor: 100000, maxAmountMinor: 500000, minTenureMonths: 12, maxTenureMonths: 60,
    })).status, 403);
    // Negative: telecaller & TL -> 403
    for (const tok of [apexTelecallerToken, apexTlToken]) {
      assert.equal((await apiReq(tok, 'POST', '/api/loan-products', {
        code: `DENY_${runSuffix}`, name: 'Denied', category: 'personal_loan',
        minAmountMinor: 100000, maxAmountMinor: 500000, minTenureMonths: 12, maxTenureMonths: 60,
      })).status, 403);
    }
    // Negative: float money, inverted tenure, spoofed tenantId, unexpected query param -> 400
    assert.equal((await apiReq(apexOwnerToken, 'POST', '/api/loan-products', {
      code: `FLT_${runSuffix}`, name: 'Float', category: 'car_loan',
      minAmountMinor: 1000.55, maxAmountMinor: 500000, minTenureMonths: 12, maxTenureMonths: 60,
    })).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'POST', '/api/loan-products', {
      code: `TEN_${runSuffix}`, name: 'Bad Tenure', category: 'used_car_loan',
      minAmountMinor: 100000, maxAmountMinor: 500000, minTenureMonths: 72, maxTenureMonths: 24,
    })).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'POST', '/api/loan-products', {
      code: `SPF_${runSuffix}`, name: 'Spoof Tenant', category: 'car_loan', tenantId: 'tenant-zenith',
      minAmountMinor: 100000, maxAmountMinor: 500000, minTenureMonths: 12, maxTenureMonths: 60,
    })).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'POST', '/api/loan-products?extra=1', {
      code: `QRY_${runSuffix}`, name: 'Extra Query', category: 'car_loan',
      minAmountMinor: 100000, maxAmountMinor: 500000, minTenureMonths: 12, maxTenureMonths: 60,
    })).status, 400);

    // Positive: create main test product (inactive)
    const minFromUi = parseMajorToMinorUnits('1,00,000.50');
    const maxFromUi = parseMajorToMinorUnits('25,00,000.75');
    assert.equal(minFromUi, 10_000_050);
    assert.equal(maxFromUi, 250_000_075);

    const createRes = await apiReq(apexOwnerToken, 'POST', '/api/loan-products', {
      code: productCode,
      name: 'Apex New Car Retail Loan',
      category: 'car_loan',
      description: 'Tenant-configurable new passenger car loan catalog item.',
      status: 'inactive',
      currency: 'INR',
      minAmountMinor: minFromUi,
      maxAmountMinor: maxFromUi,
      minTenureMonths: 12,
      maxTenureMonths: 84,
      interestRateType: 'unconfigured',
      applicableCustomerCategories: ['salaried', 'self_employed_business'],
      eligibilityRules: [{
        ruleKey: 'applicant_age', label: 'Applicant Age Band', ruleType: 'age',
        operator: 'between', ruleValue: null, unit: 'years', isMandatory: true, enabled: false,
      }],
      documentRequirements: [{
        documentCode: 'ID_PROOF', documentName: 'Identity Proof Type', category: 'identity',
        mandatory: true, applicableCustomerCategories: ['salaried'], enabled: true,
      }],
      workflowStages: [{
        stageKey: 'lead_intake', stageName: 'Lead Intake', stageOrder: 0,
        stageType: 'intake', ownerRole: 'telecaller', slaHours: 4, requiresApproval: false, enabled: true,
      }],
    });
    assert.equal(createRes.status, 201, `Create failed: ${JSON.stringify(createRes.data)}`);
    productId = createRes.data.product.id;
    currentVersion = createRes.data.product.version;
    currentRevision = createRes.data.product.currentRevisionNumber;
    assert.equal(createRes.data.product.tenantId, 'tenant-apex');
    assert.equal(createRes.data.product.minAmountMinor, 10_000_050);
    assert.equal(createRes.data.product.maxAmountMinor, 250_000_075);
    assert.equal(formatMinorCurrency(createRes.data.product.minAmountMinor, 'INR'), '₹1,00,000.50');
    assert.equal(formatMinorCurrency(createRes.data.product.maxAmountMinor, 'INR'), '₹25,00,000.75');

    // Positive: high-magnitude BIGINT exact precision round-trip (> 32-bit INT max 2,147,483,647)
    const bigMin = parseMajorToMinorUnits('50,00,00,000.01'); // 50_000_000_001 paise (> 2^31)
    const bigMax = parseMajorToMinorUnits('99,99,99,99,999.99'); // 9_999_999_999_999 paise
    const bigRes = await apiReq(apexOwnerToken, 'POST', '/api/loan-products', {
      code: highPrecisionCode,
      name: 'High-Value Fleet Finance',
      category: 'business_loan',
      status: 'inactive',
      currency: 'INR',
      minAmountMinor: bigMin,
      maxAmountMinor: bigMax,
      minTenureMonths: 12,
      maxTenureMonths: 120,
    });
    assert.equal(bigRes.status, 201);
    assert.equal(bigRes.data.product.minAmountMinor, 50_000_000_001);
    assert.equal(bigRes.data.product.maxAmountMinor, 9_999_999_999_999);
    assert.equal(formatMinorCurrency(bigRes.data.product.maxAmountMinor, 'INR'), '₹99,99,99,99,999.99');

    // Negative: duplicate product code in same tenant -> 409 DUPLICATE_PRODUCT_CODE
    const dupRes = await apiReq(apexOwnerToken, 'POST', '/api/loan-products', {
      code: productCode.toLowerCase(),
      name: 'Duplicate Code',
      category: 'used_car_loan',
      minAmountMinor: 100000,
      maxAmountMinor: 500000,
      minTenureMonths: 12,
      maxTenureMonths: 60,
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.data.code, 'DUPLICATE_PRODUCT_CODE');

    // Positive: different tenant can use the same code independently
    const zenithCreate = await apiReq(zenithOwnerToken, 'POST', '/api/loan-products', {
      code: productCode,
      name: 'Zenith Independent Car Loan',
      category: 'car_loan',
      status: 'active',
      minAmountMinor: 15_000_000,
      maxAmountMinor: 200_000_000,
      minTenureMonths: 12,
      maxTenureMonths: 72,
    });
    assert.equal(zenithCreate.status, 201);
    assert.equal(zenithCreate.data.product.tenantId, 'tenant-zenith');
    zenithProductId = zenithCreate.data.product.id;
  });

  test('Endpoint 2: GET /api/loan-products — filtering, tenant isolation, telecaller active-only & negative checks', async () => {
    assert.equal((await apiReq(null, 'GET', '/api/loan-products')).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'GET', '/api/loan-products')).status, 403);
    assert.equal((await apiReq(apexOwnerToken, 'GET', '/api/loan-products?tenantId=tenant-zenith')).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'GET', '/api/loan-products?category=unknown_type')).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'GET', '/api/loan-products?status=deleted')).status, 400);

    // Owner sees inactive product and never Zenith products
    const ownerList = await apiReq(apexOwnerToken, 'GET', `/api/loan-products?search=${encodeURIComponent(productCode)}&category=car_loan&status=inactive`);
    assert.equal(ownerList.status, 200);
    assert.equal(ownerList.data.permissions.canManage, true);
    assert.equal(ownerList.data.permissions.activeOnly, false);
    assert.equal(ownerList.data.products.length, 1);
    assert.equal(ownerList.data.products[0].id, productId);
    assert.equal(ownerList.data.products.some((p: any) => p.id === zenithProductId), false);

    // LIKE wildcard search "%" should not match products that don't contain literal "%"
    const wildcardSearch = await apiReq(apexOwnerToken, 'GET', '/api/loan-products?search=%25%25%25');
    assert.equal(wildcardSearch.status, 200);
    assert.equal(wildcardSearch.data.products.length, 0);

    // Telecaller sees active-only and cannot see inactive productId
    const tcList = await apiReq(apexTelecallerToken, 'GET', '/api/loan-products');
    assert.equal(tcList.status, 200);
    assert.equal(tcList.data.permissions.activeOnly, true);
    assert.equal(tcList.data.permissions.canManage, false);
    assert.equal(tcList.data.products.some((p: any) => p.id === productId), false);
  });

  test('Endpoint 3: GET /api/loan-products/:id — object-level RBAC, tenant isolation & negative checks', async () => {
    assert.equal((await apiReq(null, 'GET', `/api/loan-products/${productId}`)).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'GET', `/api/loan-products/${productId}`)).status, 403);
    assert.equal((await apiReq(apexOwnerToken, 'GET', `/api/loan-products/${productId}?foo=bar`)).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'GET', '/api/loan-products/invalid!id')).status, 400);
    assert.equal((await apiReq(zenithOwnerToken, 'GET', `/api/loan-products/${productId}`)).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'GET', '/api/loan-products/lp_nonexistent_id')).status, 404);

    // Telecaller denied inactive product detail -> 403
    assert.equal((await apiReq(apexTelecallerToken, 'GET', `/api/loan-products/${productId}`)).status, 403);

    // TL allowed inactive product detail read-only -> 200 with canManage: false
    const tlDetail = await apiReq(apexTlToken, 'GET', `/api/loan-products/${productId}`);
    assert.equal(tlDetail.status, 200);
    assert.equal(tlDetail.data.permissions.canManage, false);
    assert.equal(tlDetail.data.product.id, productId);
  });

  test('Endpoint 4: POST /api/loan-products/:id/activate — lifecycle, RBAC, concurrency & telecaller visibility', async () => {
    assert.equal((await apiReq(null, 'POST', `/api/loan-products/${productId}/activate`, { version: currentVersion })).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'POST', `/api/loan-products/${productId}/activate`, { version: currentVersion })).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'POST', `/api/loan-products/${productId}/activate`, { version: currentVersion })).status, 403);
    assert.equal((await apiReq(apexTlToken, 'POST', `/api/loan-products/${productId}/activate`, { version: currentVersion })).status, 403);
    assert.equal((await apiReq(zenithOwnerToken, 'POST', `/api/loan-products/${productId}/activate`, { version: currentVersion })).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/activate`, { version: 0 })).status, 400);

    // Stale version conflict -> 409 with currentVersion
    const staleAct = await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/activate`, { version: 999 });
    assert.equal(staleAct.status, 409);
    assert.equal(staleAct.data.code, 'CONCURRENCY_CONFLICT');
    assert.equal(staleAct.data.currentVersion, currentVersion);

    // Positive activation
    const actRes = await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/activate`, {
      version: currentVersion,
      reason: 'Approved for retail telecalling rollout',
    });
    assert.equal(actRes.status, 200);
    assert.equal(actRes.data.product.status, 'active');
    assert.equal(actRes.data.product.version, currentVersion + 1);
    currentVersion = actRes.data.product.version;

    // Telecaller can now read active product
    const tcDetail = await apiReq(apexTelecallerToken, 'GET', `/api/loan-products/${productId}`);
    assert.equal(tcDetail.status, 200);
    assert.equal(tcDetail.data.permissions.canManage, false);
  });

  test('Endpoint 5: PUT /api/loan-products/:id — metadata update, financial revision bump, duplicate code & concurrency', async () => {
    assert.equal((await apiReq(null, 'PUT', `/api/loan-products/${productId}`, { version: currentVersion, name: 'No Auth' })).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'PUT', `/api/loan-products/${productId}`, { version: currentVersion, name: 'Plat' })).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'PUT', `/api/loan-products/${productId}`, { version: currentVersion, name: 'TC' })).status, 403);
    assert.equal((await apiReq(apexTlToken, 'PUT', `/api/loan-products/${productId}`, { version: currentVersion, name: 'TL' })).status, 403);
    assert.equal((await apiReq(zenithOwnerToken, 'PUT', `/api/loan-products/${productId}`, { version: currentVersion, name: 'Cross' })).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}`, { version: currentVersion, status: 'inactive' })).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}`, { version: currentVersion, minAmountMinor: 900_000_000 })).status, 400); // > existing max

    // Stale version -> 409 CONCURRENCY_CONFLICT
    const stalePut = await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}`, {
      version: 1,
      name: 'Stale Name',
    });
    assert.equal(stalePut.status, 409);
    assert.equal(stalePut.data.code, 'CONCURRENCY_CONFLICT');

    // Duplicate code rename collision -> 409 DUPLICATE_PRODUCT_CODE
    const dupRename = await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}`, {
      version: currentVersion,
      code: highPrecisionCode,
    });
    assert.equal(dupRename.status, 409);
    assert.equal(dupRename.data.code, 'DUPLICATE_PRODUCT_CODE');

    // Positive: metadata-only update increments version without bumping policy revision
    const metaUpd = await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}`, {
      version: currentVersion,
      name: 'Apex New Car Retail Loan (Updated)',
    });
    assert.equal(metaUpd.status, 200);
    assert.equal(metaUpd.data.product.version, currentVersion + 1);
    assert.equal(metaUpd.data.product.currentRevisionNumber, currentRevision);
    currentVersion = metaUpd.data.product.version;

    // Positive: financial bound update increments BOTH version and policy revision
    const finUpd = await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}`, {
      version: currentVersion,
      maxAmountMinor: 300_000_000,
      interestRateType: 'reducing_balance',
      changeSummary: 'Expanded maximum loan cap to 30L INR',
    });
    assert.equal(finUpd.status, 200);
    assert.equal(finUpd.data.product.version, currentVersion + 1);
    assert.equal(finUpd.data.product.currentRevisionNumber, currentRevision + 1);
    assert.equal(finUpd.data.product.maxAmountMinor, 300_000_000);
    currentVersion = finUpd.data.product.version;
    currentRevision = finUpd.data.product.currentRevisionNumber;
  });

  test('Endpoint 6: PUT /api/loan-products/:id/eligibility — policy rules update, RBAC, validation & concurrency', async () => {
    assert.equal((await apiReq(null, 'PUT', `/api/loan-products/${productId}/eligibility`, { version: currentVersion, eligibilityRules: [] })).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'PUT', `/api/loan-products/${productId}/eligibility`, { version: currentVersion, eligibilityRules: [] })).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'PUT', `/api/loan-products/${productId}/eligibility`, { version: currentVersion, eligibilityRules: [] })).status, 403);
    assert.equal((await apiReq(apexTlToken, 'PUT', `/api/loan-products/${productId}/eligibility`, { version: currentVersion, eligibilityRules: [] })).status, 403);
    assert.equal((await apiReq(zenithOwnerToken, 'PUT', `/api/loan-products/${productId}/eligibility`, { version: currentVersion, eligibilityRules: [] })).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/eligibility`, {
      version: currentVersion,
      eligibilityRules: [{ ruleKey: 'bad', label: 'Bad', ruleType: 'age', operator: 'between', ruleValue: { min: 65, max: 21 } }],
    })).status, 400);

    // Stale expectedRevisionNumber -> 409
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/eligibility`, {
      version: currentVersion,
      expectedRevisionNumber: currentRevision - 1,
      eligibilityRules: [],
    })).status, 409);

    // Positive update
    const res = await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/eligibility`, {
      version: currentVersion,
      expectedRevisionNumber: currentRevision,
      changeSummary: 'Configured age band and manual income review',
      eligibilityRules: [
        {
          ruleKey: 'applicant_age', label: 'Applicant Age Band', ruleType: 'age',
          operator: 'between', ruleValue: { min: 21, max: 65 }, unit: 'years', isMandatory: true, enabled: true,
        },
        {
          ruleKey: 'income_review', label: 'Income Underwriting Review', ruleType: 'income',
          operator: 'manual_review', ruleValue: null, isMandatory: true, enabled: false,
        },
      ],
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.product.version, currentVersion + 1);
    assert.equal(res.data.product.currentRevisionNumber, currentRevision + 1);
    assert.equal(res.data.eligibilityRules.length, 2);
    currentVersion = res.data.product.version;
    currentRevision = res.data.product.currentRevisionNumber;
  });

  test('Endpoint 7: PUT /api/loan-products/:id/documents — checklist definitions, RBAC, validation & concurrency', async () => {
    assert.equal((await apiReq(null, 'PUT', `/api/loan-products/${productId}/documents`, { version: currentVersion, documentRequirements: [] })).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'PUT', `/api/loan-products/${productId}/documents`, { version: currentVersion, documentRequirements: [] })).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'PUT', `/api/loan-products/${productId}/documents`, { version: currentVersion, documentRequirements: [] })).status, 403);
    assert.equal((await apiReq(apexTlToken, 'PUT', `/api/loan-products/${productId}/documents`, { version: currentVersion, documentRequirements: [] })).status, 403);
    assert.equal((await apiReq(zenithOwnerToken, 'PUT', `/api/loan-products/${productId}/documents`, { version: currentVersion, documentRequirements: [] })).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/documents`, {
      version: currentVersion,
      documentRequirements: [{ documentCode: 'BAD', documentName: 'Bad Cat', category: 'kyc_blob' }],
    })).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/documents`, {
      version: currentVersion,
      expectedRevisionNumber: 1,
      documentRequirements: [],
    })).status, 409);

    const res = await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/documents`, {
      version: currentVersion,
      expectedRevisionNumber: currentRevision,
      changeSummary: 'Added bank statement and vehicle proforma checklist types',
      documentRequirements: [
        { documentCode: 'ID_PROOF', documentName: 'Government Identity Proof', category: 'identity', mandatory: true, applicableCustomerCategories: ['salaried', 'nri'], enabled: true },
        { documentCode: 'BANK_STMT_6M', documentName: 'Last 6 Months Bank Statement', category: 'banking', mandatory: true, applicableCustomerCategories: ['salaried', 'self_employed_business'], enabled: true },
        { documentCode: 'VEHICLE_PROFORMA', documentName: 'Dealer Proforma Invoice', category: 'vehicle', mandatory: true, applicableCustomerCategories: ['salaried', 'self_employed_business'], enabled: true },
      ],
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.product.version, currentVersion + 1);
    assert.equal(res.data.product.currentRevisionNumber, currentRevision + 1);
    assert.equal(res.data.documentRequirements.length, 3);
    currentVersion = res.data.product.version;
    currentRevision = res.data.product.currentRevisionNumber;
  });

  test('Endpoint 8: PUT /api/loan-products/:id/workflow — ordered stages, RBAC, validation & concurrency', async () => {
    assert.equal((await apiReq(null, 'PUT', `/api/loan-products/${productId}/workflow`, { version: currentVersion, workflowStages: [] })).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'PUT', `/api/loan-products/${productId}/workflow`, { version: currentVersion, workflowStages: [] })).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'PUT', `/api/loan-products/${productId}/workflow`, { version: currentVersion, workflowStages: [] })).status, 403);
    assert.equal((await apiReq(apexTlToken, 'PUT', `/api/loan-products/${productId}/workflow`, { version: currentVersion, workflowStages: [] })).status, 403);
    assert.equal((await apiReq(zenithOwnerToken, 'PUT', `/api/loan-products/${productId}/workflow`, { version: currentVersion, workflowStages: [] })).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/workflow`, {
      version: currentVersion,
      workflowStages: [{ stageKey: 's1', stageName: 'Invalid SLA', stageType: 'intake', ownerRole: 'telecaller', slaHours: 9999 }],
    })).status, 400);
    assert.equal((await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/workflow`, {
      version: 1,
      workflowStages: [],
    })).status, 409);

    const res = await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/workflow`, {
      version: currentVersion,
      expectedRevisionNumber: currentRevision,
      changeSummary: 'Configured 3-stage automotive loan workflow',
      workflowStages: [
        { stageKey: 'lead_intake', stageName: 'Lead Intake', stageOrder: 0, stageType: 'intake', ownerRole: 'telecaller', slaHours: 4, requiresApproval: false, enabled: true },
        { stageKey: 'doc_collection', stageName: 'Document Collection', stageOrder: 1, stageType: 'document_collection', ownerRole: 'telecaller', slaHours: 24, requiresApproval: false, enabled: true },
        { stageKey: 'tl_review', stageName: 'Team Lead Quality Check', stageOrder: 2, stageType: 'eligibility_check', ownerRole: 'tl', slaHours: 12, requiresApproval: true, enabled: true },
      ],
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.product.version, currentVersion + 1);
    assert.equal(res.data.product.currentRevisionNumber, currentRevision + 1);
    assert.equal(res.data.workflowStages.length, 3);
    currentVersion = res.data.product.version;
    currentRevision = res.data.product.currentRevisionNumber;
  });

  test('Endpoint 9: POST /api/loan-products/:id/revisions — explicit immutable policy revision publish', async () => {
    assert.equal((await apiReq(null, 'POST', `/api/loan-products/${productId}/revisions`, { version: currentVersion, changeSummary: 'No auth' })).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'POST', `/api/loan-products/${productId}/revisions`, { version: currentVersion, changeSummary: 'Plat' })).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'POST', `/api/loan-products/${productId}/revisions`, { version: currentVersion, changeSummary: 'TC' })).status, 403);
    assert.equal((await apiReq(apexTlToken, 'POST', `/api/loan-products/${productId}/revisions`, { version: currentVersion, changeSummary: 'TL' })).status, 403);
    assert.equal((await apiReq(zenithOwnerToken, 'POST', `/api/loan-products/${productId}/revisions`, { version: currentVersion, changeSummary: 'Cross' })).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/revisions`, { version: currentVersion })).status, 400); // missing changeSummary
    assert.equal((await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/revisions`, {
      version: currentVersion,
      expectedRevisionNumber: currentRevision - 1,
      changeSummary: 'Stale rev',
    })).status, 409);

    const res = await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/revisions`, {
      version: currentVersion,
      expectedRevisionNumber: currentRevision,
      changeSummary: 'Quarterly policy review sign-off',
      minTenureMonths: 12,
      maxTenureMonths: 96,
    });
    assert.equal(res.status, 201);
    assert.equal(res.data.product.version, currentVersion + 1);
    assert.equal(res.data.product.currentRevisionNumber, currentRevision + 1);
    assert.equal(res.data.product.maxTenureMonths, 96);
    // Child lists carried forward cleanly into new immutable revision
    assert.equal(res.data.eligibilityRules.length, 2);
    assert.equal(res.data.documentRequirements.length, 3);
    assert.equal(res.data.workflowStages.length, 3);
    currentVersion = res.data.product.version;
    currentRevision = res.data.product.currentRevisionNumber;
  });

  test('Endpoint 10: GET /api/loan-products/:id/revisions — immutable version history & RBAC', async () => {
    assert.equal((await apiReq(null, 'GET', `/api/loan-products/${productId}/revisions`)).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'GET', `/api/loan-products/${productId}/revisions`)).status, 403);
    assert.equal((await apiReq(apexOwnerToken, 'GET', `/api/loan-products/${productId}/revisions?extra=1`)).status, 400);
    assert.equal((await apiReq(zenithOwnerToken, 'GET', `/api/loan-products/${productId}/revisions`)).status, 404);

    // Active product revisions readable by telecaller
    const tcRevRes = await apiReq(apexTelecallerToken, 'GET', `/api/loan-products/${productId}/revisions`);
    assert.equal(tcRevRes.status, 200);
    assert.equal(tcRevRes.data.revisions.length, currentRevision);

    // Verify descending revision numbers, only latest active, all prior superseded and preserved
    const ownerRevRes = await apiReq(apexOwnerToken, 'GET', `/api/loan-products/${productId}/revisions`);
    assert.equal(ownerRevRes.status, 200);
    const revs = ownerRevRes.data.revisions;
    assert.equal(revs.length, 6);
    assert.equal(revs[0].revisionNumber, 6);
    assert.equal(revs[0].status, 'active');
    assert.equal(revs[0].maxTenureMonths, 96);
    assert.equal(revs[revs.length - 1].revisionNumber, 1);
    assert.equal(revs[revs.length - 1].maxAmountMinor, 250_000_075); // Original v1 snapshot untouched!
    assert.equal(revs.slice(1).every((r: any) => r.status === 'superseded'), true);
  });

  test('Endpoint 11: POST /api/loan-products/:id/deactivate — lifecycle, RBAC, concurrency & telecaller hiding', async () => {
    assert.equal((await apiReq(null, 'POST', `/api/loan-products/${productId}/deactivate`, { version: currentVersion })).status, 401);
    assert.equal((await apiReq(platformAdminToken, 'POST', `/api/loan-products/${productId}/deactivate`, { version: currentVersion })).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'POST', `/api/loan-products/${productId}/deactivate`, { version: currentVersion })).status, 403);
    assert.equal((await apiReq(apexTlToken, 'POST', `/api/loan-products/${productId}/deactivate`, { version: currentVersion })).status, 403);
    assert.equal((await apiReq(zenithOwnerToken, 'POST', `/api/loan-products/${productId}/deactivate`, { version: currentVersion })).status, 404);
    assert.equal((await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/deactivate`, { version: 1 })).status, 409);

    const deactRes = await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/deactivate`, {
      version: currentVersion,
      reason: 'Completed E2E verification lifecycle',
    });
    assert.equal(deactRes.status, 200);
    assert.equal(deactRes.data.product.status, 'inactive');
    assert.equal(deactRes.data.product.version, currentVersion + 1);
    currentVersion = deactRes.data.product.version;

    // Telecaller immediately loses access to detail and revisions of deactivated product
    assert.equal((await apiReq(apexTelecallerToken, 'GET', `/api/loan-products/${productId}`)).status, 403);
    assert.equal((await apiReq(apexTelecallerToken, 'GET', `/api/loan-products/${productId}/revisions`)).status, 403);
  });

  test('Audit Trail & Prototype-Pollution Hardening Verification', async () => {
    // Verify all 8 critical Loan Product audit events were recorded transactionally
    const auditRes = await apiReq(apexOwnerToken, 'GET', '/api/audit-logs');
    assert.equal(auditRes.status, 200);
    const logs: any[] = Array.isArray(auditRes.data) ? auditRes.data : auditRes.data.logs || [];
    const productEvents = new Set(
      logs
        .filter(
          (l) =>
            l.resourceId === productId ||
            (l.metadata && (l.metadata.productId === productId || l.metadata.code === productCode))
        )
        .map((l) => l.eventType)
    );

    for (const expectedEvent of [
      'LOAN_PRODUCT_CREATED',
      'LOAN_PRODUCT_ACTIVATED',
      'LOAN_PRODUCT_UPDATED',
      'LOAN_PRODUCT_ELIGIBILITY_UPDATED',
      'LOAN_PRODUCT_DOCUMENTS_UPDATED',
      'LOAN_PRODUCT_WORKFLOW_UPDATED',
      'LOAN_PRODUCT_POLICY_REVISION_CREATED',
      'LOAN_PRODUCT_DEACTIVATED',
    ]) {
      assert.ok(productEvents.has(expectedEvent), `Expected audit event ${expectedEvent} to be recorded`);
    }

    // Verify reserved prototype keys in Cookie header & JSON bodies cannot pollute or bypass validation
    const cookieProbe = await apiReq(
      apexOwnerToken,
      'GET',
      '/api/loan-products',
      undefined,
      { Cookie: '__proto__=polluted; constructor=evil; prototype=bad' }
    );
    assert.equal(cookieProbe.status, 200);
    assert.equal(({} as any).polluted, undefined);

    const protoBodyProbe = await fetch(`${BASE_URL}/api/loan-products`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apexOwnerToken}`,
        'Content-Type': 'application/json',
      },
      body: '{"__proto__":{"polluted":true},"code":"PROTO_1","name":"Proto","category":"car_loan","minAmountMinor":100,"maxAmountMinor":200,"minTenureMonths":12,"maxTenureMonths":24}',
    });
    assert.equal(protoBodyProbe.status, 400);
    assert.equal(({} as any).polluted, undefined);
  });

  test('HTTP Loop-Bound Injection & Over-Limit Rejection Verification', async () => {
    const startedAt = Date.now();

    // Crafted array-like { length: 1_000_000_000 } payloads on create and update endpoints must fail fast with HTTP 400
    for (const field of ['eligibilityRules', 'documentRequirements', 'workflowStages'] as const) {
      const res = await apiReq(apexOwnerToken, 'POST', '/api/loan-products', {
        code: `LBI_${runSuffix}`,
        name: 'Loop Bound Probe',
        category: 'car_loan',
        minAmountMinor: 100_000,
        maxAmountMinor: 500_000,
        minTenureMonths: 12,
        maxTenureMonths: 60,
        [field]: { length: 1_000_000_000 },
      });
      assert.equal(res.status, 400, `Expected 400 for crafted ${field} length object on POST /api/loan-products`);
    }

    assert.equal(
      (await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/eligibility`, {
        version: currentVersion,
        eligibilityRules: { length: 1_000_000_000 },
      })).status,
      400
    );
    assert.equal(
      (await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/documents`, {
        version: currentVersion,
        documentRequirements: { length: 1_000_000_000 },
      })).status,
      400
    );
    assert.equal(
      (await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/workflow`, {
        version: currentVersion,
        workflowStages: { length: 1_000_000_000 },
      })).status,
      400
    );

    // Over-limit real arrays must be rejected with HTTP 400 rather than truncated
    assert.equal(
      (await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/eligibility`, {
        version: currentVersion,
        eligibilityRules: Array.from({ length: MAX_ELIGIBILITY_RULES + 1 }, (_, i) => ({
          ruleKey: `over_rule_${i}`,
          label: `Over Rule ${i}`,
          ruleType: 'age',
          operator: 'gte',
          ruleValue: 21,
        })),
      })).status,
      400
    );
    assert.equal(
      (await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/documents`, {
        version: currentVersion,
        documentRequirements: Array.from({ length: MAX_DOCUMENT_REQUIREMENTS + 1 }, (_, i) => ({
          documentCode: `OVER_DOC_${i}`,
          documentName: `Over Doc ${i}`,
          category: 'identity',
        })),
      })).status,
      400
    );
    assert.equal(
      (await apiReq(apexOwnerToken, 'PUT', `/api/loan-products/${productId}/workflow`, {
        version: currentVersion,
        workflowStages: Array.from({ length: MAX_WORKFLOW_STAGES + 1 }, (_, i) => ({
          stageKey: `over_stage_${i}`,
          stageName: `Over Stage ${i}`,
          stageType: 'custom',
          ownerRole: 'telecaller',
        })),
      })).status,
      400
    );
    assert.equal(
      (await apiReq(apexOwnerToken, 'POST', `/api/loan-products/${productId}/revisions`, {
        version: currentVersion,
        changeSummary: 'Over-limit rules revision probe',
        eligibilityRules: Array.from({ length: MAX_ELIGIBILITY_RULES + 1 }, (_, i) => ({
          ruleKey: `rev_rule_${i}`,
          label: `Rev Rule ${i}`,
          ruleType: 'age',
          operator: 'gte',
          ruleValue: 21,
        })),
      })).status,
      400
    );

    assert.ok(Date.now() - startedAt < 5000, 'HTTP loop-bound rejection probes must complete rapidly');
  });
});
