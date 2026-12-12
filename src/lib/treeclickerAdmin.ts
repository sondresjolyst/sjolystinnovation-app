export type AdminDoc = 'terms' | 'privacy';

export type SignInOutcome =
    | { kind: 'signed-in'; token: string }
    | { kind: 'wrong-credentials' }
    | { kind: 'too-many'; waitSeconds: number | null }
    | { kind: 'locked'; waitSeconds: number | null }
    | { kind: 'offline' }
    | { kind: 'not-admin' }
    | { kind: 'failed' };

export type AcceptanceOutcome =
    | { kind: 'asked'; effectiveFrom: string; matches: boolean | null }
    | { kind: 'too-many'; waitSeconds: number | null }
    | { kind: 'offline' }
    | { kind: 'not-admin' }
    | { kind: 'signed-out' }
    | { kind: 'failed' };

export type LegalPage = { key: string; locale: string; title: string; bodyMarkdown: string; updatedAt: string; version: string };
export type RevisionSummary = { id: number; savedAt: string; title: string };
export type Revision = RevisionSummary & { key: string; locale: string; bodyMarkdown: string; savedBy: string | null };

const REQUEST_TIMEOUT_MS = 30_000;
const LEGAL = '/api/content/legal';

async function call(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        return await fetch(url, { ...init, signal: controller.signal, cache: 'no-store', credentials: 'omit' });
    } finally {
        clearTimeout(timer);
    }
}

async function bodyOf(response: Response): Promise<unknown> {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

function waitSeconds(response: Response): number | null {
    const seconds = Number(response.headers.get('retry-after'));
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Signs in and checks the admin route. The token is handed back only when that route answers 200. */
export async function signIn(apiUrl: string, email: string, password: string): Promise<SignInOutcome> {
    let token: string;
    try {
        const login = await call(`${apiUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, password }),
        });

        if (!login.ok) {
            if (login.status === 429) return { kind: 'too-many', waitSeconds: waitSeconds(login) };
            const code = ((await bodyOf(login)) as { code?: unknown } | null)?.code;
            if (login.status === 401 && code === 'invalidCredentials') return { kind: 'wrong-credentials' };
            if (login.status === 401 && code === 'lockedOut') return { kind: 'locked', waitSeconds: waitSeconds(login) };
            if (login.status === 400) return { kind: 'wrong-credentials' };
            return { kind: 'failed' };
        }

        const received = ((await bodyOf(login)) as { token?: unknown } | null)?.token;
        if (typeof received !== 'string' || received === '') return { kind: 'failed' };
        token = received;

        const check = await call(`${apiUrl}${LEGAL}`, { method: 'GET', headers: bearer(token) });
        if (check.ok) return { kind: 'signed-in', token };
        if (check.status === 403) return { kind: 'not-admin' };
        if (check.status === 429) return { kind: 'too-many', waitSeconds: waitSeconds(check) };
        return { kind: 'failed' };
    } catch {
        return { kind: 'offline' };
    }
}

/** The error the editor shows under a field or in a toast. The thrown text is plain English, never the server's own text. */
class AdminCallError extends Error {
    fieldErrorDetails?: Record<string, Array<{ message: string; code?: string; limit?: number }>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Reads an ASP.NET validation problem into the shape the editor reads: `{ title: [{ message, code, limit }] }`. */
function fieldErrorDetails(body: unknown): AdminCallError['fieldErrorDetails'] {
    if (!isRecord(body) || !isRecord(body.errors)) return undefined;
    const codes = isRecord(body.codes) ? body.codes : {};
    const limits = isRecord(body.limits) ? body.limits : {};
    const details: NonNullable<AdminCallError['fieldErrorDetails']> = {};
    for (const [key, value] of Object.entries(body.errors)) {
        const messages = Array.isArray(value) ? value : [value];
        const fieldCodes = Array.isArray(codes[key]) ? (codes[key] as unknown[]) : [codes[key]];
        const limit = Array.isArray(limits[key]) ? (limits[key] as unknown[])[0] : limits[key];
        const list = messages.flatMap((message, index) => {
            if (typeof message !== 'string' || message === '') return [];
            const code = fieldCodes[index];
            return [{ message, ...(typeof code === 'string' ? { code } : {}), ...(typeof limit === 'number' ? { limit } : {}) }];
        });
        if (list.length > 0) details[key.charAt(0).toLowerCase() + key.slice(1)] = list;
    }
    return Object.keys(details).length > 0 ? details : undefined;
}

export function waitText(seconds: number | null): string {
    if (seconds === null) return 'Wait a while and try again.';
    if (seconds < 60) return `Wait ${seconds} ${seconds === 1 ? 'second' : 'seconds'} and try again.`;
    const minutes = Math.ceil(seconds / 60);
    return `Wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} and try again.`;
}

/**
 * The calls of the legal pages editor, straight from the browser to the game API. A 401 calls
 * `onSignedOut` before the call throws, so the page can drop the token.
 */
export function createLegalService(apiUrl: string, token: string, onSignedOut: () => void) {
    async function run(path: string, init: RequestInit = {}): Promise<unknown> {
        let response: Response;
        try {
            response = await call(`${apiUrl}${path}`, { ...init, headers: { ...bearer(token), ...(init.headers as Record<string, string> | undefined) } });
        } catch {
            throw new AdminCallError('We could not reach the server. Check your connection and try again.');
        }
        if (response.ok) return response.json();

        if (response.status === 401) {
            onSignedOut();
            throw new AdminCallError('Your sign-in ended. Sign in again.');
        }
        if (response.status === 403) throw new AdminCallError('This account is not an admin.');
        if (response.status === 429) throw new AdminCallError(`Too many requests. ${waitText(waitSeconds(response))}`);

        const failure = new AdminCallError('Something went wrong. Try again.');
        if (response.status === 400) failure.fieldErrorDetails = fieldErrorDetails(await bodyOf(response));
        throw failure;
    }

    const base = (key: string, locale: string) => `${LEGAL}/${encodeURIComponent(key)}/${encodeURIComponent(locale)}`;

    return {
        keys: ['terms', 'privacy'] as const,
        listAll: () => run(LEGAL) as Promise<LegalPage[]>,
        save: (page: { key: string; locale: string; title: string; bodyMarkdown: string }) =>
            run(base(page.key, page.locale), {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ title: page.title, bodyMarkdown: page.bodyMarkdown }),
            }),
        listRevisions: (key: string, locale: string) => run(`${base(key, locale)}/revisions`) as Promise<RevisionSummary[]>,
        getRevision: (key: string, locale: string, id: number) => run(`${base(key, locale)}/revisions/${encodeURIComponent(String(id))}`) as Promise<Revision>,
    };
}

/**
 * Asks every player to accept the page again, then reads the stored page to see whether the version
 * in the answer is the stored one. `matches` is null when that read did not work.
 */
export async function requireAcceptance(apiUrl: string, token: string, key: AdminDoc): Promise<AcceptanceOutcome> {
    let answer: { version?: unknown; effectiveFrom?: unknown };
    try {
        const response = await call(`${apiUrl}/api/admin/legal/${key}/require-acceptance`, { method: 'POST', headers: bearer(token) });
        if (response.status === 401) return { kind: 'signed-out' };
        if (response.status === 403) return { kind: 'not-admin' };
        if (response.status === 429) return { kind: 'too-many', waitSeconds: waitSeconds(response) };
        if (!response.ok) return { kind: 'failed' };
        answer = ((await bodyOf(response)) as typeof answer | null) ?? {};
    } catch {
        return { kind: 'offline' };
    }
    if (typeof answer.effectiveFrom !== 'string') return { kind: 'failed' };

    let matches: boolean | null = null;
    try {
        const read = await call(`${apiUrl}${LEGAL}`, { method: 'GET', headers: bearer(token) });
        if (read.status === 401) return { kind: 'signed-out' };
        if (read.ok) {
            const stored = ((await bodyOf(read)) as LegalPage[] | null)?.find(page => page.key === key && page.locale === 'en');
            if (stored) matches = String(stored.version) === String(answer.version);
        }
    } catch {
        matches = null;
    }
    return { kind: 'asked', effectiveFrom: answer.effectiveFrom, matches };
}
