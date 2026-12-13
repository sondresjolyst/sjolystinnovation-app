import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultCompanySettingsFormStrings, defaultLegalPagesEditorStrings } from '@sjolystinnovation/app-kit/admin';
import AdminPanel from '@/components/treeclicker/AdminPanel';
import Footer from '@/components/Footer';
import sitemap from '@/app/sitemap';
import { TREECLICKER_ADMIN_PATH, TREECLICKER_PATHS } from '@/lib/treeclicker';
import { createLegalService, parseTimestamp, signIn } from '@/lib/treeclickerAdmin';
import { ADMIN_COMPANY_STRINGS, ADMIN_EDITOR_STRINGS } from '@/lib/treeclickerAdminStrings';

const API = 'https://api.example.test';
const ACCOUNT_A = '7b0f3c52-1111-4222-8333-944455556666';
const ACCOUNT_B = '9c1d4e63-2222-4333-8444-a55566667777';
function jwt(sub: string, tag = 'one') {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'HS256' })}.${part({ sub, tag })}.signature`;
}
const TOKEN = jwt(ACCOUNT_A);
const TOKEN_A2 = jwt(ACCOUNT_A, 'two');
const TOKEN_B = jwt(ACCOUNT_B);
const REFRESH = 'refresh-1';
const EMAIL = 'admin@example.test';
const PASSWORD = 'Secret123';

type Answer = Response | Error | (() => Response | Promise<Response>);
type Routes = Record<string, Answer[] | (() => Response | Promise<Response>)>;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

// Times and versions as the API writes them, with six fraction digits.
const STAMP = '2026-10-19T12:34:56.123456Z';
const TERMS = { key: 'terms', locale: 'en', title: 'Terms for Tree Clicker', bodyMarkdown: 'The terms text.', updatedAt: STAMP, version: STAMP };
const PRIVACY = { key: 'privacy', locale: 'en', title: 'Privacy policy for Tree Clicker', bodyMarkdown: 'The privacy text.', updatedAt: '2026-10-20T08:00:00.654321Z', version: '2026-10-20T08:00:00.654321Z' };
const PAGES = [TERMS, PRIVACY];
const REVISIONS = [
    { id: 9, savedAt: STAMP, title: 'Terms for Tree Clicker' },
    { id: 8, savedAt: '2026-09-01T10:00:00.000001Z', title: 'Older terms title' },
];
const REVISION_8 = { id: 8, key: 'terms', locale: 'en', title: 'Older terms title', bodyMarkdown: 'Older body text.', savedAt: '2026-09-01T10:00:00.000001Z', savedBy: 'u1' };

const SETTINGS = {
    contactRecipientEmail: 'owner@example.test',
    companyName: 'Treeclicker',
    companyLegalName: '',
    orgNumber: '',
    vatRegistered: false,
    streetAddress: '',
    postalCode: '',
    addressLocality: '',
    addressRegion: '',
    addressCountry: '',
    publicEmail: '',
    publicPhone: '',
};

const loginOk = (token = TOKEN, refresh = REFRESH) => json({ token, refreshToken: refresh, emailVerified: true, pendingConsents: [] });
const pages = () => json(PAGES);
const revisions = () => json(REVISIONS);
const noContent = () => new Response(null, { status: 204 });

/**
 * Answers by "METHOD /path". A list is a queue that is used up, a function answers every time.
 * A call that nothing answers fails the test.
 */
function mockApi(routes: Routes) {
    const queues = new Map(Object.entries(routes).map(([key, value]) => [key, Array.isArray(value) ? [...value] : value]));
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        const key = `${init?.method ?? 'GET'} ${url.pathname}`;
        const entry = queues.get(key);
        const answer = Array.isArray(entry) ? entry.shift() : entry;
        if (!answer) throw new Error(`Nothing answers ${key}`);
        if (answer instanceof Error) throw answer;
        return typeof answer === 'function' ? answer() : answer;
    });
}

/** The routes of a signed in session with the editor open. */
function session(extra: Routes = {}) {
    return mockApi({
        'POST /api/auth/login': [loginOk()],
        'POST /api/auth/logout': noContent,
        'GET /api/content/legal': pages,
        'GET /api/settings': () => json(SETTINGS),
        'GET /api/content/legal/terms/en/revisions': revisions,
        'GET /api/content/legal/privacy/en/revisions': () => json([]),
        ...extra,
    });
}

function calls(fetchMock: ReturnType<typeof mockApi>) {
    return fetchMock.mock.calls.map(([url, init]) => ({
        method: init?.method ?? 'GET',
        url: String(url),
        headers: new Headers(init?.headers),
        body: init?.body ?? null,
        init,
    }));
}

const signInButton = () => screen.getByRole('button', { name: 'Sign in' });
const password = () => screen.getByLabelText('Password');

async function fillSignIn(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Email address'), EMAIL);
    await user.type(password(), PASSWORD);
}

async function signIn_() {
    const user = userEvent.setup();
    render(<AdminPanel apiUrl={API} />);
    await fillSignIn(user);
    await user.click(signInButton());
    return user;
}

async function openEditor(extra: Routes = {}) {
    const fetchMock = session(extra);
    const user = await signIn_();
    expect(await screen.findByLabelText('Title')).toHaveValue(TERMS.title);
    return { fetchMock, user };
}

/** Types a new sign-in into the form that shows while signed out. */
async function signInAgain(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Email address'), EMAIL);
    await user.type(password(), PASSWORD);
    await user.click(signInButton());
}

const ENDED = 'Your sign-in ended. Sign in again with the same account to keep your changes.';
const formatted = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'long' }).format(new Date(iso.replace(/(\.\d{3})\d+/, '$1')));

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
    localStorage.clear();
    sessionStorage.clear();
});

describe('sign-in form', () => {
    it('ties labels to fields and asks a password manager for the right values', () => {
        render(<AdminPanel apiUrl={API} />);

        expect(screen.getByLabelText('Email address')).toHaveAttribute('autocomplete', 'username');
        expect(screen.getByLabelText('Email address')).toHaveAttribute('type', 'email');
        expect(password()).toHaveAttribute('autocomplete', 'current-password');
        expect(password()).toHaveAttribute('type', 'password');
        expect(password()).not.toHaveAttribute('name');
    });

    it('renders the button disabled on the server', () => {
        const html = renderToString(<AdminPanel apiUrl={API} />);
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Sign in<\/button>/);
    });

    it('keeps the button disabled until both fields are filled', async () => {
        const user = userEvent.setup();
        render(<AdminPanel apiUrl={API} />);

        await waitFor(() => expect(signInButton()).toBeDisabled());
        expect(signInButton()).toHaveAccessibleDescription('Enter your email address and password to sign in.');
        await user.type(screen.getByLabelText('Email address'), EMAIL);
        expect(signInButton()).toBeDisabled();
        await user.type(password(), PASSWORD);
        expect(signInButton()).toBeEnabled();
    });

    it('keeps the password out of the value attribute and clears the field after the call', async () => {
        mockApi({ 'POST /api/auth/login': [json({ code: 'invalidCredentials' }, 401)] });
        const user = userEvent.setup();
        render(<AdminPanel apiUrl={API} />);
        await fillSignIn(user);

        expect(password()).toHaveValue(PASSWORD);
        expect(password()).not.toHaveAttribute('value');
        await user.click(signInButton());
        await screen.findByRole('alert');
        expect(password()).toHaveValue('');
        expect(password()).not.toHaveAttribute('value');
    });

    it('sends nothing while the button is disabled', async () => {
        const fetchMock = mockApi({});
        const user = userEvent.setup();
        render(<AdminPanel apiUrl={API} />);
        await user.type(screen.getByLabelText('Email address'), EMAIL);
        await user.type(password(), '{Enter}');

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('sends one login for a double press', async () => {
        let release: (value: Response) => void = () => {};
        const pending = new Promise<Response>(resolve => (release = resolve));
        const fetchMock = mockApi({ 'POST /api/auth/login': () => pending });
        const user = userEvent.setup();
        render(<AdminPanel apiUrl={API} />);
        await fillSignIn(user);
        await user.dblClick(signInButton());

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(signInButton()).toBeDisabled();
        release(json({}, 401));
    });
});

describe('sign-in calls', () => {
    it('signs in, checks the admin route with the token, then loads the editor', async () => {
        const { fetchMock } = await openEditor();
        const all = calls(fetchMock);

        expect(all[0]).toMatchObject({ method: 'POST', url: `${API}/api/auth/login` });
        expect(all[0]!.headers.get('content-type')).toBe('application/json');
        expect(JSON.parse(String(all[0]!.body))).toEqual({ email: EMAIL, password: PASSWORD });
        expect(all[0]!.headers.get('authorization')).toBeNull();

        expect(all[1]).toMatchObject({ method: 'GET', url: `${API}/api/content/legal` });
        expect(all[1]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(all[1]!.body).toBeNull();

        expect(all[2]).toMatchObject({ method: 'GET', url: `${API}/api/content/legal` });
        expect(all[2]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        await waitFor(() => expect(calls(fetchMock).some(c => c.url === `${API}/api/content/legal/terms/en/revisions`)).toBe(true));
    });

    it('sends the password only to the API origin and every call without cookies or caching', async () => {
        const { fetchMock } = await openEditor();

        for (const call of calls(fetchMock)) {
            expect(new URL(call.url).origin).toBe(API);
            expect(call.url).not.toContain(PASSWORD);
            expect(call.init?.credentials).toBe('omit');
            expect(call.init?.cache).toBe('no-store');
            expect(call.init?.signal).toBeInstanceOf(AbortSignal);
            if (call.url !== `${API}/api/auth/login`) expect(String(call.body)).not.toContain(PASSWORD);
        }
    });

    it('keeps the tokens and the password out of storage and cookies', async () => {
        const { user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(localStorage.length + sessionStorage.length).toBe(0);
        expect(document.cookie).toBe('');
    });

    it('clears the password and keeps the form when the sign-in fails', async () => {
        mockApi({ 'POST /api/auth/login': [json({ message: 'x', code: 'invalidCredentials' }, 401)] });
        await signIn_();

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(password()).toHaveValue('');
    });

    it('moves focus to the result', async () => {
        mockApi({ 'POST /api/auth/login': [json({ code: 'invalidCredentials' }, 401)] });
        await signIn_();

        expect(await screen.findByRole('alert')).toHaveFocus();
    });
});

describe('sign-in results', () => {
    async function failWith(answers: Answer[]) {
        const fetchMock = mockApi({ 'POST /api/auth/login': answers, 'GET /api/content/legal': pages });
        await signIn_();
        return fetchMock;
    }

    it('says the email or password is wrong on 401 invalidCredentials', async () => {
        const fetchMock = await failWith([json({ message: 'Invalid email or password.', code: 'invalidCredentials' }, 401)]);

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('The email address or the password is wrong. Check both and try again.');
        expect(alert).not.toHaveTextContent('Invalid email or password.');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(signInButton()).toBeDisabled();
    });

    it('says the same on 400', async () => {
        await failWith([json({ errors: {} }, 400)]);
        expect(await screen.findByRole('alert')).toHaveTextContent('The email address or the password is wrong.');
    });

    it('says the account is locked', async () => {
        await failWith([json({ message: 'locked', code: 'lockedOut' }, 401)]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many wrong passwords. The account is locked for up to 30 minutes. Try again after that.');
    });

    it('uses the wait from Retry-After for a locked account', async () => {
        await failWith([json({ code: 'lockedOut' }, 401, { 'Retry-After': '1200' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many wrong passwords. The account is locked. Wait 20 minutes and try again.');
    });

    it('shows the seconds from Retry-After on 429', async () => {
        await failWith([json({ code: 'tooManyRequests' }, 429, { 'Retry-After': '20' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait 20 seconds and try again.');
    });

    it('asks to wait a while when Retry-After is missing', async () => {
        await failWith([json({}, 429)]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a while and try again.');
    });

    it('says there is no connection', async () => {
        await failWith([new TypeError('Failed to fetch')]);
        expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server. Check your connection and try again.');
    });

    it('says something went wrong for any other failure and ignores the server message', async () => {
        await failWith([json({ message: 'Secret server detail', code: 'somethingNew' }, 500)]);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Something went wrong. Try again.');
        expect(alert).not.toHaveTextContent('Secret server detail');
    });

    it('says the account is not an admin on 403 and stays signed out', async () => {
        const fetchMock = mockApi({
            'POST /api/auth/login': [loginOk()],
            'POST /api/auth/logout': noContent,
            'GET /api/content/legal': [new Response(null, { status: 403 })],
        });
        await signIn_();

        expect(await screen.findByRole('alert')).toHaveTextContent('This account is not an admin. You are not signed in.');
        expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
        expect(password()).toHaveValue('');
        expect(calls(fetchMock).filter(c => !c.url.endsWith('/logout'))).toHaveLength(2);
    });

    it('shows the wait when the admin check gets 429', async () => {
        mockApi({
            'POST /api/auth/login': [loginOk()],
            'POST /api/auth/logout': noContent,
            'GET /api/content/legal': [json({}, 429, { 'Retry-After': '20' })],
        });
        await signIn_();

        expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait 20 seconds and try again.');
        expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
    });

    it('says something went wrong when the admin check gives an error', async () => {
        mockApi({ 'POST /api/auth/login': [loginOk()], 'POST /api/auth/logout': noContent, 'GET /api/content/legal': [json({}, 500)] });
        await signIn_();
        expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
    });

    it('says there is no connection when the admin check cannot reach the API', async () => {
        mockApi({ 'POST /api/auth/login': [loginOk()], 'POST /api/auth/logout': noContent, 'GET /api/content/legal': [new TypeError('Failed to fetch')] });
        await signIn_();
        expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
    });

    it('can sign in again after a failure', async () => {
        const fetchMock = await failWith([json({ code: 'invalidCredentials' }, 401), loginOk()]);
        await screen.findByRole('alert');
        const user = userEvent.setup();
        await user.type(password(), PASSWORD);
        await user.click(signInButton());

        expect(await screen.findByLabelText('Title')).toBeInTheDocument();
        expect(fetchMock.mock.calls.length).toBeGreaterThan(2);
    });
});

describe('timeouts', () => {
    function hang() {
        return vi.spyOn(globalThis, 'fetch').mockImplementation(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
                }),
        );
    }

    it('reads a sign-in that takes 30 seconds as no connection', async () => {
        vi.useFakeTimers();
        hang();
        const outcome = signIn(API, EMAIL, PASSWORD);
        await vi.advanceTimersByTimeAsync(30_000);

        expect(await outcome).toEqual({ kind: 'offline' });
    });

    it('says it does not know if the page was saved when a save times out', async () => {
        vi.useFakeTimers();
        hang();
        const service = createLegalService(API, () => TOKEN, () => {});
        const saved = expect(service.save({ key: 'terms', locale: 'en', title: 'T', bodyMarkdown: 'B' })).rejects.toThrow(
            'We do not know if the page was saved. Reload the page and check.',
        );
        await vi.advanceTimersByTimeAsync(30_000);

        await saved;
    });
});

describe('legal service', () => {
    const save = { key: 'terms', locale: 'en', title: 'T', bodyMarkdown: 'B' };

    it('says it does not know if the page was saved when a save loses the connection', async () => {
        mockApi({ 'PUT /api/content/legal/terms/en': [new TypeError('Failed to fetch')] });
        const service = createLegalService(API, () => TOKEN, () => {});

        await expect(service.save(save)).rejects.toThrow('We do not know if the page was saved. Reload the page and check.');
    });

    it('keeps the plain connection text for reads', async () => {
        mockApi({ 'GET /api/content/legal': [new TypeError('Failed to fetch')] });
        const service = createLegalService(API, () => TOKEN, () => {});

        await expect(service.listAll()).rejects.toThrow('We could not reach the server. Check your connection and try again.');
    });

    it('gives a plain sentence for an answer that is not JSON, never a browser error text', async () => {
        mockApi({ 'GET /api/content/legal': [new Response('<html>oops</html>', { status: 200 })], 'PUT /api/content/legal/terms/en': [new Response('', { status: 200 })] });
        const service = createLegalService(API, () => TOKEN, () => {});

        await expect(service.listAll()).rejects.toThrow(/^Something went wrong\. Try again\.$/);
        await expect(service.save(save)).rejects.toThrow(/^Something went wrong\. Try again\.$/);
    });

    it('reads the token at call time and reports which token got the 401', async () => {
        const fetchMock = mockApi({ 'GET /api/content/legal': [json({}, 401), pages()] });
        let token: string | null = 'one';
        const ended = vi.fn();
        const service = createLegalService(API, () => token, ended);

        await expect(service.listAll()).rejects.toThrow('Your sign-in ended. Sign in again.');
        expect(ended).toHaveBeenCalledWith('one');
        token = 'two';
        await service.listAll();
        expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).get('authorization')).toBe('Bearer two');
    });

    it('sends no request without a token', async () => {
        const fetchMock = mockApi({});
        const service = createLegalService(API, () => null, () => {});

        await expect(service.listAll()).rejects.toThrow('Your sign-in ended. Sign in again.');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reads API times with six fraction digits', () => {
        expect(parseTimestamp(STAMP)?.toISOString()).toBe('2026-10-19T12:34:56.123Z');
        expect(parseTimestamp('2026-10-19T12:34:56Z')?.toISOString()).toBe('2026-10-19T12:34:56.000Z');
        expect(parseTimestamp('2026-10-19T12:34:56.5')?.toISOString()).toBe('2026-10-19T12:34:56.500Z');
        expect(parseTimestamp('nonsense')).toBeNull();
    });
});

describe('editor', () => {
    it('loads the pages with Terms first and shows the note about the public pages', async () => {
        await openEditor();

        expect(screen.getByLabelText('Text, in Markdown')).toHaveValue(TERMS.bodyMarkdown);
        expect(screen.getByRole('button', { name: 'Terms' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Privacy policy' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'English' })).toBeInTheDocument();
        expect(screen.getByText('The public pages can show the old text for up to 1 hour after a save.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    });

    it('switches to the privacy policy', async () => {
        const { user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Privacy policy' }));

        expect(screen.getByLabelText('Title')).toHaveValue(PRIVACY.title);
    });

    it('saves with PUT, the token and the title and body', async () => {
        const saved = { ...TERMS, title: 'New title' };
        const { fetchMock, user } = await openEditor({ 'PUT /api/content/legal/terms/en': [json(saved)] });
        await user.clear(screen.getByLabelText('Title'));
        await user.type(screen.getByLabelText('Title'), 'New title');
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(calls(fetchMock).some(c => c.method === 'PUT')).toBe(true));
        const put = calls(fetchMock).find(c => c.method === 'PUT')!;
        expect(put.url).toBe(`${API}/api/content/legal/terms/en`);
        expect(put.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(put.headers.get('content-type')).toBe('application/json');
        expect(JSON.parse(String(put.body))).toEqual({ title: 'New title', bodyMarkdown: TERMS.bodyMarkdown });
    });

    it('shows a validation error from the API under the title field', async () => {
        const problem = { title: 'Validation', status: 400, errors: { Title: ['The title is too long.'] }, codes: { Title: ['tooLong'] }, limits: { Title: [200] } };
        const { user } = await openEditor({ 'PUT /api/content/legal/terms/en': [json(problem, 400)] });
        await user.click(screen.getByRole('button', { name: 'Save' }));

        const field = screen.getByLabelText('Title');
        await waitFor(() => expect(field).toHaveAccessibleDescription('Use at most 200 characters.'));
        expect(field).toHaveAttribute('aria-invalid', 'true');
    });

    it('shows a required error from the API under the title field', async () => {
        const problem = { errors: { Title: ['Required'] }, codes: { Title: ['required'] } };
        const { user } = await openEditor({ 'PUT /api/content/legal/terms/en': [json(problem, 400)] });
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('Fill this in.'));
    });

    it('lists the earlier versions and opens one', async () => {
        const { fetchMock, user } = await openEditor({ 'GET /api/content/legal/terms/en/revisions/8': [json(REVISION_8)] });

        expect(await screen.findByText('Older terms title')).toBeInTheDocument();
        expect(screen.getByText('Current')).toBeInTheDocument();
        await user.click(screen.getByText('Older terms title'));

        const opened = await screen.findByRole('article');
        expect(within(opened).getByText('Older body text.')).toBeInTheDocument();
        const call = calls(fetchMock).find(c => c.url.endsWith('/revisions/8'))!;
        expect(call.method).toBe('GET');
        expect(call.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    });
});

describe('a sign-in that ends by itself keeps the editor', () => {
    const putRoute = 'PUT /api/content/legal/terms/en';
    const logoutBodies = (fetchMock: ReturnType<typeof mockApi>) =>
        calls(fetchMock)
            .filter(c => c.url.endsWith('/api/auth/logout'))
            .map(c => JSON.parse(String(c.body)).refreshToken);

    /** Types a draft, saves it and gets 401, so the sign-in ends with the draft still on the page. */
    async function endWithDraft(extra: Routes) {
        const opened = await openEditor({ [putRoute]: [json({}, 401)], ...extra });
        await opened.user.clear(screen.getByLabelText('Title'));
        await opened.user.type(screen.getByLabelText('Title'), 'Draft title');
        await opened.user.click(screen.getByRole('button', { name: 'Save' }));
        expect(await screen.findByText(ENDED)).toBeInTheDocument();
        return opened;
    }

    it('keeps the typed text, covers the editor, and goes on with it for the same account and the new token', async () => {
        const saved = { ...TERMS, title: 'Draft title' };
        const { fetchMock, user } = await endWithDraft({
            'POST /api/auth/login': [loginOk(TOKEN, REFRESH), loginOk(TOKEN_A2, 'refresh-2')],
            [putRoute]: [json({}, 401), json(saved)],
        });
        const title = screen.getByLabelText('Title');
        expect(title).toHaveValue('Draft title');
        expect(title.closest('[inert]')).not.toBeNull();
        expect(title.closest('[aria-hidden="true"]')).not.toBeNull();
        expect(screen.getByLabelText('Email address')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();

        await signInAgain(user);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument());
        expect(screen.getByLabelText('Title')).toHaveValue('Draft title');
        expect(screen.getByLabelText('Title').closest('[inert]')).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(calls(fetchMock).filter(c => c.method === 'PUT')).toHaveLength(2));
        const second = calls(fetchMock).filter(c => c.method === 'PUT')[1]!;
        expect(second.headers.get('authorization')).toBe(`Bearer ${TOKEN_A2}`);
        expect(JSON.parse(String(second.body)).title).toBe('Draft title');
        expect(localStorage.length + sessionStorage.length).toBe(0);
    });

    it('starts a fresh editor with no draft when another admin account signs in', async () => {
        const { fetchMock, user } = await endWithDraft({
            'POST /api/auth/login': [loginOk(TOKEN, REFRESH), loginOk(TOKEN_B, 'refresh-b')],
        });
        await signInAgain(user);

        await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument());
        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue(TERMS.title));
        expect(screen.getByLabelText('Title').closest('[inert]')).toBeNull();
        expect(screen.queryByDisplayValue('Draft title')).not.toBeInTheDocument();
        expect(calls(fetchMock).filter(c => c.url === `${API}/api/content/legal`).length).toBeGreaterThanOrEqual(3);
    });

    it('stays signed out and keeps the draft for the first admin when the new account is not an admin', async () => {
        const { fetchMock, user } = await endWithDraft({
            'POST /api/auth/login': [loginOk(TOKEN, REFRESH), loginOk(TOKEN_B, 'refresh-b')],
            'GET /api/content/legal': [pages(), pages(), new Response(null, { status: 403 })],
        });
        await signInAgain(user);

        expect(await screen.findByRole('alert')).toHaveTextContent('This account is not an admin. You are not signed in.');
        expect(screen.getByLabelText('Title')).toHaveValue('Draft title');
        expect(screen.getByLabelText('Title').closest('[inert]')).not.toBeNull();
        expect(logoutBodies(fetchMock)).toEqual(['refresh-b']);
    });

    it('still lets the first admin continue with the draft after a non-admin attempt', async () => {
        const { user } = await endWithDraft({
            'POST /api/auth/login': [loginOk(TOKEN, REFRESH), loginOk(TOKEN_B, 'refresh-b'), loginOk(TOKEN_A2, 'refresh-2')],
            'GET /api/content/legal': [pages(), pages(), new Response(null, { status: 403 }), pages, pages],
        });
        await signInAgain(user);
        await screen.findByRole('alert');
        await user.clear(screen.getByLabelText('Email address'));
        await signInAgain(user);

        await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument());
        expect(screen.getByLabelText('Title')).toHaveValue('Draft title');
    });

    it('starts fresh when the account of the new sign-in cannot be read', async () => {
        const { user } = await endWithDraft({
            'POST /api/auth/login': [loginOk(TOKEN, REFRESH), loginOk('opaque-token', 'refresh-2')],
        });
        await signInAgain(user);

        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue(TERMS.title));
    });

    it('covers the accept section as well while signed out', async () => {
        const { user } = await openEditor({ [putRoute]: [json({}, 401)] });
        await user.click(screen.getByRole('button', { name: 'Save' }));
        await screen.findByText(ENDED);

        const accept = screen.getByRole('button', { name: 'Ask players to accept the terms again', hidden: true });
        expect(accept.closest('[inert]')).not.toBeNull();
        expect(accept.closest('[aria-hidden="true"]')).not.toBeNull();
    });

    it('removes the editor, the accept section and every draft on Sign out and shows the plain form', async () => {
        const { user } = await openEditor();
        await user.type(screen.getByLabelText('Title'), ' extra');
        await user.click(screen.getByRole('button', { name: 'Sign out' }));

        expect(screen.getByLabelText('Email address')).toBeInTheDocument();
        expect(screen.queryByText(/Your sign-in ended/)).not.toBeInTheDocument();
        expect(password()).toHaveValue('');
        expect(screen.queryByLabelText('Title', { selector: 'input' })).not.toBeInTheDocument();
        expect(screen.queryByDisplayValue(`${TERMS.title} extra`)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ask players to accept the terms again', hidden: true })).not.toBeInTheDocument();
        expect(document.body.innerHTML).not.toContain('The terms text.');
    });

    it('shows a fresh editor with the saved text after Sign out and a new sign-in, even for the same account', async () => {
        const { user } = await openEditor({ 'POST /api/auth/login': [loginOk(TOKEN, REFRESH), loginOk(TOKEN_A2, 'refresh-2')] });
        await user.type(screen.getByLabelText('Title'), ' extra');
        await user.click(screen.getByRole('button', { name: 'Sign out' }));
        await signInAgain(user);

        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue(TERMS.title));
    });

    it('loads the editor after a new sign-in when the first load got 401', async () => {
        mockApi({
            'POST /api/auth/login': [loginOk(), loginOk(TOKEN_A2, 'refresh-2')],
            'GET /api/content/legal': [pages(), json({}, 401), pages(), pages()],
            'GET /api/content/legal/terms/en/revisions': revisions,
        });
        const user = await signIn_();
        await screen.findByText(ENDED);
        await signInAgain(user);

        expect(await screen.findByLabelText('Title')).toHaveValue(TERMS.title);
    });

    it('ignores a 401 for a token that is no longer the current one', async () => {
        let release: (value: Response) => void = () => {};
        const late = new Promise<Response>(resolve => (release = resolve));
        const { user } = await openEditor({
            'POST /api/auth/login': [loginOk(), loginOk(TOKEN_A2, 'refresh-2')],
            [putRoute]: () => late,
        });
        await user.click(screen.getByRole('button', { name: 'Save' }));
        await user.click(screen.getByRole('button', { name: 'Sign out' }));
        await signInAgain(user);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument());
        await act(async () => release(json({}, 401)));

        expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
        expect(screen.queryByText(/Your sign-in ended/)).not.toBeInTheDocument();
    });
});

describe('ending the sign-in on the server', () => {
    const logoutCalls = (fetchMock: ReturnType<typeof mockApi>) => calls(fetchMock).filter(c => c.url.endsWith('/api/auth/logout'));

    it('posts the refresh token to logout on Sign out', async () => {
        const { fetchMock, user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Sign out' }));

        await waitFor(() => expect(logoutCalls(fetchMock)).toHaveLength(1));
        const [call] = logoutCalls(fetchMock);
        expect(call).toMatchObject({ method: 'POST', url: `${API}/api/auth/logout` });
        expect(call!.headers.get('content-type')).toBe('application/json');
        expect(JSON.parse(String(call!.body))).toEqual({ refreshToken: REFRESH });
        expect(call!.init?.credentials).toBe('omit');
    });

    it('does not wait for the logout and shows no error when it fails', async () => {
        const { user } = await openEditor({ 'POST /api/auth/logout': () => new Promise<Response>(() => {}) });
        await user.click(screen.getByRole('button', { name: 'Sign out' }));

        expect(screen.getByLabelText('Email address')).toBeEnabled();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows no error when the logout cannot reach the API', async () => {
        const { user } = await openEditor({ 'POST /api/auth/logout': [new TypeError('Failed to fetch')] });
        await user.click(screen.getByRole('button', { name: 'Sign out' }));
        await new Promise(resolve => setTimeout(resolve, 20));

        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    });

    it('posts the refresh token to logout when the account is not an admin', async () => {
        const fetchMock = mockApi({
            'POST /api/auth/login': [loginOk()],
            'POST /api/auth/logout': noContent,
            'GET /api/content/legal': [new Response(null, { status: 403 })],
        });
        await signIn_();
        await screen.findByRole('alert');

        await waitFor(() => expect(logoutCalls(fetchMock)).toHaveLength(1));
        expect(JSON.parse(String(logoutCalls(fetchMock)[0]!.body))).toEqual({ refreshToken: REFRESH });
    });

    it('sends no logout after a wrong password', async () => {
        const fetchMock = mockApi({ 'POST /api/auth/login': [json({ code: 'invalidCredentials' }, 401)] });
        await signIn_();
        await screen.findByRole('alert');

        expect(logoutCalls(fetchMock)).toHaveLength(0);
    });
});

describe('focus', () => {
    it('moves to the signed in line after sign-in', async () => {
        await openEditor();
        expect(screen.getByText('You are signed in.')).toHaveFocus();
    });

    it('moves to the form heading after Sign out', async () => {
        const { user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Sign out' }));

        expect(screen.getByRole('heading', { name: 'Sign in' })).toHaveFocus();
    });

    it('moves to the notice after the sign-in ended', async () => {
        const { user } = await openEditor({ 'PUT /api/content/legal/terms/en': [json({}, 401)] });
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(await screen.findByText(ENDED)).toHaveFocus();
    });

    it('moves back to the opening button after Cancel', async () => {
        const { user } = await openEditor();
        const privacy = screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' });
        await user.click(privacy);
        await screen.findByRole('button', { name: 'Cancel' });
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        await waitFor(() => expect(privacy).toHaveFocus());
    });

    it('moves to the result after an answer', async () => {
        const { user } = await openEditor({ 'POST /api/admin/legal/terms/require-acceptance': [json({ document: 'terms', version: STAMP, effectiveFrom: STAMP })] });
        await user.click(screen.getByRole('button', { name: 'Ask players to accept the terms again' }));
        await user.click(await screen.findByRole('button', { name: 'Ask players' }));

        await waitFor(() => expect(screen.getByText(/Players are asked to accept the terms/).closest('[tabindex="-1"]')).toHaveFocus());
    });

    it('does not take focus on the first render', () => {
        render(<AdminPanel apiUrl={API} />);
        expect(document.body).toHaveFocus();
    });
});

describe('ask players to accept again', () => {
    const acceptRoute = 'POST /api/admin/legal/terms/require-acceptance';
    const answer = () => json({ document: 'terms', version: STAMP, effectiveFrom: '2026-12-12T10:30:00.123456Z' });
    const acceptTerms = () => screen.getByRole('button', { name: 'Ask players to accept the terms again' });
    const confirmText = (name: string, iso: string) =>
        `Players will be asked to accept ${name} that were saved on ${formatted(iso)}. Changes you have not saved are not included. Every player must accept before cloud save and name changes work for them. This cannot be undone.`;
    const askButton = () => screen.findByRole('button', { name: 'Ask players' });

    it('has one button per document under a heading', async () => {
        await openEditor();

        expect(screen.getByRole('heading', { name: 'Ask players to accept again' })).toBeInTheDocument();
        expect(acceptTerms()).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' })).toBeInTheDocument();
    });

    it('reads the stored pages first and says which text players will accept', async () => {
        const { fetchMock, user } = await openEditor();
        const before = fetchMock.mock.calls.length;
        await user.click(acceptTerms());

        expect(await screen.findByText(confirmText('the terms', STAMP))).toBeInTheDocument();
        const added = calls(fetchMock).slice(before);
        expect(added).toHaveLength(1);
        expect(added[0]).toMatchObject({ method: 'GET', url: `${API}/api/content/legal` });
        expect(added[0]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(screen.getByRole('button', { name: 'Ask players' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    });

    it('uses the privacy policy and its own saved time for the privacy policy', async () => {
        const { user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' }));

        expect(await screen.findByText(confirmText('the privacy policy', PRIVACY.updatedAt))).toBeInTheDocument();
    });

    it('shows no confirm step and a sentence when the read fails', async () => {
        const { fetchMock, user } = await openEditor({ 'GET /api/content/legal': [pages(), pages(), json({}, 500)] });
        await user.click(acceptTerms());

        expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ask players' })).not.toBeInTheDocument();
        expect(calls(fetchMock).some(c => c.url.includes('require-acceptance'))).toBe(false);
        expect(acceptTerms()).toBeEnabled();
    });

    it('shows no confirm step when the stored page has no saved time', async () => {
        const { user } = await openEditor({ 'GET /api/content/legal': [pages(), pages(), json([{ ...TERMS, updatedAt: 'nonsense' }])] });
        await user.click(acceptTerms());

        expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ask players' })).not.toBeInTheDocument();
    });

    it('shows the wait when the read gets 429', async () => {
        const { user } = await openEditor({ 'GET /api/content/legal': [pages(), pages(), json({}, 429, { 'Retry-After': '45' })] });
        await user.click(acceptTerms());

        expect(await screen.findByText('Too many requests. Wait 45 seconds and try again.')).toBeInTheDocument();
    });

    it('sends nothing when the admin cancels', async () => {
        const { fetchMock, user } = await openEditor();
        await user.click(acceptTerms());
        await askButton();
        const before = fetchMock.mock.calls.length;
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.queryByRole('button', { name: 'Ask players' })).not.toBeInTheDocument();
        expect(fetchMock.mock.calls.length).toBe(before);
        expect(calls(fetchMock).some(c => c.url.includes('require-acceptance'))).toBe(false);
    });

    it('sends a POST with the token and no body and says players are asked', async () => {
        const { fetchMock, user } = await openEditor({ [acceptRoute]: [answer()] });
        await user.click(acceptTerms());
        await user.click(await askButton());

        expect(await screen.findByText('Players are asked to accept the terms. It reaches players who are in the game within about 1 minute.')).toBeInTheDocument();
        const all = calls(fetchMock);
        const post = all.find(c => c.url.includes('require-acceptance'))!;
        expect(post).toMatchObject({ method: 'POST', url: `${API}/api/admin/legal/terms/require-acceptance` });
        expect(post.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(post.body).toBeNull();
        expect(all.at(-1)).toBe(post);
        expect(screen.queryByText(/is not the version/)).not.toBeInTheDocument();
        expect(screen.queryByText(/from \d/)).not.toBeInTheDocument();
    });

    it('sends the privacy key for the privacy policy', async () => {
        const { fetchMock, user } = await openEditor({ 'POST /api/admin/legal/privacy/require-acceptance': [answer()] });
        await user.click(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' }));
        await user.click(await askButton());

        expect(await screen.findByText('Players are asked to accept the privacy policy. It reaches players who are in the game within about 1 minute.')).toBeInTheDocument();
        expect(calls(fetchMock).some(c => c.url === `${API}/api/admin/legal/privacy/require-acceptance`)).toBe(true);
    });

    it('sends one request for a double press', async () => {
        let release: (value: Response) => void = () => {};
        const pending = new Promise<Response>(resolve => (release = resolve));
        const { fetchMock, user } = await openEditor({ [acceptRoute]: () => pending });
        await user.click(acceptTerms());
        await user.dblClick(await askButton());

        expect(calls(fetchMock).filter(c => c.url.includes('require-acceptance'))).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' })).toBeDisabled();
        await act(async () => release(answer()));
        await screen.findByText(/Players are asked to accept the terms/);
    });

    it('shows the wait on 429', async () => {
        const { user } = await openEditor({ [acceptRoute]: [json({}, 429, { 'Retry-After': '45' })] });
        await user.click(acceptTerms());
        await user.click(await askButton());

        expect(await screen.findByText('Too many requests. Wait 45 seconds and try again.')).toBeInTheDocument();
        expect(acceptTerms()).toBeEnabled();
    });

    it('says when there is no connection', async () => {
        const { user } = await openEditor({ [acceptRoute]: [new TypeError('Failed to fetch')] });
        await user.click(acceptTerms());
        await user.click(await askButton());

        expect(await screen.findByText('We could not reach the server. We do not know if players were asked. Check your connection and try again.')).toBeInTheDocument();
    });

    it('says something went wrong for any other failure', async () => {
        const { user } = await openEditor({ [acceptRoute]: [json({ detail: 'Secret' }, 500)] });
        await user.click(acceptTerms());
        await user.click(await askButton());

        expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
        expect(screen.queryByText(/Secret/)).not.toBeInTheDocument();
    });

    it('drops the token when the POST gets 401 and keeps the editor', async () => {
        const { user } = await openEditor({ [acceptRoute]: [json({}, 401)] });
        await user.click(acceptTerms());
        await user.click(await askButton());

        expect(await screen.findByText(ENDED)).toBeInTheDocument();
        expect(screen.getByLabelText('Title')).toBeInTheDocument();
    });

    it('drops the token when the read gets 401', async () => {
        const { user } = await openEditor({ 'GET /api/content/legal': [pages(), pages(), json({}, 401)] });
        await user.click(acceptTerms());

        expect(await screen.findByText(ENDED)).toBeInTheDocument();
    });

    it('drops the answer and shows nothing when the admin signs out while the request is in flight', async () => {
        let release: (value: Response) => void = () => {};
        const pending = new Promise<Response>(resolve => (release = resolve));
        const { user } = await openEditor({
            'POST /api/auth/login': [loginOk(), loginOk('token-2', 'refresh-2')],
            [acceptRoute]: () => pending,
        });
        await user.click(acceptTerms());
        await user.click(await askButton());
        await user.click(screen.getByRole('button', { name: 'Sign out' }));
        await act(async () => release(answer()));

        expect(screen.queryByText(/Players are asked/)).not.toBeInTheDocument();
        await signInAgain(user);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument());
        expect(screen.queryByText(/Players are asked/)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ask players' })).not.toBeInTheDocument();
        expect(acceptTerms()).toBeEnabled();
    });

    it('drops the read answer when the admin signs out while the read is in flight', async () => {
        let release: (value: Response) => void = () => {};
        const pending = new Promise<Response>(resolve => (release = resolve));
        const { user } = await openEditor({ 'GET /api/content/legal': [pages(), pages(), () => pending] });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Sign out' }));
        await act(async () => release(pages()));

        expect(screen.queryByRole('button', { name: 'Ask players' })).not.toBeInTheDocument();
        expect(screen.queryByText(/Players will be asked/)).not.toBeInTheDocument();
    });
});

describe('company details', () => {
    const putSettings = 'PUT /api/settings';

    it('loads the settings with the admin token and shows them in the form', async () => {
        const { fetchMock } = await openEditor();

        expect(await screen.findByRole('heading', { level: 2, name: 'Company details' })).toBeInTheDocument();
        await waitFor(() => expect(screen.getByLabelText(/^Contact enquiry recipient/)).toHaveValue('owner@example.test'));
        expect(screen.getByLabelText(/^Company name/)).toHaveValue('Treeclicker');
        const read = calls(fetchMock).find(c => c.url === `${API}/api/settings`)!;
        expect(read.method).toBe('GET');
        expect(read.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    });

    it('saves every field with PUT and the token', async () => {
        const saved = { ...SETTINGS, orgNumber: '923 609 016', streetAddress: 'Storgata 1', postalCode: '0155', addressLocality: 'Oslo', addressCountry: 'Norway', publicEmail: 'post@example.test' };
        const { fetchMock, user } = await openEditor({ [putSettings]: [json(saved)] });
        await waitFor(() => expect(screen.getByLabelText(/^Company name/)).toHaveValue('Treeclicker'));
        await user.type(screen.getByLabelText(/^Organisation number/), '923 609 016');
        await user.type(screen.getByLabelText(/^Street address/), 'Storgata 1');
        await user.type(screen.getByLabelText(/^Postal code/), '0155');
        await user.type(screen.getByLabelText(/^Place/), 'Oslo');
        await user.type(screen.getByLabelText(/^Country/), 'Norway');
        await user.type(screen.getByLabelText(/^Public email address/), 'post@example.test');
        await user.click(screen.getByRole('button', { name: 'Save company details' }));

        await waitFor(() => expect(calls(fetchMock).some(c => c.method === 'PUT' && c.url === `${API}/api/settings`)).toBe(true));
        const put = calls(fetchMock).find(c => c.method === 'PUT' && c.url === `${API}/api/settings`)!;
        expect(put.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(put.headers.get('content-type')).toBe('application/json');
        expect(JSON.parse(String(put.body))).toEqual(saved);
    });

    it('shows the country from the API in the field', async () => {
        await openEditor({ 'GET /api/settings': () => json({ ...SETTINGS, addressCountry: 'Norway' }) });

        await waitFor(() => expect(screen.getByLabelText(/^Country/)).toHaveValue('Norway'));
    });

    it('shows an empty country and sends an empty string when the API answer has no country', async () => {
        const withoutCountry: Partial<typeof SETTINGS> = { ...SETTINGS };
        delete withoutCountry.addressCountry;
        const { fetchMock, user } = await openEditor({ 'GET /api/settings': () => json(withoutCountry), [putSettings]: [json(SETTINGS)] });
        await waitFor(() => expect(screen.getByLabelText(/^Company name/)).toHaveValue('Treeclicker'));
        expect(screen.getByLabelText(/^Country/)).toHaveValue('');
        await user.type(screen.getByLabelText(/^Street address/), 'Storgata 1');
        await user.type(screen.getByLabelText(/^Public email address/), 'post@example.test');
        await user.click(screen.getByRole('button', { name: 'Save company details' }));

        await waitFor(() => expect(calls(fetchMock).some(c => c.method === 'PUT' && c.url === `${API}/api/settings`)).toBe(true));
        const put = calls(fetchMock).find(c => c.method === 'PUT' && c.url === `${API}/api/settings`)!;
        expect(JSON.parse(String(put.body)).addressCountry).toBe('');
    });

    it('keeps the typed details when the sign-in ends and goes on with them after a new sign-in', async () => {
        const { fetchMock, user } = await openEditor({
            'POST /api/auth/login': [loginOk(TOKEN, REFRESH), loginOk(TOKEN_A2, 'refresh-2')],
            [putSettings]: [json({}, 401), json(SETTINGS)],
        });
        await waitFor(() => expect(screen.getByLabelText(/^Company name/)).toHaveValue('Treeclicker'));
        await user.type(screen.getByLabelText(/^Street address/), 'Storgata 1');
        await user.type(screen.getByLabelText(/^Public email address/), 'post@example.test');
        await user.click(screen.getByRole('button', { name: 'Save company details' }));
        expect(await screen.findByText(ENDED)).toBeInTheDocument();
        expect(screen.getByLabelText(/^Street address/)).toHaveValue('Storgata 1');
        expect(screen.getByLabelText(/^Street address/).closest('[inert]')).not.toBeNull();

        await signInAgain(user);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument());
        expect(screen.getByLabelText(/^Street address/)).toHaveValue('Storgata 1');
        await user.click(screen.getByRole('button', { name: 'Save company details' }));

        await waitFor(() => expect(calls(fetchMock).filter(c => c.method === 'PUT' && c.url === `${API}/api/settings`)).toHaveLength(2));
        const second = calls(fetchMock).filter(c => c.method === 'PUT' && c.url === `${API}/api/settings`)[1]!;
        expect(second.headers.get('authorization')).toBe(`Bearer ${TOKEN_A2}`);
        expect(JSON.parse(String(second.body)).streetAddress).toBe('Storgata 1');
    });

    it('passes every key of the form strings', () => {
        expect(Object.keys(ADMIN_COMPANY_STRINGS).sort()).toEqual(Object.keys(defaultCompanySettingsFormStrings).sort());
        expect(Object.keys(ADMIN_COMPANY_STRINGS.validation).sort()).toEqual(Object.keys(defaultCompanySettingsFormStrings.validation).sort());
    });
});

describe('editor text', () => {
    it('passes every key of the editor strings', () => {
        expect(Object.keys(ADMIN_EDITOR_STRINGS).sort()).toEqual(Object.keys(defaultLegalPagesEditorStrings).sort());
        expect(Object.keys(ADMIN_EDITOR_STRINGS.validation).sort()).toEqual(Object.keys(defaultLegalPagesEditorStrings.validation).sort());
    });

    it('writes the failures and successes as full sentences', () => {
        const s = ADMIN_EDITOR_STRINGS;
        expect(s.bodyMarkdown).toBe('Text, in Markdown');
        expect(s.loadFailed).toBe('We could not load the legal pages.');
        expect(s.saveFailed).toBe('We could not save the page.');
        expect(s.revisionsFailed).toBe('We could not load the earlier versions.');
        expect(s.revisionFailed).toBe('We could not open that version.');
        expect(s.required).toBe('Fill in the title and the text.');
        expect(s.saved).toBe('The page is saved.');
        for (const value of [s.loadFailed, s.required, s.saved, s.saveFailed, s.noRevisions, s.revisionsFailed, s.revisionFailed, s.notFilled, s.validation.required, s.validation.tooLong]) {
            expect(value).toMatch(/\.$/);
        }
        expect(s.validation.tooLong).toContain('{max}');
    });

    it('shows the blank field error from the editor before it calls the API', async () => {
        const { fetchMock, user } = await openEditor();
        await user.clear(screen.getByLabelText('Title'));
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('Fill this in.'));
        expect(calls(fetchMock).some(c => c.method === 'PUT')).toBe(false);
    });
});

describe('admin page', () => {
    async function load(api: string) {
        vi.resetModules();
        vi.stubEnv('NEXT_PUBLIC_API_URL', api);
        return import('@/app/treeclicker/admin/page');
    }

    it('is noindex with an API address and without one', async () => {
        for (const api of [API, '', 'https://*.example.org']) {
            const { metadata } = await load(api);
            expect(metadata.robots).toEqual({ index: false, follow: false });
            expect(metadata.alternates?.canonical).toBe(TREECLICKER_ADMIN_PATH);
        }
    });

    it('renders the panel in the Treeclicker frame with the signed out line', async () => {
        const { default: Page } = await load(API);
        mockApi({});
        render(<Page />);

        expect(screen.getByRole('main')).toHaveAttribute('lang', 'en');
        expect(screen.getByRole('heading', { level: 1, name: 'Tree Clicker legal pages' })).toBeInTheDocument();
        expect(screen.getByText('Sign in with an admin account to edit the terms and the privacy policy.')).toBeInTheDocument();
        expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    });

    it('shows the signed in line once signed in', async () => {
        await openEditor();

        expect(screen.getByText('Edit the terms and the privacy policy that players see in the game and on the website.')).toBeInTheDocument();
        expect(screen.queryByText('Sign in with an admin account to edit the terms and the privacy policy.')).not.toBeInTheDocument();
    });

    it('shows the unavailable state and makes no request when the API address is empty', async () => {
        const { default: Page } = await load('');
        const fetchMock = mockApi({});
        render(<Page />);

        expect(screen.getByText('The admin page is not available. This build has no API address.')).toBeInTheDocument();
        expect(screen.queryByText(/The text is not available/)).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Email address')).not.toBeInTheDocument();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('keeps its path out of the sitemap, the path list and the footer', () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', API);

        expect(Object.values(TREECLICKER_PATHS)).not.toContain(TREECLICKER_ADMIN_PATH);
        expect(JSON.stringify(sitemap())).not.toContain('/treeclicker/admin');
        render(<Footer />);
        expect(document.body.innerHTML).not.toContain('/treeclicker/admin');
    });
});
