import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DeleteAccountForm from '@/components/treeclicker/DeleteAccountForm';
import { COMPANY } from '@/lib/company';

const API = 'https://api.example.test';
const USER_ID = '7b0f3c52-1111-4222-8333-944455556666';

function jwt(sub: string) {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'HS256' })}.${part({ sub })}.signature`;
}

const TOKEN = jwt(USER_ID);

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const loginOk = () => json({ token: TOKEN, refreshToken: 'r', emailVerified: true, pendingConsents: [] });
const deleted = () => new Response(null, { status: 204 });

function mockApi(...answers: Array<Response | Error>) {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    for (const answer of answers) {
        if (answer instanceof Error) fetchMock.mockRejectedValueOnce(answer);
        else fetchMock.mockResolvedValueOnce(answer);
    }
    return fetchMock;
}

const button = () => screen.getByRole('button', { name: 'Delete account' });

async function fill(user: ReturnType<typeof userEvent.setup>, { tick = true } = {}) {
    await user.type(screen.getByLabelText('Email address'), 'player@example.test');
    await user.type(screen.getByLabelText('Password'), 'Secret123');
    if (tick) await user.click(screen.getByRole('checkbox', { name: 'I understand that this cannot be undone' }));
}

async function submit(answers: Array<Response | Error>) {
    const fetchMock = mockApi(...answers);
    const user = userEvent.setup();
    render(<DeleteAccountForm apiUrl={API} />);
    await fill(user);
    await user.click(button());
    return fetchMock;
}

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe('DeleteAccountForm fields', () => {
    it('ties labels to fields and asks a password manager for the right values', () => {
        render(<DeleteAccountForm apiUrl={API} />);

        expect(screen.getByLabelText('Email address')).toHaveAttribute('autocomplete', 'username');
        expect(screen.getByLabelText('Email address')).toHaveAttribute('type', 'email');
        expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
        expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    });

    it('keeps the button disabled until both fields are filled and the box is ticked', async () => {
        const user = userEvent.setup();
        render(<DeleteAccountForm apiUrl={API} />);
        const box = screen.getByRole('checkbox', { name: 'I understand that this cannot be undone' });

        await waitFor(() => expect(button()).toBeDisabled());
        expect(button()).toHaveAccessibleDescription(/Enter your email address and password and tick the box/);

        await user.click(box);
        expect(button()).toBeDisabled();
        await user.type(screen.getByLabelText('Email address'), 'player@example.test');
        expect(button()).toBeDisabled();
        await user.type(screen.getByLabelText('Password'), 'Secret123');
        expect(button()).toBeEnabled();
        expect(button()).toHaveAccessibleDescription('This cannot be undone.');

        await user.click(box);
        expect(button()).toBeDisabled();
    });

    it('keeps the password out of the input value attribute and of React state', async () => {
        const user = userEvent.setup();
        render(<DeleteAccountForm apiUrl={API} />);
        await user.type(screen.getByLabelText('Password'), 'Secret123');

        expect(screen.getByLabelText('Password')).toHaveValue('Secret123');
        expect(screen.getByLabelText('Password')).not.toHaveAttribute('value');
    });

    it('is disabled with a reason when the API address is not set', () => {
        render(<DeleteAccountForm apiUrl="" />);

        expect(screen.getByLabelText('Email address')).toBeDisabled();
        expect(screen.getByLabelText('Password')).toBeDisabled();
        expect(screen.getByRole('checkbox')).toBeDisabled();
        expect(button()).toBeDisabled();
        expect(button()).toHaveAccessibleDescription(/Deleting is not available right now. Write to .* to delete your account./);
    });
});

describe('DeleteAccountForm calls', () => {
    it('signs in, then deletes with the token, and shows that the account is gone', async () => {
        const fetchMock = await submit([loginOk(), deleted()]);

        expect(await screen.findByRole('status')).toHaveTextContent('Your account and your cloud save are deleted. The game save on your phone stays.');
        expect(fetchMock).toHaveBeenCalledTimes(2);

        const [loginUrl, loginInit] = fetchMock.mock.calls[0]!;
        expect(String(loginUrl)).toBe(`${API}/api/auth/login`);
        expect(loginInit?.method).toBe('POST');
        expect(JSON.parse(String(loginInit?.body))).toEqual({ email: 'player@example.test', password: 'Secret123' });

        const [deleteUrl, deleteInit] = fetchMock.mock.calls[1]!;
        expect(String(deleteUrl)).toBe(`${API}/api/users/${USER_ID}/account`);
        expect(deleteInit?.method).toBe('DELETE');
        expect(new Headers(deleteInit?.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(deleteInit?.body ?? null).toBeNull();
    });

    it('moves focus to the result and clears the password', async () => {
        await submit([loginOk(), deleted()]);

        const result = await screen.findByRole('status');
        expect(result).toHaveFocus();
        expect(screen.getByLabelText('Password')).toHaveValue('');
        expect(button()).toBeDisabled();
    });

    it('sends the password only to the API, never to the site itself', async () => {
        const fetchMock = await submit([loginOk(), deleted()]);
        await screen.findByRole('status');

        for (const [url] of fetchMock.mock.calls) {
            expect(new URL(String(url), window.location.href).origin).toBe(API);
            expect(String(url)).not.toContain('Secret123');
        }
    });

    it('keeps the token out of storage and cookies', async () => {
        await submit([loginOk(), deleted()]);
        await screen.findByRole('status');

        expect(localStorage.length + sessionStorage.length).toBe(0);
        expect(document.cookie).toBe('');
    });

    it('does not send anything while the button is disabled', async () => {
        const fetchMock = mockApi();
        const user = userEvent.setup();
        render(<DeleteAccountForm apiUrl={API} />);
        await fill(user, { tick: false });
        await user.type(screen.getByLabelText('Password'), '{Enter}');

        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('DeleteAccountForm results', () => {
    it('says the email or password is wrong on 401 invalidCredentials', async () => {
        const fetchMock = await submit([json({ message: 'Invalid email or password.', code: 'invalidCredentials' }, 401)]);

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('The email address or the password is wrong.');
        expect(alert).not.toHaveTextContent('Invalid email or password.');
        expect(alert).toHaveFocus();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(button()).toBeEnabled();
        expect(screen.getByLabelText('Password')).toHaveValue('Secret123');
    });

    it('shows the wait from Retry-After on 429', async () => {
        await submit([json({ message: 'Too many requests', code: 'tooManyRequests' }, 429, { 'Retry-After': '60' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait 1 minute and try again.');
    });

    it('rounds the wait up to whole minutes', async () => {
        await submit([json({ code: 'tooManyRequests' }, 429, { 'Retry-After': '150' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Wait 3 minutes');
    });

    it('shows seconds for a short wait', async () => {
        await submit([json({ code: 'tooManyRequests' }, 429, { 'Retry-After': '20' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Wait 20 seconds');
    });

    it('asks to wait a while when Retry-After is missing', async () => {
        await submit([json({ code: 'tooManyRequests' }, 429)]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Wait a while and try again.');
    });

    it('says the account is locked for up to 30 minutes', async () => {
        await submit([json({ message: 'locked', code: 'lockedOut' }, 401)]);
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Too many wrong passwords. The account is locked for up to 30 minutes. Try again after that.',
        );
    });

    it('uses the wait from Retry-After for a locked account when there is one', async () => {
        await submit([json({ code: 'lockedOut' }, 401, { 'Retry-After': '1200' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many wrong passwords. The account is locked. Wait 20 minutes and try again.');
    });

    it('says there is no connection when sign-in cannot reach the API', async () => {
        await submit([new TypeError('Failed to fetch')]);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('We could not reach the server');
        expect(alert).toHaveTextContent('Your account was not deleted');
    });

    it('shows the contact email for any other failure and ignores the server message', async () => {
        await submit([json({ message: 'Secret server detail', code: 'somethingNew' }, 500)]);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Something went wrong');
        expect(alert).not.toHaveTextContent('Secret server detail');
        expect(within(alert).getByRole('link', { name: COMPANY.email })).toHaveAttribute('href', `mailto:${COMPANY.email}`);
    });

    it('treats an unknown 401 code as a general failure', async () => {
        await submit([json({ message: 'x', code: 'brandNewCode' }, 401)]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    });

    it('says the account was not deleted when sign-in worked and the delete failed', async () => {
        const fetchMock = await submit([loginOk(), json({ message: 'boom', code: 'oops' }, 500)]);

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('You signed in, but your account was not deleted. You can try again.');
        expect(alert).toHaveFocus();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(button()).toBeEnabled();
    });

    it('can be tried again after a failed delete', async () => {
        await submit([loginOk(), json({ code: 'accountChangeConflict' }, 409)]);
        await screen.findByRole('alert');
        mockApi(loginOk(), deleted());

        await userEvent.setup().click(button());

        expect(await screen.findByRole('status')).toHaveTextContent('Your account and your cloud save are deleted. The game save on your phone stays.');
    });

    it('sends the player to the contact email when the account cannot be deleted here', async () => {
        await submit([loginOk(), json({ message: 'last', code: 'lastAdmin' }, 409)]);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('cannot be deleted here');
        expect(within(alert).getByRole('link', { name: COMPANY.email })).toBeInTheDocument();
    });

    it('does not claim the account is kept when the delete answer was lost', async () => {
        await submit([loginOk(), new TypeError('Failed to fetch')]);
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'We do not know if your account was deleted. Try again. If it says the email address or the password is wrong, the account is gone.',
        );
    });

    it('shows the wait when the delete call is rate limited', async () => {
        await submit([loginOk(), json({ code: 'tooManyRequests' }, 429, { 'Retry-After': '60' })]);
        expect(await screen.findByRole('alert')).toHaveTextContent('Wait 1 minute');
    });

    it('disables the button while the calls run', async () => {
        let release: (value: Response) => void = () => {};
        const pending = new Promise<Response>(resolve => (release = resolve));
        vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(pending);
        const user = userEvent.setup();
        render(<DeleteAccountForm apiUrl={API} />);
        await fill(user);
        await user.click(button());

        expect(button()).toBeDisabled();
        expect(button()).toHaveAttribute('aria-busy', 'true');
        expect(button()).toHaveAccessibleDescription(/Deleting your account/);

        release(json({ code: 'invalidCredentials' }, 401));
        expect(await screen.findByRole('alert')).toBeInTheDocument();
    });
});
