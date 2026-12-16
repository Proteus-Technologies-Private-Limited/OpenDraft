import { describe, it, expect, beforeEach, vi } from 'vitest';
import { looksLikeEmail } from '../utils/emailAddress';

/**
 * A writer who typed a comma for a dot in their email was told only
 * "Invalid input" by the sign-in form, with nothing to say which field was
 * wrong. The app now refuses a plainly malformed address before sending it,
 * and turns the server's bare refusal into words about what to fix.
 */

const fetchMock = vi.fn();
vi.mock('./platform', () => ({
  platformFetch: (...a: unknown[]) => fetchMock(...a),
}));
vi.mock('../config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../config')>()),
  getApiBase: () => 'https://cloud.test/api',
}));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const INVALID_EMAIL = /email address doesn't look right/;
const INVALID_DETAILS = /Check the email address and password/;

describe('sign-in errors', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
  });

  it('tells plausible addresses from typos', () => {
    for (const ok of ['writer@example.com', ' writer@example.co.uk ', 'a.b+c@mail.example.org']) {
      expect(looksLikeEmail(ok)).toBe(true);
    }
    for (const bad of ['writer,name@example.com', 'writer@example,com', 'writer example@example.com',
      'writer@example', 'writerexample.com', 'writer@@example.com', 'writer@.example.com', 'writer@example..com', '']) {
      expect(looksLikeEmail(bad)).toBe(false);
    }
  });

  it('refuses a comma in the address before sending it, and says why', async () => {
    const { collabAuthApi } = await import('./collabAuth');
    await expect(collabAuthApi.login('writer,name@example.com', 'secret')).rejects.toThrow(INVALID_EMAIL);
    await expect(collabAuthApi.register('writer@example,com', 'Secret123', 'Writer')).rejects.toThrow(INVALID_EMAIL);
    await expect(collabAuthApi.forgotPassword('writer@example')).rejects.toThrow(INVALID_EMAIL);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the address without the spaces around it', async () => {
    fetchMock.mockResolvedValue(json(200, { message: 'sent' }));
    const { collabAuthApi } = await import('./collabAuth');
    await collabAuthApi.forgotPassword('  writer@example.com ');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: 'writer@example.com' });
  });

  it("turns the server's bare \"Invalid input\" into which field to fix", async () => {
    const { collabAuthApi } = await import('./collabAuth');
    fetchMock.mockResolvedValueOnce(json(400, { error: 'Invalid input', details: { email: ['Invalid email'] } }));
    await expect(collabAuthApi.register('writer@example.com', 'Secret123', 'Writer')).rejects.toThrow(INVALID_EMAIL);
    fetchMock.mockResolvedValueOnce(json(400, { error: 'Invalid input' }));
    await expect(collabAuthApi.login('writer@example.com', 'secret')).rejects.toThrow(INVALID_DETAILS);
    // Other refusals keep the server's own words.
    fetchMock.mockResolvedValueOnce(json(401, { error: 'Invalid email or password' }));
    await expect(collabAuthApi.login('writer@example.com', 'wrong')).rejects.toThrow('Invalid email or password');
  });
});
