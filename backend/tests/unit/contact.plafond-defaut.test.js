/* Sans CONTACT_EMAIL_DAILY_CAP, l'avis de contact est retenu à partir du
   vingtième envoyé dans la journée. Le compte lui-même est éprouvé contre la
   base : integration/contact.plafond.test.js. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const compter = vi.hoisted(() => vi.fn());

vi.mock('../../src/config/database.js', () => ({ prisma: { emailLog: { count: compter } } }));

const { avisDeContactRetenu } = await import('../../src/services/publicEmailGuard.service.js');

beforeEach(() => {
  delete process.env.CONTACT_EMAIL_DAILY_CAP;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('Plafond par défaut des avis de contact', () => {
  it('laisse partir le vingtième avis et retient le vingt et unième', async () => {
    compter.mockResolvedValue(19);
    expect(await avisDeContactRetenu()).toBe(false);

    compter.mockResolvedValue(20);
    expect(await avisDeContactRetenu()).toBe(true);
  });
});
