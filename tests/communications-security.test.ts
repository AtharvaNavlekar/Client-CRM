import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  assertAllowedKeys,
  assertNoQueryParams,
  validateCallCreatePayload,
  validateMessageCreatePayload,
  validateSimulateReplyPayload,
  validateTranscribePayload,
  validateTicketCreatePayload,
  validateTicketReplyPayload,
  validateTicketUpdatePayload
} from '../server/security/requestValidation';

const BASE_URL = process.env.TEST_URL || process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const DEMO_PASSWORD = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';

async function apiReq(
  urlPath: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function login(email: string): Promise<{ token: string; user: any }> {
  const res = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { email, password: DEMO_PASSWORD }
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status} ${JSON.stringify(res.data)}`);
  return { token: res.data.token, user: res.data.user };
}

test('DP-SEC-001-A unit: strict call, message, reply-simulation, and transcribe payload validators', () => {
  // Query / key allowlists
  assert.throws(() => assertNoQueryParams({ extra: '1' }));
  assert.throws(() => assertAllowedKeys({ leadId: 'a', spoof: 'b' }, new Set(['leadId']), 'test'));

  // Call payload rejects spoofed fields, non-string coercion, oversized notes, malformed timestamps
  for (const bad of [
    { leadId: 'lead-1', repId: 'usr-admin' },
    { leadId: 'lead-1', repName: 'Admin' },
    { leadId: 'lead-1', tenantId: 'tenant-other' },
    { leadId: 'lead-1', teamId: 'team-other' },
    { leadId: 'lead-1', outcome: { bad: true } },
    { leadId: 'lead-1', disposition: ['Connected'] },
    { leadId: 'lead-1', duration: -5 },
    { leadId: 'lead-1', duration: 90000 },
    { leadId: 'lead-1', notes: { bad: true } },
    { leadId: 'lead-1', notes: 'x'.repeat(2001) },
    { leadId: 'lead-1', timestamp: 'not-a-date' },
    { leadId: 'lead-1', callbackReminder: 'tomorrow' }
  ]) {
    assert.throws(() => validateCallCreatePayload(bad, { isProduction: false }), JSON.stringify(bad));
  }

  // Production MUST reject client-supplied call timestamp to prevent quiet-hours / cap clock spoofing
  assert.throws(
    () =>
      validateCallCreatePayload(
        { leadId: 'lead-1', outcome: 'Connected', duration: 30, timestamp: '2026-12-08T08:00:00.000Z' },
        { isProduction: true }
      ),
    /not permitted in production/i
  );

  // Valid production call payload uses server clock
  const prodCall = validateCallCreatePayload(
    { leadId: 'lead-1', outcome: 'Follow-up', duration: 45, notes: 'Synthetic note' },
    { isProduction: true }
  );
  assert.equal(prodCall.outcome, 'Follow-up');
  assert.equal(prodCall.duration, 45);
  assert.ok(prodCall.complianceTimestamp instanceof Date);

  // Message payload rejects spoofed fields and inbound direction
  for (const bad of [
    { leadId: 'lead-1', text: 'hi', repId: 'usr-1' },
    { leadId: 'lead-1', text: 'hi', tenantId: 'tenant-other' },
    { leadId: 'lead-1', text: 'hi', status: 'delivered' },
    { leadId: 'lead-1', text: 'hi', direction: 'inbound' },
    { leadId: 'lead-1', text: 'hi', channel: 'email' },
    { leadId: 'lead-1', text: 'hi', overrideCompliance: 'true' },
    { leadId: 'lead-1', text: 'x'.repeat(2001) }
  ]) {
    assert.throws(() => validateMessageCreatePayload(bad), JSON.stringify(bad));
  }
  const okMsg = validateMessageCreatePayload({ leadId: 'lead-1', text: 'Hello', channel: 'sms' });
  assert.equal(okMsg.channel, 'sms');
  assert.equal(okMsg.direction, 'outbound');

  // Simulate-reply payload rejects unexpected fields and non-strings
  assert.throws(() => validateSimulateReplyPayload({ leadId: 'lead-1', text: 'ok', tenantId: 't' }));
  assert.throws(() => validateSimulateReplyPayload({ leadId: 'lead-1', text: 123 }));
  assert.equal(validateSimulateReplyPayload({ leadId: 'lead-1', customText: 'Test' }).replyText, 'Test');

  // Transcribe payload rejects unexpected fields and non-string mimeType
  const validWebm = Buffer.from('1a45dfa300000000', 'hex').toString('base64');
  assert.throws(() => validateTranscribePayload({ audioBase64: validWebm, mimeType: 'audio/webm', model: 'spoof' }));
  assert.throws(() => validateTranscribePayload({ audioBase64: validWebm, mimeType: ['audio/webm'] }));
  assert.equal(validateTranscribePayload({ audioBase64: validWebm, mimeType: 'audio/webm' }).mime, 'audio/webm');
});

test('DP-SEC-001-B unit: strict ticket payload validators reject spoofed fields', () => {
  for (const bad of [
    { subject: 'Help', tenantId: 'tenant-other' },
    { subject: 'Help', status: 'Resolved' },
    { subject: 'Help', userName: 'Spoofed' },
    { subject: 'Help', userRole: 'owner' },
    { subject: 'Help', priority: 'Urgent' }
  ]) {
    assert.throws(() => validateTicketCreatePayload(bad), JSON.stringify(bad));
  }
  for (const bad of [
    { text: 'Reply', sender: 'Admin' },
    { text: 'Reply', senderRole: 'owner' },
    { text: 'Reply', userName: 'Admin' },
    { text: 'Reply', updateStatus: 'Closed' }
  ]) {
    assert.throws(() => validateTicketReplyPayload(bad), JSON.stringify(bad));
  }
  for (const bad of [
    { status: 'Open', tenantId: 'tenant-other' },
    { status: 'Open', subject: 'Tampered' },
    { priority: 'Critical' }
  ]) {
    assert.throws(() => validateTicketUpdatePayload(bad), JSON.stringify(bad));
  }
});

test('DP-SEC-001-A & B live API: communications and tickets enforce strict schemas, scope, attribution, compliance, and write immutability', async () => {
  const [apexOwner, apexTL, apexRep, apexDelhiRep, zenithOwner, platformAdmin] = await Promise.all([
    login('rahul@telecrm.in'),
    login('priya@telecrm.in'),
    login('amit@telecrm.in'),
    login('sneha@telecrm.in'),
    login('sameer@zenithedtech.in'),
    login('admin@platform.internal')
  ]);

  // Save original Apex compliance rules and disable quiet hours temporarily so message/call tests are time-of-day independent
  const origRulesRes = await apiReq('/api/compliance/rules', { token: apexOwner.token });
  assert.equal(origRulesRes.status, 200);
  const origRules = origRulesRes.data;

  // Create a dedicated synthetic lead owned by apexRep (Mumbai team)
  const uniquePhone = `+91 98${Math.floor(10000000 + Math.random() * 89999999)}`;
  const createLeadRes = await apiReq('/api/leads', {
    method: 'POST',
    token: apexRep.token,
    body: {
      name: 'Synthetic Comm Security Lead',
      phone: uniquePhone,
      source: 'Website',
      stage: 'New'
    }
  });
  assert.equal(createLeadRes.status, 200, `Lead creation failed: ${JSON.stringify(createLeadRes.data)}`);
  const testLeadId: string = createLeadRes.data.id;

  // Also create an opted-out lead for hard-DNC non-override verification
  const optOutPhone = `+91 97${Math.floor(10000000 + Math.random() * 89999999)}`;
  const optOutLeadRes = await apiReq('/api/leads', {
    method: 'POST',
    token: apexOwner.token,
    body: {
      name: 'Synthetic Hard DNC Lead',
      phone: optOutPhone,
      source: 'Website',
      stage: 'New',
      assignedRepId: apexRep.user.id,
      preferences: { isOptedOut: true, optOutReason: 'Customer DNC request' }
    }
  });
  assert.equal(optOutLeadRes.status, 200);
  const dncLeadId: string = optOutLeadRes.data.id;

  try {
    await apiReq('/api/compliance/rules', {
      method: 'PUT',
      token: apexOwner.token,
      body: { quietHoursEnabled: false }
    });

    // --- 1. GET /api/calls & GET /api/leads/:id/activity ---
    // Reject unexpected query parameters
    assert.equal((await apiReq('/api/calls?unexpected=1', { token: apexOwner.token })).status, 400);
    assert.equal((await apiReq(`/api/leads/${testLeadId}/activity?extra=1`, { token: apexRep.token })).status, 400);
    assert.equal((await apiReq('/api/messages?unexpected=1', { token: apexOwner.token })).status, 400);
    assert.equal((await apiReq('/api/messages/health?unexpected=1', { token: apexOwner.token })).status, 400);
    assert.equal((await apiReq('/api/tickets?unexpected=1', { token: apexOwner.token })).status, 400);

    // Cross-team TL repId probing must fail closed with 403
    assert.equal(
      (await apiReq(`/api/calls?repId=${encodeURIComponent(apexDelhiRep.user.id)}`, { token: apexTL.token })).status,
      403
    );
    // Cross-tenant leadId & repId must fail closed with 403
    assert.equal(
      (await apiReq(`/api/calls?leadId=${encodeURIComponent(testLeadId)}`, { token: zenithOwner.token })).status,
      403
    );
    assert.equal(
      (await apiReq(`/api/leads/${testLeadId}/activity`, { token: zenithOwner.token })).status,
      403
    );
    assert.equal(
      (await apiReq(`/api/leads/${testLeadId}/activity`, { token: apexDelhiRep.token })).status,
      403
    );
    // Platform staff without impersonation must be denied raw communications
    assert.equal((await apiReq('/api/calls', { token: platformAdmin.token })).status, 403);
    assert.equal((await apiReq('/api/messages', { token: platformAdmin.token })).status, 403);
    assert.equal((await apiReq('/api/messages/health', { token: platformAdmin.token })).status, 403);

    // --- 2. POST /api/calls ---
    const beforeCalls = (await apiReq(`/api/calls?leadId=${testLeadId}`, { token: apexOwner.token })).data.length;

    // Spoofed identity / tenant / unexpected fields rejected with 400
    assert.equal(
      (
        await apiReq('/api/calls', {
          method: 'POST',
          token: apexRep.token,
          body: { leadId: testLeadId, outcome: 'Connected', duration: 30, repId: apexOwner.user.id }
        })
      ).status,
      400
    );
    // Oversized notes rejected (not silently truncated)
    assert.equal(
      (
        await apiReq('/api/calls', {
          method: 'POST',
          token: apexRep.token,
          body: { leadId: testLeadId, outcome: 'Connected', duration: 30, notes: 'a'.repeat(2001) }
        })
      ).status,
      400
    );
    // Unauthorized cross-team and cross-tenant call logging denied with 403
    assert.equal(
      (
        await apiReq('/api/calls', {
          method: 'POST',
          token: apexDelhiRep.token,
          body: { leadId: testLeadId, outcome: 'Connected', duration: 10 }
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiReq('/api/calls', {
          method: 'POST',
          token: zenithOwner.token,
          body: { leadId: testLeadId, outcome: 'Connected', duration: 10 }
        })
      ).status,
      403
    );
    // Verify rejected writes left DB call count untouched
    const afterRejectedCalls = (await apiReq(`/api/calls?leadId=${testLeadId}`, { token: apexOwner.token })).data.length;
    assert.equal(afterRejectedCalls, beforeCalls);

    // Authorized call logging succeeds with Idempotency-Key and binds repId to caller
    const callIdemKey = `comm-call-${randomUUID()}`;
    const okCall = await apiReq('/api/calls', {
      method: 'POST',
      token: apexRep.token,
      headers: { 'Idempotency-Key': callIdemKey },
      body: {
        leadId: testLeadId,
        outcome: 'Follow-up',
        duration: 42,
        notes: 'Synthetic security verification call',
        timestamp: '2026-12-08T08:00:00.000Z'
      }
    });
    assert.equal(okCall.status, 200, `Authorized POST /api/calls failed: ${JSON.stringify(okCall.data)}`);
    assert.equal(okCall.data.call.repId, apexRep.user.id);
    assert.equal(okCall.data.call.teamId, apexRep.user.teamId);

    // Replaying the same Idempotency-Key with a different payload conflicts with 409
    const callConflict = await apiReq('/api/calls', {
      method: 'POST',
      token: apexRep.token,
      headers: { 'Idempotency-Key': callIdemKey },
      body: {
        leadId: testLeadId,
        outcome: 'Interested',
        duration: 99,
        notes: 'Different payload'
      }
    });
    assert.equal(callConflict.status, 409);

    // --- 3. POST /api/messages & teamId attribution & hard DNC ---
    const beforeMsgs = (await apiReq(`/api/messages?leadId=${testLeadId}`, { token: apexOwner.token })).data.length;

    // Reject spoofed/unexpected fields
    assert.equal(
      (
        await apiReq('/api/messages', {
          method: 'POST',
          token: apexRep.token,
          body: { leadId: testLeadId, text: 'Hello', repId: apexOwner.user.id }
        })
      ).status,
      400
    );
    // Reject cross-tenant / cross-team writes
    assert.equal(
      (
        await apiReq('/api/messages', {
          method: 'POST',
          token: zenithOwner.token,
          body: { leadId: testLeadId, text: 'Cross tenant' }
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiReq('/api/messages', {
          method: 'POST',
          token: apexDelhiRep.token,
          body: { leadId: testLeadId, text: 'Cross team' }
        })
      ).status,
      403
    );
    // Hard DNC opt-out CANNOT be overridden even by Owner with overrideCompliance: true
    const hardDncOverride = await apiReq('/api/messages', {
      method: 'POST',
      token: apexOwner.token,
      body: { leadId: dncLeadId, text: 'Attempt override on DNC', overrideCompliance: true }
    });
    assert.equal(hardDncOverride.status, 403);
    assert.equal(hardDncOverride.data?.code, 'LEAD_OPTED_OUT');

    // Verify rejected writes left DB message count untouched
    const afterRejectedMsgs = (await apiReq(`/api/messages?leadId=${testLeadId}`, { token: apexOwner.token })).data.length;
    assert.equal(afterRejectedMsgs, beforeMsgs);

    // Owner messaging a team lead inherits lead.teamId so TL can see the message too
    const ownerMsgRes = await apiReq('/api/messages', {
      method: 'POST',
      token: apexOwner.token,
      body: { leadId: testLeadId, text: 'Owner follow-up message', channel: 'whatsapp' }
    });
    assert.equal(ownerMsgRes.status, 200, `Owner message failed: ${JSON.stringify(ownerMsgRes.data)}`);
    assert.equal(ownerMsgRes.data.repId, apexOwner.user.id);
    assert.equal(ownerMsgRes.data.teamId, apexRep.user.teamId);

    // Assigned rep (SELF) and Mumbai TL (TEAM) can both read historical messages on this lead
    const repMsgs = await apiReq(`/api/messages?leadId=${testLeadId}`, { token: apexRep.token });
    assert.equal(repMsgs.status, 200);
    assert.ok(repMsgs.data.some((m: any) => m.id === ownerMsgRes.data.id));
    const tlMsgs = await apiReq(`/api/messages?leadId=${testLeadId}`, { token: apexTL.token });
    assert.equal(tlMsgs.status, 200);
    assert.ok(tlMsgs.data.some((m: any) => m.id === ownerMsgRes.data.id));

    // --- 4. POST /api/messages/simulate-reply ---
    assert.equal(
      (
        await apiReq('/api/messages/simulate-reply', {
          method: 'POST',
          token: apexRep.token,
          body: { leadId: testLeadId, text: 'ok', spoof: true }
        })
      ).status,
      400
    );
    assert.equal(
      (
        await apiReq('/api/messages/simulate-reply', {
          method: 'POST',
          token: zenithOwner.token,
          body: { leadId: testLeadId, text: 'cross-tenant' }
        })
      ).status,
      403
    );

    // --- 5. POST /api/transcribe ---
    const validWebm = Buffer.from('1a45dfa300000000', 'hex').toString('base64');
    // Platform staff denied by enforceImpersonationForRawData + aiService
    assert.equal(
      (
        await apiReq('/api/transcribe', {
          method: 'POST',
          token: platformAdmin.token,
          body: { audioBase64: validWebm, mimeType: 'audio/webm' }
        })
      ).status,
      403
    );
    // Unexpected body/query parameters rejected with 400
    assert.equal(
      (
        await apiReq('/api/transcribe?extra=1', {
          method: 'POST',
          token: apexOwner.token,
          body: { audioBase64: validWebm, mimeType: 'audio/webm' }
        })
      ).status,
      400
    );
    assert.equal(
      (
        await apiReq('/api/transcribe', {
          method: 'POST',
          token: apexOwner.token,
          body: { audioBase64: validWebm, mimeType: 'audio/webm', tenantId: 'other' }
        })
      ).status,
      400
    );

    // --- 6. DP-SEC-001-B Support Tickets: strict schemas & rejected write immutability ---
    assert.equal(
      (
        await apiReq('/api/tickets', {
          method: 'POST',
          token: apexRep.token,
          body: { subject: 'Spoof attempt', userName: 'Admin', userRole: 'owner' }
        })
      ).status,
      400
    );

    const createdTicket = await apiReq('/api/tickets', {
      method: 'POST',
      token: apexRep.token,
      body: { subject: 'Synthetic immutability check', priority: 'Medium', leadId: testLeadId, initialMessage: 'Initial body' }
    });
    assert.equal(createdTicket.status, 200);
    const ticketId: string = createdTicket.data.id;

    // Rejected reply with spoofed sender/senderRole returns 400 and does NOT append a reply
    assert.equal(
      (
        await apiReq(`/api/tickets/${ticketId}/replies`, {
          method: 'POST',
          token: apexRep.token,
          body: { text: 'Spoofed reply', sender: 'CEO', senderRole: 'owner' }
        })
      ).status,
      400
    );
    // Rejected cross-tenant and cross-team writes return 403 and do NOT modify ticket
    assert.equal(
      (
        await apiReq(`/api/tickets/${ticketId}`, {
          method: 'PUT',
          token: zenithOwner.token,
          body: { status: 'Resolved' }
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiReq(`/api/tickets/${ticketId}/replies`, {
          method: 'POST',
          token: apexDelhiRep.token,
          body: { text: 'Cross-team reply' }
        })
      ).status,
      403
    );

    // Verify underlying ticket state & reply count remained completely unchanged
    const ticketsAfter = await apiReq('/api/tickets', { token: apexRep.token });
    assert.equal(ticketsAfter.status, 200);
    const storedTicket = ticketsAfter.data.find((t: any) => t.id === ticketId);
    assert.ok(storedTicket);
    assert.equal(storedTicket.status, 'Open');
    assert.equal(storedTicket.replies.length, 1);
    assert.equal(storedTicket.replies[0].sender, apexRep.user.name);
  } finally {
    // Restore original tenant compliance policy
    await apiReq('/api/compliance/rules', {
      method: 'PUT',
      token: apexOwner.token,
      body: { quietHoursEnabled: Boolean(origRules?.quietHoursEnabled ?? true) }
    });
  }
});
