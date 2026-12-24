import { describe, expect, it } from 'vitest';
import { createBridgeApi } from '../../src/extension/api.js';

describe('createBridgeApi', () => {
  it('sends Authorization Bearer token and exposes all panel methods', async () => {
    const calls: Array<{ url: string; auth: string | null; method: string }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        auth: new Headers(init?.headers).get('Authorization'),
        method: init?.method ?? 'GET',
      });
      return new Response(JSON.stringify({ identities: [] }), { status: 200 });
    };

    const api = createBridgeApi({ baseUrl: 'http://127.0.0.1:43120', token: 'tok-abc', fetchImpl });
    for (const method of [
      'openDoc',
      'listIdentities',
      'saveIdentity',
      'deleteIdentity',
      'listSessions',
      'createSession',
      'stopSession',
      'runAgent',
      'listProposals',
      'updateProposal',
      'deleteProposal',
      'postProposal',
      'setWatcher',
      'subscribe',
    ] as const) {
      expect(typeof api[method]).toBe('function');
    }

    await api.listIdentities();
    expect(calls[0]).toEqual({
      url: 'http://127.0.0.1:43120/api/v1/identities',
      auth: 'Bearer tok-abc',
      method: 'GET',
    });
  });

  it('surfaces 401 pairing errors clearly', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ error: 'Invalid or missing bearer pairing token' }), {
        status: 401,
      });

    const api = createBridgeApi({ baseUrl: 'http://127.0.0.1:43120', token: 'bad', fetchImpl });
    await expect(api.listIdentities()).rejects.toThrow(/pairing token/i);
  });

  it('surfaces Fastify 500 message (e.g. expired gcloud ADC) instead of generic Internal Server Error', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          statusCode: 500,
          error: 'Internal Server Error',
          message:
            'Google ADC token unavailable. Run: gcloud auth login --update-adc --enable-gdrive-access',
        }),
        { status: 500 },
      );

    const api = createBridgeApi({ baseUrl: 'http://127.0.0.1:43120', token: 'ok', fetchImpl });
    await expect(api.openDoc('https://docs.google.com/document/d/abc/edit')).rejects.toThrow(
      /gcloud auth login/,
    );
  });
});
