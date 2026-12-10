import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, stores } from '@dukaanmitra/database';
import { detectCustomerLanguage } from '../src/agent/language.js';
import { buildApp } from '../src/app.js';
import { McpClientManager } from '../src/mcp/client/manager.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);
const hasGemini = Boolean(
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here',
);

describe('Language detection across 20 representative customer utterances', () => {
  const cases: Array<{ text: string; expected: string; prev?: 'english' | 'hinglish' | 'hindi' }> = [
    { text: 'I need two Maggi packets.', expected: 'english' },
    { text: 'Bhaiya, I need two Maggi packets and one litre of milk.', expected: 'english' },
    { text: 'Do you have Parle-G biscuits in stock?', expected: 'english' },
    { text: 'Please remove Maggi and calculate my bill.', expected: 'english' },
    { text: 'Yes, confirm the order and pay via UPI.', expected: 'english' },
    { text: 'Give me the same items I bought last Sunday.', expected: 'english' },
    { text: 'Bhaiya, do Maggi dena.', expected: 'hinglish' },
    { text: 'Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha.', expected: 'hinglish' },
    { text: 'Usi brand ka bada packet dena.', expected: 'hinglish' },
    { text: 'Actually Maggi nahi chahiye, remove kar do.', expected: 'hinglish' },
    { text: 'Haan Bourbon daal do aur bill bana do.', expected: 'hinglish' },
    { text: 'Kitna hua total? UPI se karunga.', expected: 'hinglish' },
    { text: 'Kal jaisa hi order laga do.', expected: 'hinglish' },
    { text: 'मुझे दो मैगी चाहिए।', expected: 'hindi' },
    { text: 'मुझे दो मैगी और एक लीटर दूध चाहिए।', expected: 'hindi' },
    { text: 'क्या आपके पास Parle-G बिस्कुट है?', expected: 'hindi' },
    { text: 'हाँ, मेरा ऑर्डर कन्फर्म कर दीजिए।', expected: 'hindi' },
    { text: 'ಎರಡು ಮ್ಯಾಗಿ ಮತ್ತು ಒಂದು ಲೀಟರ್ ಹಾಲು ಕೊಡಿ.', expected: 'kannada' },
    { text: 'ಒಟ್ಟು ಬಿಲ್ ಎಷ್ಟು ಆಯಿತು?', expected: 'kannada' },
    { text: '2', expected: 'english', prev: 'english' },
  ];

  it.each(cases)('detects $expected for "$text"', ({ text, expected, prev }) => {
    const res = detectCustomerLanguage(text, prev);
    expect(res.language).toBe(expected);
  });
});

describe.skipIf(!hasDb || !hasGemini)(
  'Live Gemini response language consistency (TEST A)',
  () => {
    let app: FastifyInstance;
    let mcpClient: McpClientManager;
    let authCookie: string;
    let storeId: string;

    beforeAll(async () => {
      app = await buildApp();
      await app.listen({ port: 0, host: '127.0.0.1' });
      const addr = app.server.address();
      if (!addr || typeof addr === 'string') throw new Error('Port bind failed');

      mcpClient = new McpClientManager(`http://127.0.0.1:${addr.port}`, app.env.SESSION_SECRET);
      await mcpClient.connectAll();
      app.mcpClientManager = mcpClient;

      const [store] = await app.dbConn.db
        .select()
        .from(stores)
        .where(eq(stores.slug, 'sharma-kirana'))
        .limit(1);
      storeId = store!.id;

      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/demo-login',
        payload: { role: 'owner' },
      });
      authCookie = Array.isArray(loginRes.headers['set-cookie'])
        ? loginRes.headers['set-cookie'][0]!
        : loginRes.headers['set-cookie']!;
    }, 30_000);

    afterAll(async () => {
      await mcpClient?.close();
      await app?.close();
    });

    it('replies in natural English (not Hinglish) when customer speaks English', async () => {
      const convRes = await app.inject({
        method: 'POST',
        url: '/api/v1/chat/conversations',
        headers: { cookie: authCookie },
        payload: {},
      });
      const convId = convRes.json().conversation.id as string;

      const msgRes = await app.inject({
        method: 'POST',
        url: `/api/v1/chat/conversations/${convId}/messages`,
        headers: { cookie: authCookie },
        payload: { content: 'I need two Maggi packets.' },
      });

      expect(msgRes.statusCode).toBe(200);
      const body = msgRes.json();
      expect(body.detectedLanguage).toBe('english');
      const reply = String(body.assistantMessage.content).toLowerCase();
      expect(reply).not.toMatch(/\b(dena|chahiye|aapka|kar do|kardo|bhaiya|haan)\b/);
    }, 30_000);

    it('replies in Devanagari Hindi when customer writes Hindi', async () => {
      const convRes = await app.inject({
        method: 'POST',
        url: '/api/v1/chat/conversations',
        headers: { cookie: authCookie },
        payload: {},
      });
      const convId = convRes.json().conversation.id as string;

      const msgRes = await app.inject({
        method: 'POST',
        url: `/api/v1/chat/conversations/${convId}/messages`,
        headers: { cookie: authCookie },
        payload: { content: 'मुझे दो मैगी चाहिए।' },
      });

      expect(msgRes.statusCode).toBe(200);
      const body = msgRes.json();
      expect(body.detectedLanguage).toBe('hindi');
      expect(/[\u0900-\u097F]/.test(body.assistantMessage.content)).toBe(true);
    }, 30_000);
  },
);
