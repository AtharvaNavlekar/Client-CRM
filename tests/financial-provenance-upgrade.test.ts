import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

test('migrations 0010 through 0013 upgrade synthetic PostgreSQL 0009 data without changing RLS, policies or grants', async () => {
  // Explicitly limited to disposable CI PostgreSQL; never operate against live data.
  assert.equal(process.env.CI, 'true');
  assert.notEqual(process.env.NODE_ENV, 'production');
  assert.ok(process.env.DATABASE_URL, 'CI PostgreSQL is required');
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'Expected isolated loopback PostgreSQL');
  assert.equal(url.pathname, '/dialpulse_ci_core');
  const name = 'dp_upgrade_' + randomUUID().replace(/-/g, '');
  const admin = postgres(url.toString(), { max: 1 });
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-upgrade-'));
  const full = path.resolve('server/db/migrations');
  let created = false;
  let client: ReturnType<typeof postgres> | undefined;
  try {
    fs.cpSync(full, temp, { recursive: true });
    const journalPath = path.join(temp, 'meta/_journal.json');
    const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
    assert.ok(
      journal.entries.some((entry: { tag: string }) => entry.tag === '0010_financial_profile_provenance'),
      'Expected 0010_financial_profile_provenance in migration journal'
    );
    assert.ok(
      journal.entries.some((entry: { tag: string }) => entry.tag === '0011_income_employment_profiling'),
      'Expected 0011_income_employment_profiling in migration journal'
    );
    assert.ok(
      journal.entries.some((entry: { tag: string }) => entry.tag === '0012_financial_obligations_profiling'),
      'Expected 0012_financial_obligations_profiling in migration journal'
    );
    assert.equal(journal.entries.at(-1).tag, '0013_obligation_category_compatibility');
    fs.writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, 10) }));
    await admin`CREATE DATABASE ${admin(name)} TEMPLATE template0`;
    created = true;
    url.pathname = '/' + name;
    client = postgres(url.toString(), { max: 1 });
    const sql = client;
    const database = drizzle(sql);
    await migrate(database, { migrationsFolder: temp });
    const catalog = async () => ({
      tables: Array.from(await sql`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl::text AS grants
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity ORDER BY c.relname`),
      policies: Array.from(await sql`SELECT tablename, policyname, permissive, roles::text, cmd, qual, with_check
        FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname`)
    });
    for (const suffix of ['a', 'b']) {
      const tenant = 'tenant-upgrade-' + suffix;
      const actor = 'user-upgrade-' + suffix;
      const lead = 'lead-upgrade-' + suffix;
      const profileId = 'profile-upgrade-' + suffix;
      await sql`INSERT INTO tenants(id,name,slug,status,created_at) VALUES (${tenant},'Synthetic tenant',${tenant},'active',now())`;
      await sql`INSERT INTO users(id,tenant_id,name,email,role) VALUES (${actor},${tenant},'Synthetic owner',${actor + '@example.invalid'},'owner')`;
      await sql`INSERT INTO leads(id,tenant_id,name,phone,source,stage,assigned_rep_id,created_date)
        VALUES (${lead},${tenant},'Synthetic lead','0000000000','Test','New',${actor},now())`;
      await sql`INSERT INTO customer_financial_profiles(id,tenant_id,lead_id,customer_category,city,created_at,updated_at,created_by,updated_by)
        VALUES (${profileId},${tenant},${lead},'salaried','Mumbai',now(),now(),${actor},${actor})`;
      await sql`INSERT INTO customer_income_employment(id,tenant_id,financial_profile_id,employment_type,employer_or_business_name,currency,gross_monthly_income_minor,net_monthly_income_minor,is_primary,active,created_at,updated_at)
        VALUES (${'income-upgrade-' + suffix},${tenant},${profileId},'salaried','Synthetic Employer','INR',10000000,8000000,true,true,now(),now())`;
      await sql`INSERT INTO customer_financial_obligations(id,tenant_id,financial_profile_id,obligation_type,lender_name,currency,monthly_emi_minor,outstanding_principal_minor,remaining_tenure_months,to_be_foreclosed,active,notes,created_at,updated_at)
        VALUES (${'obligation-upgrade-' + suffix},${tenant},${profileId},'home_loan','Synthetic Housing Bank','INR',3500000,250000000,120,false,true,'Historical 0009 home loan',now(),now())`;
      if (suffix === 'a') {
        await sql`INSERT INTO customer_financial_obligations(id,tenant_id,financial_profile_id,obligation_type,lender_name,currency,monthly_emi_minor,outstanding_principal_minor,remaining_tenure_months,to_be_foreclosed,active,notes,created_at,updated_at)
          VALUES
            ('obligation-upgrade-a-auto',${tenant},${profileId},'auto_loan','Synthetic Auto Bank','INR',1250000,45000000,36,true,true,'Historical 0009 auto loan',now(),now()),
            ('obligation-upgrade-a-personal',${tenant},${profileId},'personal_loan','Synthetic Personal Bank','INR',850000,15000000,24,false,true,'Historical 0009 personal loan',now(),now()),
            ('obligation-upgrade-a-card',${tenant},${profileId},'credit_card','Synthetic Card Bank','INR',250000,5000000,null,false,true,'Historical 0009 credit card',now(),now()),
            ('obligation-upgrade-a-other',${tenant},${profileId},'other','Synthetic Other Lender','INR',150000,null,null,false,true,'Historical 0009 other loan',now(),now())`;
      }
    }
    const beforeData = Array.from(await sql`SELECT to_jsonb(p) AS record FROM customer_financial_profiles p ORDER BY id`);
    const beforeIncomeData = Array.from(await sql`SELECT to_jsonb(i) AS record FROM customer_income_employment i ORDER BY id`);
    const beforeObligationData = Array.from(await sql`SELECT to_jsonb(o) AS record FROM customer_financial_obligations o ORDER BY id`);
    const beforeCatalog = await catalog();
    assert.equal(beforeCatalog.tables.length, 28);
    assert.equal(beforeData.length, 2);
    assert.equal(beforeIncomeData.length, 2);
    assert.equal(beforeObligationData.length, 6);
    await migrate(database, { migrationsFolder: full });
    assert.deepEqual(await catalog(), beforeCatalog);
    const afterData = Array.from(await sql`SELECT to_jsonb(p)-'information_source'-'verification_status' AS record FROM customer_financial_profiles p ORDER BY id`);
    assert.deepEqual(afterData, beforeData);
    const afterIncomeData = Array.from(await sql`SELECT to_jsonb(i)-'income_known'-'version' AS record FROM customer_income_employment i ORDER BY id`);
    assert.deepEqual(afterIncomeData, beforeIncomeData);
    const afterObligationData = Array.from(await sql`SELECT id, tenant_id, financial_profile_id, obligation_type, lender_name, currency, monthly_emi_minor, outstanding_principal_minor, remaining_tenure_months, to_be_foreclosed, active, notes FROM customer_financial_obligations ORDER BY id`);
    assert.equal(afterObligationData.length, 6);
    for (let idx = 0; idx < afterObligationData.length; idx++) {
      const prev = beforeObligationData[idx].record as Record<string, unknown>;
      const curr = afterObligationData[idx] as Record<string, unknown>;
      assert.equal(curr.id, prev.id);
      assert.equal(curr.obligation_type, prev.obligation_type);
      assert.equal(Number(curr.monthly_emi_minor), Number(prev.monthly_emi_minor));
      assert.equal(curr.notes, prev.notes);
    }
    const provenance = await sql`SELECT information_source, verification_status FROM customer_financial_profiles ORDER BY id`;
    assert.equal(provenance.length, 2);
    for (const row of provenance) {
      assert.equal(row.information_source, 'not_recorded');
      assert.equal(row.verification_status, 'unverified');
    }
    const upgradedIncomes = await sql`SELECT income_known, version FROM customer_income_employment ORDER BY id`;
    assert.equal(upgradedIncomes.length, 2);
    for (const row of upgradedIncomes) {
      assert.equal(row.income_known, true);
      assert.equal(row.version, 1);
    }
    const upgradedObligations = await sql`SELECT id, obligation_type, obligation_category, is_secured, borrower_relationship, information_source, verification_status, repayment_known, overdue_status, is_restructured, is_settled, lifecycle_status, version FROM customer_financial_obligations ORDER BY id`;
    assert.equal(upgradedObligations.length, 6);
    const expectedCategoryMap: Record<string, { category: string; isSecured: boolean | null }> = {
      home_loan: { category: 'secured_loan', isSecured: true },
      auto_loan: { category: 'secured_loan', isSecured: true },
      personal_loan: { category: 'unsecured_loan', isSecured: false },
      credit_card: { category: 'revolving_credit', isSecured: false },
      other: { category: 'other_declared', isSecured: null },
    };
    for (const row of upgradedObligations) {
      const expected = expectedCategoryMap[String(row.obligation_type)];
      assert.ok(expected, `Unexpected obligation_type ${row.obligation_type}`);
      assert.equal(row.obligation_category, expected.category);
      assert.equal(row.is_secured, expected.isSecured);
      assert.equal(row.borrower_relationship, 'primary_borrower');
      assert.equal(row.information_source, 'not_recorded');
      assert.equal(row.verification_status, 'unverified');
      assert.equal(row.repayment_known, true);
      assert.equal(row.overdue_status, 'unknown');
      assert.equal(row.is_restructured, false);
      assert.equal(row.is_settled, false);
      assert.equal(row.lifecycle_status, 'active');
      assert.equal(row.version, 1);
    }
    await sql.begin(async tx => {
      await tx`SET LOCAL ROLE dialpulse_tenant_runtime`;
      assert.equal((await tx`SELECT id FROM customer_financial_profiles`).length, 0);
      assert.equal((await tx`SELECT id FROM customer_income_employment`).length, 0);
      assert.equal((await tx`SELECT id FROM customer_financial_obligations`).length, 0);
      await tx`SELECT set_config('dialpulse.tenant_id','tenant-upgrade-a',true)`;
      const rows = await tx`SELECT id FROM customer_financial_profiles`;
      assert.deepEqual(rows.map(r => r.id), ['profile-upgrade-a']);
      const incomeRows = await tx`SELECT id FROM customer_income_employment`;
      assert.deepEqual(incomeRows.map(r => r.id), ['income-upgrade-a']);
      const obligationRows = await tx`SELECT id FROM customer_financial_obligations ORDER BY id`;
      assert.deepEqual(obligationRows.map(r => r.id), [
        'obligation-upgrade-a',
        'obligation-upgrade-a-auto',
        'obligation-upgrade-a-card',
        'obligation-upgrade-a-other',
        'obligation-upgrade-a-personal',
      ]);
      assert.equal((await tx`UPDATE customer_financial_profiles SET information_source='staff_entered' WHERE id='profile-upgrade-b' RETURNING id`).length, 0);
      assert.equal((await tx`UPDATE customer_income_employment SET version=2 WHERE id='income-upgrade-b' RETURNING id`).length, 0);
      assert.equal((await tx`UPDATE customer_financial_obligations SET version=2 WHERE id='obligation-upgrade-b' RETURNING id`).length, 0);
    });
    await assert.rejects(sql`UPDATE customer_financial_profiles SET information_source='invalid' WHERE id='profile-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`UPDATE customer_financial_profiles SET verification_status='invalid' WHERE id='profile-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`INSERT INTO customer_income_employment(id,tenant_id,financial_profile_id,employment_type,employer_or_business_name,currency,gross_monthly_income_minor,net_monthly_income_minor,is_primary,active,created_at,updated_at) VALUES ('income-dup-primary','tenant-upgrade-a','profile-upgrade-a','rental','Synthetic Lease','INR',2000000,2000000,true,true,now(),now())`, { code: '23505' });
    await assert.rejects(sql`UPDATE customer_income_employment SET active=false WHERE id='income-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`UPDATE customer_financial_obligations SET lifecycle_status='invalid_state' WHERE id='obligation-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`UPDATE customer_financial_obligations SET repayment_known=false WHERE id='obligation-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`UPDATE customer_financial_obligations SET bounce_count_3m=5, bounce_count_6m=2 WHERE id='obligation-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`UPDATE customer_financial_obligations SET version=0 WHERE id='obligation-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`UPDATE customer_financial_obligations SET obligation_category='other_declared' WHERE id='obligation-upgrade-a'`, { code: '23514' });
    await assert.rejects(sql`UPDATE customer_financial_obligations SET is_secured=false WHERE id='obligation-upgrade-a'`, { code: '23514' });
    await migrate(database, { migrationsFolder: full });
    const [{ count }] = await sql`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`;
    assert.equal(count, journal.entries.length, 'Repeated migration must not add journal entries');
  } finally {
    try {
      if (client) await client.end();
      if (created) await admin`DROP DATABASE ${admin(name)}`;
    } finally {
      await admin.end();
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
});
