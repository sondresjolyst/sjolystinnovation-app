import type { LegalPage } from '@sjolystinnovation/app-kit/legal';
import { apiBaseUrl, type LegalDocKey } from '@/lib/treeclicker';

/** The text changes a few times a year, so an hour is short enough and keeps the API quiet. */
export const LEGAL_REVALIDATE = 3600;

export class LegalUnavailableError extends Error {
    constructor(key: string, status?: number, options?: ErrorOptions) {
        super(`The ${key} text is not available from the API${status ? ` (${status})` : ''}.`, options);
        this.name = 'LegalUnavailableError';
    }
}

/**
 * Reads the English text from the API. Next caches the answer for an hour and keeps serving the last
 * good page when a refresh fails. An unreachable API, an error answer and a missing text all throw,
 * so a failure is never cached as a page.
 */
export async function getLegalDocument(key: LegalDocKey): Promise<LegalPage> {
    const base = apiBaseUrl();
    if (!base) throw new LegalUnavailableError(key);

    let response: Response;
    try {
        response = await fetch(`${base}/api/content/legal/${key}?locale=en`, { next: { revalidate: LEGAL_REVALIDATE } });
    } catch (cause) {
        throw new LegalUnavailableError(key, undefined, { cause });
    }
    if (!response.ok) throw new LegalUnavailableError(key, response.status);

    const page = (await response.json().catch(() => null)) as Partial<LegalPage> | null;
    if (!page || typeof page.title !== 'string' || typeof page.bodyMarkdown !== 'string') throw new LegalUnavailableError(key);
    return page as LegalPage;
}
