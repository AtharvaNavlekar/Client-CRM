import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/client';
import * as schema from '../db/schema';
import type {
  InterestRateType,
  LoanCustomerCategory,
  LoanDocumentCategory,
  LoanEligibilityOperator,
  LoanEligibilityRuleType,
  LoanProduct,
  LoanProductCategory,
  LoanProductDocumentRequirement,
  LoanProductEligibilityRule,
  LoanProductPolicyRevision,
  LoanProductStatus,
  LoanProductWorkflowStage,
  LoanWorkflowOwnerRole,
  LoanWorkflowStageType,
} from '../../src/types';

import { AppError } from '../middleware/errorHandler';
import { MAX_LOAN_AMOUNT_MINOR } from '../security/loanProductValidation';

function toExactMinorUnits(value: unknown, field: string): number {
  let bi: bigint;
  if (typeof value === 'bigint') {
    bi = value;
  } else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AppError('DATABASE_ERROR', 500, `Unsafe numeric precision encountered for ${field}`);
    }
    bi = BigInt(value);
  } else if (typeof value === 'string' && /^\d+$/.test(value)) {
    bi = BigInt(value);
  } else {
    throw new AppError('DATABASE_ERROR', 500, `Invalid exact integer representation for ${field}`);
  }
  if (bi < 0n || bi > BigInt(MAX_LOAN_AMOUNT_MINOR)) {
    throw new AppError('DATABASE_ERROR', 500, `Monetary value out of exact safe bounds for ${field}`);
  }
  const num = Number(bi);
  if (!Number.isSafeInteger(num)) {
    throw new AppError('DATABASE_ERROR', 500, `Unsafe integer conversion for ${field}`);
  }
  return num;
}

function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function toProduct(row: typeof schema.loanProducts.$inferSelect): LoanProduct {
  return {
    id: row.id,
    tenantId: row.tenantId,
    code: row.code,
    name: row.name,
    category: row.category as LoanProductCategory,
    description: row.description,
    status: row.status as LoanProductStatus,
    currency: row.currency,
    minAmountMinor: toExactMinorUnits(row.minAmountMinor, 'minAmountMinor'),
    maxAmountMinor: toExactMinorUnits(row.maxAmountMinor, 'maxAmountMinor'),
    minTenureMonths: row.minTenureMonths,
    maxTenureMonths: row.maxTenureMonths,
    interestRateType: row.interestRateType as InterestRateType,
    applicableCustomerCategories: Array.isArray(row.applicableCustomerCategories)
      ? (row.applicableCustomerCategories as LoanCustomerCategory[])
      : [],
    currentRevisionNumber: row.currentRevisionNumber,
    currentRevisionId: row.currentRevisionId ?? null,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
  };
}

function toRevision(row: typeof schema.loanProductPolicyRevisions.$inferSelect): LoanProductPolicyRevision {
  return {
    id: row.id,
    tenantId: row.tenantId,
    productId: row.productId,
    revisionNumber: row.revisionNumber,
    status: row.status as 'active' | 'superseded',
    changeSummary: row.changeSummary,
    currency: row.currency,
    minAmountMinor: toExactMinorUnits(row.minAmountMinor, 'minAmountMinor'),
    maxAmountMinor: toExactMinorUnits(row.maxAmountMinor, 'maxAmountMinor'),
    minTenureMonths: row.minTenureMonths,
    maxTenureMonths: row.maxTenureMonths,
    interestRateType: row.interestRateType as InterestRateType,
    applicableCustomerCategories: Array.isArray(row.applicableCustomerCategories)
      ? (row.applicableCustomerCategories as LoanCustomerCategory[])
      : [],
    createdAt: row.createdAt,
    createdBy: row.createdBy,
  };
}

function toEligibilityRule(row: typeof schema.loanProductEligibilityRules.$inferSelect): LoanProductEligibilityRule {
  return {
    id: row.id,
    tenantId: row.tenantId,
    productId: row.productId,
    revisionId: row.revisionId,
    ruleKey: row.ruleKey,
    label: row.label,
    ruleType: row.ruleType as LoanEligibilityRuleType,
    operator: row.operator as LoanEligibilityOperator,
    ruleValue: row.ruleValue ?? null,
    unit: row.unit ?? null,
    isMandatory: row.isMandatory,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    notes: row.notes ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDocumentRequirement(row: typeof schema.loanProductDocumentRequirements.$inferSelect): LoanProductDocumentRequirement {
  return {
    id: row.id,
    tenantId: row.tenantId,
    productId: row.productId,
    revisionId: row.revisionId,
    documentCode: row.documentCode,
    documentName: row.documentName,
    category: row.category as LoanDocumentCategory,
    mandatory: row.mandatory,
    applicableCustomerCategories: Array.isArray(row.applicableCustomerCategories)
      ? (row.applicableCustomerCategories as LoanCustomerCategory[])
      : [],
    stageKey: row.stageKey ?? null,
    description: row.description ?? null,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toWorkflowStage(row: typeof schema.loanProductWorkflowStages.$inferSelect): LoanProductWorkflowStage {
  return {
    id: row.id,
    tenantId: row.tenantId,
    productId: row.productId,
    revisionId: row.revisionId,
    stageKey: row.stageKey,
    stageName: row.stageName,
    stageOrder: row.stageOrder,
    stageType: row.stageType as LoanWorkflowStageType,
    ownerRole: row.ownerRole as LoanWorkflowOwnerRole,
    slaHours: row.slaHours ?? null,
    requiresApproval: row.requiresApproval,
    enabled: row.enabled,
    description: row.description ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const loanProductRepository = {
  async listByTenant(
    tenantId: string,
    filters: { search?: string; category?: LoanProductCategory; status?: LoanProductStatus; activeOnly?: boolean },
    executor: any = db
  ): Promise<LoanProduct[]> {
    const conditions = [eq(schema.loanProducts.tenantId, tenantId)];

    if (filters.activeOnly) {
      conditions.push(eq(schema.loanProducts.status, 'active'));
    } else if (filters.status) {
      conditions.push(eq(schema.loanProducts.status, filters.status));
    }

    if (filters.category) {
      conditions.push(eq(schema.loanProducts.category, filters.category));
    }

    if (filters.search) {
      const pattern = `%${escapeLikePattern(filters.search)}%`;
      conditions.push(
        or(
          ilike(schema.loanProducts.name, pattern),
          ilike(schema.loanProducts.code, pattern),
          ilike(schema.loanProducts.description, pattern)
        )!
      );
    }

    const rows = await executor
      .select()
      .from(schema.loanProducts)
      .where(and(...conditions))
      .orderBy(desc(schema.loanProducts.updatedAt), asc(schema.loanProducts.code));

    return rows.map(toProduct);
  },

  async getSummaryCounts(
    tenantId: string,
    activeOnly: boolean,
    executor: any = db
  ): Promise<{ total: number; active: number; inactive: number; totalRevisions: number }> {
    const prodConditions = [eq(schema.loanProducts.tenantId, tenantId)];
    if (activeOnly) {
      prodConditions.push(eq(schema.loanProducts.status, 'active'));
    }

    const productRows = await executor
      .select({
        status: schema.loanProducts.status,
        currentRevisionNumber: schema.loanProducts.currentRevisionNumber,
      })
      .from(schema.loanProducts)
      .where(and(...prodConditions));

    let active = 0;
    let inactive = 0;
    let totalRevisions = 0;
    for (const r of productRows) {
      if (r.status === 'active') active++;
      else inactive++;
      totalRevisions += Number(r.currentRevisionNumber || 0);
    }

    return {
      total: productRows.length,
      active,
      inactive,
      totalRevisions,
    };
  },

  async findById(
    tenantId: string,
    productId: string,
    options: { forUpdate?: boolean } = {},
    executor: any = db
  ): Promise<LoanProduct | null> {
    const baseQuery = executor
      .select()
      .from(schema.loanProducts)
      .where(and(eq(schema.loanProducts.tenantId, tenantId), eq(schema.loanProducts.id, productId)))
      .limit(1);

    const rows = options.forUpdate ? await baseQuery.for('update') : await baseQuery;
    return rows.length > 0 ? toProduct(rows[0]) : null;
  },

  async findByCode(
    tenantId: string,
    code: string,
    executor: any = db
  ): Promise<LoanProduct | null> {
    const rows = await executor
      .select()
      .from(schema.loanProducts)
      .where(and(eq(schema.loanProducts.tenantId, tenantId), eq(schema.loanProducts.code, code)))
      .limit(1);
    return rows.length > 0 ? toProduct(rows[0]) : null;
  },

  async insertProduct(
    values: typeof schema.loanProducts.$inferInsert,
    executor: any = db
  ): Promise<LoanProduct> {
    const [row] = await executor.insert(schema.loanProducts).values(values).returning();
    return toProduct(row);
  },

  async updateProductWithVersionCheck(
    tenantId: string,
    productId: string,
    expectedVersion: number,
    patch: Partial<typeof schema.loanProducts.$inferInsert>,
    executor: any = db
  ): Promise<LoanProduct | null> {
    const rows = await executor
      .update(schema.loanProducts)
      .set(patch)
      .where(
        and(
          eq(schema.loanProducts.tenantId, tenantId),
          eq(schema.loanProducts.id, productId),
          eq(schema.loanProducts.version, expectedVersion)
        )
      )
      .returning();
    return rows.length > 0 ? toProduct(rows[0]) : null;
  },

  async listRevisions(
    tenantId: string,
    productId: string,
    executor: any = db
  ): Promise<LoanProductPolicyRevision[]> {
    const rows = await executor
      .select()
      .from(schema.loanProductPolicyRevisions)
      .where(
        and(
          eq(schema.loanProductPolicyRevisions.tenantId, tenantId),
          eq(schema.loanProductPolicyRevisions.productId, productId)
        )
      )
      .orderBy(desc(schema.loanProductPolicyRevisions.revisionNumber));

    return rows.map(toRevision);
  },

  async getRevisionCountsForProduct(
    tenantId: string,
    productId: string,
    executor: any = db
  ): Promise<{
    rulesByRev: Map<string, number>;
    docsByRev: Map<string, number>;
    stagesByRev: Map<string, number>;
  }> {
    const [ruleCounts, docCounts, stageCounts] = await Promise.all([
      executor
        .select({
          revisionId: schema.loanProductEligibilityRules.revisionId,
          count: sql<number>`count(*)::int`,
        })
        .from(schema.loanProductEligibilityRules)
        .where(
          and(
            eq(schema.loanProductEligibilityRules.tenantId, tenantId),
            eq(schema.loanProductEligibilityRules.productId, productId)
          )
        )
        .groupBy(schema.loanProductEligibilityRules.revisionId),
      executor
        .select({
          revisionId: schema.loanProductDocumentRequirements.revisionId,
          count: sql<number>`count(*)::int`,
        })
        .from(schema.loanProductDocumentRequirements)
        .where(
          and(
            eq(schema.loanProductDocumentRequirements.tenantId, tenantId),
            eq(schema.loanProductDocumentRequirements.productId, productId)
          )
        )
        .groupBy(schema.loanProductDocumentRequirements.revisionId),
      executor
        .select({
          revisionId: schema.loanProductWorkflowStages.revisionId,
          count: sql<number>`count(*)::int`,
        })
        .from(schema.loanProductWorkflowStages)
        .where(
          and(
            eq(schema.loanProductWorkflowStages.tenantId, tenantId),
            eq(schema.loanProductWorkflowStages.productId, productId)
          )
        )
        .groupBy(schema.loanProductWorkflowStages.revisionId),
    ]);

    return {
      rulesByRev: new Map(ruleCounts.map((r: any) => [r.revisionId, Number(r.count)])),
      docsByRev: new Map(docCounts.map((r: any) => [r.revisionId, Number(r.count)])),
      stagesByRev: new Map(stageCounts.map((r: any) => [r.revisionId, Number(r.count)])),
    };
  },

  async findRevisionById(
    tenantId: string,
    productId: string,
    revisionId: string,
    executor: any = db
  ): Promise<LoanProductPolicyRevision | null> {
    const rows = await executor
      .select()
      .from(schema.loanProductPolicyRevisions)
      .where(
        and(
          eq(schema.loanProductPolicyRevisions.tenantId, tenantId),
          eq(schema.loanProductPolicyRevisions.productId, productId),
          eq(schema.loanProductPolicyRevisions.id, revisionId)
        )
      )
      .limit(1);
    return rows.length > 0 ? toRevision(rows[0]) : null;
  },

  async markActiveRevisionsSuperseded(
    tenantId: string,
    productId: string,
    executor: any = db
  ): Promise<void> {
    await executor
      .update(schema.loanProductPolicyRevisions)
      .set({ status: 'superseded' })
      .where(
        and(
          eq(schema.loanProductPolicyRevisions.tenantId, tenantId),
          eq(schema.loanProductPolicyRevisions.productId, productId),
          eq(schema.loanProductPolicyRevisions.status, 'active')
        )
      );
  },

  async insertRevision(
    values: typeof schema.loanProductPolicyRevisions.$inferInsert,
    executor: any = db
  ): Promise<LoanProductPolicyRevision> {
    const [row] = await executor.insert(schema.loanProductPolicyRevisions).values(values).returning();
    return toRevision(row);
  },

  async listEligibilityRules(
    tenantId: string,
    revisionId: string,
    executor: any = db
  ): Promise<LoanProductEligibilityRule[]> {
    const rows = await executor
      .select()
      .from(schema.loanProductEligibilityRules)
      .where(
        and(
          eq(schema.loanProductEligibilityRules.tenantId, tenantId),
          eq(schema.loanProductEligibilityRules.revisionId, revisionId)
        )
      )
      .orderBy(asc(schema.loanProductEligibilityRules.sortOrder), asc(schema.loanProductEligibilityRules.ruleKey));
    return rows.map(toEligibilityRule);
  },

  async insertEligibilityRules(
    rows: (typeof schema.loanProductEligibilityRules.$inferInsert)[],
    executor: any = db
  ): Promise<LoanProductEligibilityRule[]> {
    if (rows.length === 0) return [];
    const inserted = await executor.insert(schema.loanProductEligibilityRules).values(rows).returning();
    return inserted.map(toEligibilityRule);
  },

  async listDocumentRequirements(
    tenantId: string,
    revisionId: string,
    executor: any = db
  ): Promise<LoanProductDocumentRequirement[]> {
    const rows = await executor
      .select()
      .from(schema.loanProductDocumentRequirements)
      .where(
        and(
          eq(schema.loanProductDocumentRequirements.tenantId, tenantId),
          eq(schema.loanProductDocumentRequirements.revisionId, revisionId)
        )
      )
      .orderBy(asc(schema.loanProductDocumentRequirements.sortOrder), asc(schema.loanProductDocumentRequirements.documentCode));
    return rows.map(toDocumentRequirement);
  },

  async insertDocumentRequirements(
    rows: (typeof schema.loanProductDocumentRequirements.$inferInsert)[],
    executor: any = db
  ): Promise<LoanProductDocumentRequirement[]> {
    if (rows.length === 0) return [];
    const inserted = await executor.insert(schema.loanProductDocumentRequirements).values(rows).returning();
    return inserted.map(toDocumentRequirement);
  },

  async listWorkflowStages(
    tenantId: string,
    revisionId: string,
    executor: any = db
  ): Promise<LoanProductWorkflowStage[]> {
    const rows = await executor
      .select()
      .from(schema.loanProductWorkflowStages)
      .where(
        and(
          eq(schema.loanProductWorkflowStages.tenantId, tenantId),
          eq(schema.loanProductWorkflowStages.revisionId, revisionId)
        )
      )
      .orderBy(asc(schema.loanProductWorkflowStages.stageOrder), asc(schema.loanProductWorkflowStages.stageKey));
    return rows.map(toWorkflowStage);
  },

  async insertWorkflowStages(
    rows: (typeof schema.loanProductWorkflowStages.$inferInsert)[],
    executor: any = db
  ): Promise<LoanProductWorkflowStage[]> {
    if (rows.length === 0) return [];
    const inserted = await executor.insert(schema.loanProductWorkflowStages).values(rows).returning();
    return inserted.map(toWorkflowStage);
  },
};
