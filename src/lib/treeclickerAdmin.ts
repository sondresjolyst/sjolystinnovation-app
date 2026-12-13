import type { SiteSettings } from '@sjolystinnovation/app-kit/api';

export type AdminDoc = 'terms' | 'privacy';

/** What can go wrong with a call after sign-in. */
export type CallFailure =
    | { kind: 'too-many'; waitSeconds: number | null }
    | { kind: 'offline' }
    | { kind: 'not-admin' }
    | { kind: 'signed-out' }
    | { kind: 'failed' };

export type SignInOutcome =
    | { kind: 'signed-in'; token: string; refreshToken: string }
    | { kind: 'wrong-credentials' }
    | { kind: 'too-many'; waitSeconds: number | null }
    | { kind: 'locked'; waitSeconds: number | null }
    | { kind: 'offline' }
    | { kind: 'not-admin' }
    | { kind: 'failed' };

export type SavedAtOutcome = { kind: 'read'; savedAt: string } | CallFailure;
export type AcceptanceOutcome = { kind: 'asked' } | CallFailure;

export type LegalPage = { key: string; locale: string; title: string; bodyMarkdown: string; updatedAt: string; version: string };
export type RevisionSummary = { id: number; savedAt: string; title: string };
export type Revision = RevisionSummary & { key: string; locale: string; bodyMarkdown: string; savedBy: string | null };

const REQUEST_TIMEOUT_MS = 30_000;
const LEGAL = '/api/content/legal';
const SETTINGS = '/api/settings';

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

/**
 * Ends the sign-in on the server. Best effort: it never throws, never shows anything and nothing
 * waits for it.
 */
export function logout(apiUrl: string, refreshToken: string): void {
    if (!refreshToken) return;
    void call(`${apiUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
    }).catch(() => {});
}

/**
 * Signs in and checks the admin route. The tokens are handed back only when that route answers 200.
 * When the check fails, the new sign-in is ended on the server again.
 */
export async function signIn(apiUrl: string, email: string, password: string): Promise<SignInOutcome> {
    let token: string;
    let refreshToken = '';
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

        const answer = (await bodyOf(login)) as { token?: unknown; refreshToken?: unknown } | null;
        if (typeof answer?.token !== 'string' || answer.token === '') return { kind: 'failed' };
        token = answer.token;
        if (typeof answer.refreshToken === 'string') refreshToken = answer.refreshToken;
    } catch {
        return { kind: 'offline' };
    }

    let outcome: SignInOutcome;
    try {
        const check = await call(`${apiUrl}${LEGAL}`, { method: 'GET', headers: bearer(token) });
        if (check.ok) return { kind: 'signed-in', token, refreshToken };
        if (check.status === 403) outcome = { kind: 'not-admin' };
        else if (check.status === 429) outcome = { kind: 'too-many', waitSeconds: waitSeconds(check) };
        else outcome = { kind: 'failed' };
    } catch {
        outcome = { kind: 'offline' };
    }
    logout(apiUrl, refreshToken);
    return outcome;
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

const SIGN_IN_ENDED = 'Your sign-in ended. Sign in again.';
const NOT_REACHED = 'We could not reach the server. Check your connection and try again.';
const NOT_KNOWN_SAVED = 'We do not know if the page was saved. Reload the page and check.';
const NOT_KNOWN_SAVED_SETTINGS = 'We do not know if the company details were saved. Reload the page and check.';
const WENT_WRONG = 'Something went wrong. Try again.';

/**
 * Makes the call runner of the admin services. The token is read from `getToken` at call time. A 401
 * calls `onSignedOut` with the token that was used, before the call throws, so the page can drop that
 * token and keep everything else.
 */
function createRunner(apiUrl: string, getToken: () => string | null, onSignedOut: (usedToken: string) => void) {
    return async function run(path: string, init: RequestInit = {}, lost = NOT_REACHED): Promise<unknown> {
        const token = getToken();
        if (token === null) throw new AdminCallError(SIGN_IN_ENDED);
        let response: Response;
        try {
            response = await call(`${apiUrl}${path}`, { ...init, headers: { ...bearer(token), ...(init.headers as Record<string, string> | undefined) } });
        } catch {
            throw new AdminCallError(lost);
        }
        if (response.ok) {
            try {
                return await response.json();
            } catch {
                throw new AdminCallError(WENT_WRONG);
            }
        }

        if (response.status === 401) {
            onSignedOut(token);
            throw new AdminCallError(SIGN_IN_ENDED);
        }
        if (response.status === 403) throw new AdminCallError('This account is not an admin.');
        if (response.status === 429) throw new AdminCallError(`Too many requests. ${waitText(waitSeconds(response))}`);

        const failure = new AdminCallError(WENT_WRONG);
        if (response.status === 400) failure.fieldErrorDetails = fieldErrorDetails(await bodyOf(response));
        throw failure;
    };
}

/**
 * The calls of the company settings form, straight from the browser to the game API. They read and
 * write the settings at `/api/settings`, which only an admin may use.
 */
export function createSettingsService(apiUrl: string, getToken: () => string | null, onSignedOut: (usedToken: string) => void) {
    const run = createRunner(apiUrl, getToken, onSignedOut);
    return {
        get: () => run(SETTINGS) as Promise<SiteSettings>,
        update: (settings: SiteSettings) =>
            run(
                SETTINGS,
                {
                    method: 'PUT',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(settings),
                },
                NOT_KNOWN_SAVED_SETTINGS,
            ) as Promise<SiteSettings>,
    };
}

/**
 * The calls of the legal pages editor, straight from the browser to the game API. `onLoaded` is
 * called when the pages have been listed.
 */
export function createLegalService(apiUrl: string, getToken: () => string | null, onSignedOut: (usedToken: string) => void, onLoaded: () => void = () => {}) {
    const run = createRunner(apiUrl, getToken, onSignedOut);

    const base = (key: string, locale: string) => `${LEGAL}/${encodeURIComponent(key)}/${encodeURIComponent(locale)}`;

    return {
        keys: ['terms', 'privacy'] as const,
        listAll: async () => {
            const pages = (await run(LEGAL)) as LegalPage[];
            onLoaded();
            return pages;
        },
        save: (page: { key: string; locale: string; title: string; bodyMarkdown: string }) =>
            run(
                base(page.key, page.locale),
                {
                    method: 'PUT',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ title: page.title, bodyMarkdown: page.bodyMarkdown }),
                },
                NOT_KNOWN_SAVED,
            ),
        listRevisions: (key: string, locale: string) => run(`${base(key, locale)}/revisions`) as Promise<RevisionSummary[]>,
        getRevision: (key: string, locale: string, id: number) => run(`${base(key, locale)}/revisions/${encodeURIComponent(String(id))}`) as Promise<Revision>,
    };
}

function failureOf(response: Response): CallFailure {
    if (response.status === 401) return { kind: 'signed-out' };
    if (response.status === 403) return { kind: 'not-admin' };
    if (response.status === 429) return { kind: 'too-many', waitSeconds: waitSeconds(response) };
    return { kind: 'failed' };
}

/** Reads when the stored English page was last saved, for the confirm step. */
export async function readSavedAt(apiUrl: string, token: string, key: AdminDoc): Promise<SavedAtOutcome> {
    try {
        const response = await call(`${apiUrl}${LEGAL}`, { method: 'GET', headers: bearer(token) });
        if (!response.ok) return failureOf(response);
        const list = await bodyOf(response);
        const page = Array.isArray(list) ? (list as LegalPage[]).find(p => p?.key === key && p.locale === 'en') : undefined;
        return typeof page?.updatedAt === 'string' && parseTimestamp(page.updatedAt) ? { kind: 'read', savedAt: page.updatedAt } : { kind: 'failed' };
    } catch {
        return { kind: 'offline' };
    }
}

/** Asks every player to accept the page again. */
export async function requireAcceptance(apiUrl: string, token: string, key: AdminDoc): Promise<AcceptanceOutcome> {
    try {
        const response = await call(`${apiUrl}/api/admin/legal/${key}/require-acceptance`, { method: 'POST', headers: bearer(token) });
        return response.ok ? { kind: 'asked' } : failureOf(response);
    } catch {
        return { kind: 'offline' };
    }
}

/**
 * Reads a time from the API, such as `2026-10-19T12:34:56.123456Z`. Fractions beyond milliseconds
 * are cut, and a time with no zone is read as UTC. Gives null for anything that is not a time.
 */
export function parseTimestamp(value: string): Date | null {
    const trimmed = value.replace(/(\.\d{3})\d+/, '$1');
    const date = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed) ? trimmed : `${trimmed}Z`);
    return Number.isNaN(date.getTime()) ? null : date;
}
