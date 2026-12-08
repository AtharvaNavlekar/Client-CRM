import { eq, and, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { leads } from '../db/schema';
import { Lead } from '../../src/types';

export const leadRepository = {
  async findById(id: string, tenantId?: string): Promise<Lead | undefined> {
    const condition = tenantId
      ? and(eq(leads.id, id), eq(leads.tenantId, tenantId))
      : eq(leads.id, id);
    const [record] = await db.select().from(leads).where(condition).limit(1);
    return record as unknown as Lead | undefined;
  },

  async findAllByTenant(tenantId: string): Promise<Lead[]> {
    const records = await db.select().from(leads).where(eq(leads.tenantId, tenantId));
    return records as unknown as Lead[];
  },

  async create(lead: Lead, tx: any = db): Promise<Lead> {
    const [inserted] = await tx.insert(leads).values(lead as any).returning();
    return inserted as unknown as Lead;
  },

  async update(id: string, tenantId: string, updates: Partial<Lead>, tx: any = db): Promise<Lead | undefined> {
    const [updated] = await tx
      .update(leads)
      .set(updates as any)
      .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)))
      .returning();
    return updated as unknown as Lead | undefined;
  },

  async updateWithConcurrency(
    id: string,
    tenantId: string,
    precondition: { version?: number; updatedAt?: string | null },
    updates: Record<string, any>,
    tx: any = db
  ): Promise<Lead | undefined> {
    const conditions = [eq(leads.id, id), eq(leads.tenantId, tenantId)];
    if (precondition.version !== undefined) {
      conditions.push(eq(leads.version, precondition.version));
    } else if (precondition.updatedAt) {
      conditions.push(eq(leads.updatedAt, precondition.updatedAt));
    }

    const [updated] = await tx
      .update(leads)
      .set({
        ...updates,
        version: sql`COALESCE(${leads.version}, 1) + 1`,
      })
      .where(and(...conditions))
      .returning();

    return updated as unknown as Lead | undefined;
  },

  async delete(id: string, tenantId: string, tx: any = db): Promise<boolean> {
    const deleted = await tx
      .delete(leads)
      .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)))
      .returning({ id: leads.id });
    return deleted.length > 0;
  }
};
