import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../lib/api-client';

describe('API availability during sign-in', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('recovers from a temporary gateway failure on provider discovery', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ success: true, data: { googleEnabled: true } }));
    const result = new ApiClient({ fetchImpl }).getAuthProviders();
    await vi.advanceTimersByTimeAsync(1500);
    await expect(result).resolves.toEqual({ googleEnabled: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('reports network failure without resubmitting registration', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = new ApiClient({ fetchImpl });
    await expect(
      client.register({
        name: 'Test User',
        email: 'test@example.com',
        password: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      message: expect.stringContaining('Check your connection'),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
