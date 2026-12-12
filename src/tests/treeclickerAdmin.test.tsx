import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminPanel from '@/components/treeclicker/AdminPanel';
import Footer from '@/components/Footer';
import sitemap from '@/app/sitemap';
import { TREECLICKER_ADMIN_PATH, TREECLICKER_PATHS } from '@/lib/treeclicker';

const API = 'https://api.example.test';
const TOKEN = 'header.payload.signature';
const EMAIL = 'admin@example.test';
const PASSWORD = 'Secret123';

type Answer = Response | Error | (() => Response | Promise<Response>);

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const TERMS = { key: 'terms', locale: 'en', title: 'Terms for Treeclicker', bodyMarkdown: 'The terms text.', updatedAt: '2026-12-01T10:00:00Z', version: '4' };
const PRIVACY = { key: 'privacy', locale: 'en', title: 'Privacy policy for Treeclicker', bodyMarkdown: 'The privacy text.', updatedAt: '2026-12-01T10:00:00Z', version: '2' };
const PAGES = [TERMS, PRIVACY];
const REVISIONS = [
    { id: 9, savedAt: '2026-12-01T10:00:00Z', title: 'Terms for Treeclicker' },
    { id: 8, savedAt: '2026-11-01T10:00:00Z', title: 'Older terms title' },
];
const REVISION_8 = { id: 8, key: 'terms', locale: 'en', title: 'Older terms title', bodyMarkdown: 'Older body text.', savedAt: '2026-11-01T10:00:00Z', savedBy: 'u1' };

const loginOk = () => json({ token: TOKEN, refreshToken: 'r', emailVerified: true, pendingConsents: [] });
const pages = () => json(PAGES);
const revisions = () => json(REVISIONS);

/**
 * Answers by "METHOD /path". A list is a queue that is used up, a function answers every time.
 * A call that nothing answers fails the test.
 */
function mockApi(routes: Record<string, Answer[] | (() => Response | Promise<Response>)>) {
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
function session(extra: Record<string, Answer[] | (() => Response | Promise<Response>)> = {}) {
    return mockApi({
        'POST /api/auth/login': [loginOk()],
        'GET /api/content/legal': pages,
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

async function fillSignIn(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Email address'), EMAIL);
    await user.type(screen.getByLabelText('Password'), PASSWORD);
}

async function signIn() {
    const user = userEvent.setup();
    render(<AdminPanel apiUrl={API} />);
    await fillSignIn(user);
    await user.click(signInButton());
    return user;
}

async function openEditor(extra: Record<string, Answer[] | (() => Response | Promise<Response>)> = {}) {
    const fetchMock = session(extra);
    const user = await signIn();
    expect(await screen.findByLabelText('Title')).toHaveValue(TERMS.title);
    return { fetchMock, user };
}

afterEach(() => {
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
        expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
        expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
        expect(screen.getByLabelText('Password')).not.toHaveAttribute('name');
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
        await user.type(screen.getByLabelText('Password'), PASSWORD);
        expect(signInButton()).toBeEnabled();
    });

    it('sends nothing while the button is disabled', async () => {
        const fetchMock = mockApi({});
        const user = userEvent.setup();
        render(<AdminPanel apiUrl={API} />);
        await user.type(screen.getByLabelText('Email address'), EMAIL);
        await user.type(screen.getByLabelText('Password'), '{Enter}');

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

    it('keeps the token and the password out of storage and cookies', async () => {
        const { user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(localStorage.length + sessionStorage.length).toBe(0);
        expect(document.cookie).toBe('');
    });

    it('clears the password after the login call and shows the sign-in form again after sign out', async () => {
        const { user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Sign out' }));

        expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
        expect(screen.getByLabelText('Password')).toHaveValue('');
    });

    it('clears the password and keeps the form when the sign-in fails', async () => {
        mockApi({ 'POST /api/auth/login': [json({ message: 'x', code: 'invalidCredentials' }, 401)] });
        await signIn();

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(screen.getByLabelText('Password')).toHaveValue('');
    });

    it('moves focus to the result', async () => {
        mockApi({ 'POST /api/auth/login': [json({ code: 'invalidCredentials' }, 401)] });
        await signIn();

        expect(await screen.findByRole('alert')).toHaveFocus();
    });
});

describe('sign-in results', () => {
    async function failWith(answers: Answer[]) {
        const fetchMock = mockApi({ 'POST /api/auth/login': answers, 'GET /api/content/legal': pages });
        await signIn();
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
            'GET /api/content/legal': [new Response(null, { status: 403 })],
        });
        await signIn();

        expect(await screen.findByRole('alert')).toHaveTextContent('This account is not an admin. You are not signed in.');
        expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
        expect(screen.getByLabelText('Password')).toHaveValue('');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('says the sign-in failed when the admin check gives an error', async () => {
        mockApi({ 'POST /api/auth/login': [loginOk()], 'GET /api/content/legal': [json({}, 500)] });
        await signIn();
        expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
    });

    it('says there is no connection when the admin check cannot reach the API', async () => {
        mockApi({ 'POST /api/auth/login': [loginOk()], 'GET /api/content/legal': [new TypeError('Failed to fetch')] });
        await signIn();
        expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
    });

    it('can sign in again after a failure', async () => {
        const fetchMock = await failWith([json({ code: 'invalidCredentials' }, 401), loginOk()]);
        await screen.findByRole('alert');
        const user = userEvent.setup();
        await user.type(screen.getByLabelText('Password'), PASSWORD);
        await user.click(signInButton());

        expect(await screen.findByLabelText('Title')).toBeInTheDocument();
        expect(fetchMock.mock.calls.length).toBeGreaterThan(2);
    });
});

describe('editor', () => {
    it('loads the pages with Terms first and shows the note about the public pages', async () => {
        await openEditor();

        expect(screen.getByLabelText('Content (Markdown)')).toHaveValue(TERMS.bodyMarkdown);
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
        const saved = { ...TERMS, title: 'New title', version: '5' };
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
        await waitFor(() => expect(field).toHaveAccessibleDescription('At most 200 characters.'));
        expect(field).toHaveAttribute('aria-invalid', 'true');
    });

    it('shows a required error from the API under the title field', async () => {
        const problem = { errors: { Title: ['Required'] }, codes: { Title: ['required'] } };
        const { user } = await openEditor({ 'PUT /api/content/legal/terms/en': [json(problem, 400)] });
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('Required.'));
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

    it('drops the token and shows the sign-in form when a save gets 401', async () => {
        const { fetchMock, user } = await openEditor({ 'PUT /api/content/legal/terms/en': [json({}, 401)] });
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(await screen.findByText('Your sign-in ended. Sign in again.')).toBeInTheDocument();
        expect(screen.getByLabelText('Email address')).toBeInTheDocument();
        expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
        expect(localStorage.length + sessionStorage.length).toBe(0);
        expect(calls(fetchMock).filter(c => c.method === 'PUT')).toHaveLength(1);
    });

    it('drops the token when loading the pages gets 401', async () => {
        mockApi({ 'POST /api/auth/login': [loginOk()], 'GET /api/content/legal': [pages(), json({}, 401)] });
        await signIn();

        expect(await screen.findByText('Your sign-in ended. Sign in again.')).toBeInTheDocument();
        expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    });

    it('sends no admin call after the token is dropped', async () => {
        const { fetchMock, user } = await openEditor({ 'PUT /api/content/legal/terms/en': [json({}, 401)] });
        await user.click(screen.getByRole('button', { name: 'Save' }));
        await screen.findByText('Your sign-in ended. Sign in again.');
        const count = fetchMock.mock.calls.length;
        await new Promise(resolve => setTimeout(resolve, 20));

        expect(fetchMock.mock.calls.length).toBe(count);
    });
});

describe('ask players to accept again', () => {
    const EFFECTIVE = '2026-12-12T10:30:00Z';
    const effective = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'long' }).format(new Date(EFFECTIVE));
    const acceptRoute = 'POST /api/admin/legal/terms/require-acceptance';
    const CONFIRM = 'Every player must accept the terms again before cloud save works for them. Save your changes first. This cannot be undone.';
    const acceptTerms = () => screen.getByRole('button', { name: 'Ask players to accept the terms again' });

    it('has one button per document under a heading', async () => {
        await openEditor();

        expect(screen.getByRole('heading', { name: 'Ask players to accept again' })).toBeInTheDocument();
        expect(acceptTerms()).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' })).toBeInTheDocument();
    });

    it('opens a confirm step in place and sends nothing', async () => {
        const { fetchMock, user } = await openEditor();
        const before = fetchMock.mock.calls.length;
        await user.click(acceptTerms());

        expect(screen.getByText(CONFIRM)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Ask players' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
        expect(fetchMock.mock.calls.length).toBe(before);
    });

    it('uses the privacy policy wording for the privacy policy', async () => {
        const { user } = await openEditor();
        await user.click(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' }));

        expect(
            screen.getByText('Every player must accept the privacy policy again before cloud save works for them. Save your changes first. This cannot be undone.'),
        ).toBeInTheDocument();
    });

    it('sends nothing when the admin cancels', async () => {
        const { fetchMock, user } = await openEditor();
        const before = fetchMock.mock.calls.length;
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.queryByText(CONFIRM)).not.toBeInTheDocument();
        expect(fetchMock.mock.calls.length).toBe(before);
        expect(calls(fetchMock).some(c => c.url.includes('require-acceptance'))).toBe(false);
    });

    it('sends a POST with the token and no body, then reads the stored page, and shows the time', async () => {
        const { fetchMock, user } = await openEditor({
            [acceptRoute]: [json({ document: 'terms', version: '4', effectiveFrom: EFFECTIVE })],
        });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText(`Players must accept the terms again from ${effective}.`)).toBeInTheDocument();
        const all = calls(fetchMock);
        const index = all.findIndex(c => c.url.includes('require-acceptance'));
        expect(all[index]).toMatchObject({ method: 'POST', url: `${API}/api/admin/legal/terms/require-acceptance` });
        expect(all[index]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(all[index]!.body).toBeNull();
        expect(all[index + 1]).toMatchObject({ method: 'GET', url: `${API}/api/content/legal` });
        expect(all[index + 1]!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(screen.queryByText(/is not the version/)).not.toBeInTheDocument();
    });

    it('sends the privacy key for the privacy policy', async () => {
        const { fetchMock, user } = await openEditor({
            'POST /api/admin/legal/privacy/require-acceptance': [json({ document: 'privacy', version: '2', effectiveFrom: EFFECTIVE })],
        });
        await user.click(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' }));
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText(`Players must accept the privacy policy again from ${effective}.`)).toBeInTheDocument();
        expect(calls(fetchMock).some(c => c.url === `${API}/api/admin/legal/privacy/require-acceptance`)).toBe(true);
    });

    it('says plainly when the version in the answer is not the stored version', async () => {
        const { user } = await openEditor({
            [acceptRoute]: [json({ document: 'terms', version: '3', effectiveFrom: EFFECTIVE })],
        });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText(`Players must accept the terms again from ${effective}.`)).toBeInTheDocument();
        expect(
            screen.getByText('The version players must accept is not the version of the stored terms. Save your changes and ask players again.'),
        ).toBeInTheDocument();
    });

    it('says when the stored version could not be read', async () => {
        const { user } = await openEditor({
            [acceptRoute]: [json({ document: 'terms', version: '4', effectiveFrom: EFFECTIVE })],
            'GET /api/content/legal': [pages(), pages(), json({}, 500)],
        });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText('We could not check the version of the stored terms.')).toBeInTheDocument();
    });

    it('sends one request for a double press', async () => {
        let release: (value: Response) => void = () => {};
        const pending = new Promise<Response>(resolve => (release = resolve));
        const { fetchMock, user } = await openEditor({ [acceptRoute]: () => pending });
        await user.click(acceptTerms());
        await user.dblClick(screen.getByRole('button', { name: 'Ask players' }));

        expect(calls(fetchMock).filter(c => c.url.includes('require-acceptance'))).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Ask players to accept the privacy policy again' })).toBeDisabled();
        release(json({ document: 'terms', version: '4', effectiveFrom: EFFECTIVE }));
        await screen.findByText(`Players must accept the terms again from ${effective}.`);
    });

    it('shows the wait on 429', async () => {
        const { user } = await openEditor({ [acceptRoute]: [json({}, 429, { 'Retry-After': '45' })] });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText('Too many requests. Wait 45 seconds and try again.')).toBeInTheDocument();
        expect(acceptTerms()).toBeEnabled();
    });

    it('says when there is no connection', async () => {
        const { user } = await openEditor({ [acceptRoute]: [new TypeError('Failed to fetch')] });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText('We could not reach the server. We do not know if players were asked. Check your connection and try again.')).toBeInTheDocument();
    });

    it('says something went wrong for any other failure', async () => {
        const { user } = await openEditor({ [acceptRoute]: [json({ detail: 'Secret' }, 500)] });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
        expect(screen.queryByText(/Secret/)).not.toBeInTheDocument();
    });

    it('drops the token when the call gets 401', async () => {
        const { user } = await openEditor({ [acceptRoute]: [json({}, 401)] });
        await user.click(acceptTerms());
        await user.click(screen.getByRole('button', { name: 'Ask players' }));

        expect(await screen.findByText('Your sign-in ended. Sign in again.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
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

    it('renders the panel in the Treeclicker frame', async () => {
        const { default: Page } = await load(API);
        mockApi({});
        render(<Page />);

        expect(screen.getByRole('main')).toHaveAttribute('lang', 'en');
        expect(screen.getByRole('heading', { level: 1, name: 'Treeclicker legal pages' })).toBeInTheDocument();
        expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    });

    it('shows the unavailable state and makes no request when the API address is empty', async () => {
        const { default: Page } = await load('');
        const fetchMock = mockApi({});
        render(<Page />);

        expect(screen.getByText(/is not available right now/)).toBeInTheDocument();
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
