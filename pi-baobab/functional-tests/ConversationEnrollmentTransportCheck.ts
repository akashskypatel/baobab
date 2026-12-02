import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { BACKEND_URL } from '../../src/api/backend.js';
import {
  activateConversationResourceCredential,
  getConversationEnrollmentStatus,
  issueConversationResourceCredential,
  PiSessionApiError,
  requestConversationEnrollmentChallenge,
  revokeConversationResourceCredential,
  type PiConversationEnrollmentStatusProof,
  type PiConversationEnrollmentIssueRequest,
  type PiConversationResourceRevocationProof,
} from '../../src/api/piSessions.js';

type CapturedRequest = {
  url: string;
  method: string | undefined;
  authorization: string | null;
  contentType: string | null;
  credentials: RequestCredentials | undefined;
  cache: RequestCache | undefined;
  redirect: RequestRedirect | undefined;
  body: unknown;
};

async function run(): Promise<void> {
  const originalFetch = globalThis.fetch;
  const responses: Response[] = [];
  const calls: CapturedRequest[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null;
    calls.push({
      url: typeof input === 'string' ? input : input.toString(),
      method: init?.method,
      authorization: headers.get('authorization'),
      contentType: headers.get('content-type'),
      credentials: init?.credentials,
      cache: init?.cache,
      redirect: init?.redirect,
      body,
    });
    const response = responses.shift();
    if (!response) throw new Error('mock_response_missing');
    return response;
  }) as typeof fetch;

  const queueJson = (value: unknown, status = 200): void => {
    responses.push(new Response(JSON.stringify(value), {
      status,
      headers: { 'content-type': 'application/json' },
    }));
  };
  const safeFailure = async (
    operation: () => Promise<unknown>,
    message: string,
    statusCode?: number,
    marker?: string,
  ): Promise<void> => {
    let caught: unknown;
    try {
      await operation();
    } catch (error) {
      caught = error;
    }
    assert.equal(caught instanceof PiSessionApiError, true, 'fixed transport error type');
    const error = caught as PiSessionApiError;
    assert.equal(error.message === message, true, 'fixed transport error message');
    if (statusCode !== undefined) assert.equal(error.statusCode === statusCode, true, 'safe status metadata');
    if (marker) assert.equal(error.message.includes(marker), false, 'response content is not exposed');
  };

  try {
    const capability = 'synthetic-browser-capability';
    const attemptId = randomUUID();
    const resourceId = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const expiresAtMs = Date.now() + 30_000;

    queueJson({ attemptId, expiresAtMs });
    const challenge = await requestConversationEnrollmentChallenge(capability);
    assert.equal(challenge.attemptId === attemptId, true);
    assert.equal(challenge.expiresAtMs === expiresAtMs, true);
    assert.equal(calls.length, 1, 'challenge request is sent once');
    assert.equal(calls[0].url === `${BACKEND_URL}/api/pi/conversation-enrollment/challenges`, true);
    assert.equal(calls[0].method === 'POST', true);
    assert.equal(calls[0].authorization === `Bearer ${capability}`, true);
    assert.equal(calls[0].contentType === 'application/json', true);
    assert.equal(calls[0].credentials === 'omit', true);
    assert.equal(calls[0].cache === 'no-store', true);
    assert.equal(calls[0].redirect === 'error', true);
    assert.equal(JSON.stringify(calls[0].body) === '{}', true);

    queueJson({ attemptId, resourceId, secret, expiresAtMs });
    const issueRequest = {
      attemptId: challenge.attemptId,
      enrollmentConsentVersion: 1 as const,
      conversationId: 'not-authority',
    } as PiConversationEnrollmentIssueRequest & { conversationId: string };
    const issued = await issueConversationResourceCredential(capability, issueRequest);
    assert.equal(issued.attemptId === attemptId, true);
    assert.equal(issued.resourceId === resourceId, true);
    assert.equal(issued.secret === secret, true);
    assert.equal(issued.expiresAtMs === expiresAtMs, true);
    assert.equal(calls.length, 2, 'issue request is sent once');
    assert.equal(calls[1].url === `${BACKEND_URL}/api/pi/conversation-enrollment/issue`, true);
    assert.equal(calls[1].authorization === `Bearer ${capability}`, true);
    assert.equal(calls[1].credentials === 'omit', true);
    assert.equal(calls[1].cache === 'no-store', true);
    assert.equal(calls[1].redirect === 'error', true);
    assert.equal(JSON.stringify(calls[1].body) === JSON.stringify({ attemptId, enrollmentConsentVersion: 1 }), true);

    queueJson({ status: 'activated' });
    assert.equal(await activateConversationResourceCredential(capability, issued), 'activated');
    assert.equal(calls.length, 3, 'activation request is sent once');
    assert.equal(calls[2].url === `${BACKEND_URL}/api/pi/conversation-enrollment/activate`, true);
    assert.equal(calls[2].authorization === `Bearer ${capability}`, true);
    assert.equal(calls[2].credentials === 'omit', true);
    assert.equal(calls[2].cache === 'no-store', true);
    assert.equal(calls[2].redirect === 'error', true);
    assert.equal(JSON.stringify(calls[2].body) === JSON.stringify({ attemptId, resourceId, secret }), true);

    const serverMarker = 'SYNTHETIC_SERVER_ERROR_MUST_NOT_ESCAPE';
    queueJson({ error: serverMarker }, 503);
    await safeFailure(() => requestConversationEnrollmentChallenge(capability),
      'Conversation enrollment request failed.', 503, serverMarker);
    assert.equal(calls.length, 4, 'HTTP failure is not retried');

    queueJson({ attemptId, expiresAtMs, extra: 'not-allowed' });
    await safeFailure(() => requestConversationEnrollmentChallenge(capability),
      'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 5, 'unexpected response fields are rejected once');

    queueJson({ attemptId, expiresAtMs: Number.MAX_SAFE_INTEGER + 1 });
    await safeFailure(() => requestConversationEnrollmentChallenge(capability),
      'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 6, 'unsafe expiry is rejected once');

    queueJson({ attemptId, expiresAtMs, padding: 'x'.repeat(3_000) });
    await safeFailure(() => requestConversationEnrollmentChallenge(capability),
      'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 7, 'oversized response is rejected once');

    const malformedMarker = 'SYNTHETIC_MALFORMED_BODY_MUST_NOT_ESCAPE';
    responses.push(new Response(`{"secret":"${malformedMarker}",`, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    await safeFailure(() => requestConversationEnrollmentChallenge(capability),
      'Conversation enrollment response is invalid.', undefined, malformedMarker);
    assert.equal(calls.length, 8, 'malformed JSON is not retried');

    queueJson({ attemptId, resourceId, secret: `${secret}=`, expiresAtMs });
    await safeFailure(() => issueConversationResourceCredential(capability, {
      attemptId,
      enrollmentConsentVersion: 1,
    }), 'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 9, 'noncanonical secret encoding is rejected once');

    queueJson({ status: 'activated', extra: 'not-allowed' });
    await safeFailure(() => activateConversationResourceCredential(capability, issued),
      'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 10, 'unexpected activation response fields are rejected once');

    const statusProof = { attemptId, resourceId, secret, projectId: 'not-authority' } as
      PiConversationEnrollmentStatusProof & { projectId: string };
    for (const status of ['pending', 'active', 'revoked', 'expired'] as const) {
      queueJson({ status });
      assert.equal(await getConversationEnrollmentStatus(statusProof), status);
      const call = calls[calls.length - 1];
      assert.equal(call.url === `${BACKEND_URL}/api/pi/conversation-enrollment/status`, true);
      assert.equal(call.method === 'POST', true);
      assert.equal(call.authorization, null, 'proof status uses no bearer header');
      assert.equal(call.credentials === 'omit', true);
      assert.equal(call.cache === 'no-store', true);
      assert.equal(call.redirect === 'error', true);
      assert.equal(JSON.stringify(call.body) === JSON.stringify({ attemptId, resourceId, secret }), true);
    }
    assert.equal(calls.length, 14, 'each status request is sent once');

    const statusMarker = 'SYNTHETIC_STATUS_ERROR_MUST_NOT_ESCAPE';
    queueJson({ status: 'unknown', error: statusMarker }, 500);
    await safeFailure(() => getConversationEnrollmentStatus(statusProof),
      'Conversation enrollment request failed.', 500, statusMarker);
    assert.equal(calls.length, 15, 'status error is not retried');
    assert.equal(calls[14].authorization, null, 'status error request has no bearer header');

    queueJson({ status: 'unknown' });
    await safeFailure(() => getConversationEnrollmentStatus(statusProof),
      'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 16, 'invalid status is rejected once');

    const revocationProof = { resourceId, secret, conversationId: 'not-authority' } as
      PiConversationResourceRevocationProof & { conversationId: string };
    queueJson({ status: 'revoked' });
    assert.equal(await revokeConversationResourceCredential(revocationProof), 'revoked');
    assert.equal(calls.length, 17, 'resource revoke request is sent once');
    assert.equal(calls[16].url === `${BACKEND_URL}/api/pi/conversation-enrollment/revoke`, true);
    assert.equal(calls[16].method === 'POST', true);
    assert.equal(calls[16].authorization, null, 'resource proof uses no bearer header');
    assert.equal(calls[16].credentials === 'omit', true);
    assert.equal(calls[16].cache === 'no-store', true);
    assert.equal(calls[16].redirect === 'error', true);
    assert.equal(JSON.stringify(calls[16].body) === JSON.stringify({ resourceId, secret }), true,
      'only the resource proof is sent');

    await safeFailure(() => revokeConversationResourceCredential({ resourceId, secret: 'invalid' }),
      'Conversation resource revocation proof is invalid.');
    assert.equal(calls.length, 17, 'invalid local proof sends no request');

    queueJson({ status: 'revoked', resourceId });
    await safeFailure(() => revokeConversationResourceCredential({ resourceId, secret }),
      'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 18, 'extra response fields are rejected once');

    queueJson({ status: 'active' });
    await safeFailure(() => revokeConversationResourceCredential({ resourceId, secret }),
      'Conversation enrollment response is invalid.');
    assert.equal(calls.length, 19, 'wrong response status is rejected once');

    const revokeMarker = 'SYNTHETIC_REVOKE_ERROR_MUST_NOT_ESCAPE';
    queueJson({ error: revokeMarker }, 401);
    await safeFailure(() => revokeConversationResourceCredential({ resourceId, secret }),
      'Conversation enrollment request failed.', 401, revokeMarker);
    assert.equal(calls.length, 20, 'revoke error is not retried');
    assert.equal(calls[19].authorization, null, 'revoke error request has no bearer header');
    assert.equal(responses.length, 0, 'all mocked responses were consumed');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().then(() => process.stdout.write('PASS ConversationEnrollmentTransportCheck\n'));
