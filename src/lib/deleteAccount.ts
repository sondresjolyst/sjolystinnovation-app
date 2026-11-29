export type Outcome =
    | { kind: 'deleted' }
    | { kind: 'wrong-credentials' }
    | { kind: 'too-many'; waitSeconds: number | null; afterLogin: boolean }
    | { kind: 'locked'; waitSeconds: number | null }
    | { kind: 'offline'; afterLogin: boolean }
    | { kind: 'blocked' }
    | { kind: 'failed'; afterLogin: boolean };

const REQUEST_TIMEOUT_MS = 30_000;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_IDENTIFIER = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier';

/** The user id is in the `sub` claim of the access token and must be a GUID. The token is only read, never checked here. */
export function userIdFromToken(token: string): string | null {
    try {
        const payload = token.split('.')[1];
        if (!payload) return null;
        const base64 = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
        const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64), c => c.charCodeAt(0)))) as Record<string, unknown>;
        const id = claims.sub ?? claims[NAME_IDENTIFIER];
        return typeof id === 'string' && GUID.test(id) ? id : null;
    } catch {
        return null;
    }
}

async function call(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        return await fetch(url, { ...init, signal: controller.signal, cache: 'no-store', credentials: 'omit' });
    } finally {
        clearTimeout(timer);
    }
}

async function codeOf(response: Response): Promise<string | null> {
    try {
        const body: unknown = await response.json();
        const code = (body as { code?: unknown } | null)?.code;
        return typeof code === 'string' ? code : null;
    } catch {
        return null;
    }
}

function waitSeconds(response: Response): number | null {
    const seconds = Number(response.headers.get('retry-after'));
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
}

/**
 * Signs in and deletes the account, straight from the browser to the game API. The token lives in
 * this function only and is dropped when it returns.
 */
export async function deleteAccount(apiUrl: string, email: string, password: string): Promise<Outcome> {
    let token: string;
    try {
        const login = await call(`${apiUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, password }),
        });

        if (!login.ok) {
            if (login.status === 429) return { kind: 'too-many', waitSeconds: waitSeconds(login), afterLogin: false };
            const code = await codeOf(login);
            if (login.status === 401 && code === 'invalidCredentials') return { kind: 'wrong-credentials' };
            if (login.status === 401 && code === 'lockedOut') return { kind: 'locked', waitSeconds: waitSeconds(login) };
            if (login.status === 400) return { kind: 'wrong-credentials' };
            return { kind: 'failed', afterLogin: false };
        }

        const answer: unknown = await login.json();
        const received = (answer as { token?: unknown } | null)?.token;
        if (typeof received !== 'string') return { kind: 'failed', afterLogin: false };
        token = received;
    } catch {
        return { kind: 'offline', afterLogin: false };
    }

    const id = userIdFromToken(token);
    if (!id) return { kind: 'failed', afterLogin: true };

    try {
        const removal = await call(`${apiUrl}/api/users/${encodeURIComponent(id)}/account`, {
            method: 'DELETE',
            headers: { authorization: `Bearer ${token}` },
        });

        if (removal.ok) return { kind: 'deleted' };
        if (removal.status === 429) return { kind: 'too-many', waitSeconds: waitSeconds(removal), afterLogin: true };
        if (removal.status === 409 && (await codeOf(removal)) === 'lastAdmin') return { kind: 'blocked' };
        return { kind: 'failed', afterLogin: true };
    } catch {
        return { kind: 'offline', afterLogin: true };
    }
}
