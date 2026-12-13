import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DeleteAccountForm from '@/components/treeclicker/DeleteAccountForm';
import { userIdFromToken } from '@/lib/deleteAccount';
import { apiBaseUrl } from '@/lib/treeclicker';
import { generateMetadata } from '@/app/treeclicker/[doc]/page';
import { metadata as deleteMetadata } from '@/app/treeclicker/delete-account/page';

const API = 'https://api.example.test';

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
});

function jwt(sub: string) {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'none' })}.${part({ sub })}.sig`;
}

describe('apiBaseUrl', () => {
    const cases: Array<[string, string]> = [
        ['https://api.example.com', 'https://api.example.com'],
        ['https://api.example.com/', 'https://api.example.com'],
        ['http://localhost:4100', 'http://localhost:4100'],
        ['http://127.0.0.1:4100', 'http://127.0.0.1:4100'],
        ['', ''],
        ['javascript:alert(1)', ''],
        ['ftp://api.example.com', ''],
        ['https://*.example.org', ''],
        ['https://api example.com', ''],
        [' https://api.example.com', ''],
        ['http://api.example.com', ''],
        ['http://localhost.evil.test', ''],
        ['https://user:pass@api.example.com', ''],
        ['not a url', ''],
        ['https://api.example.com/v1', ''],
        ['https://api.example.com/v1/', ''],
        ['https://api.example.com//', ''],
        ['https://api.example.com?x=1', ''],
        ['https://api.example.com/?', ''],
        ['https://api.example.com/#top', ''],
        ['https://api.example.com#', ''],
        ['http://localhost:4100/api', ''],
    ];

    it.each(cases)('reads %j as %j', (value, expected) => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', value);
        expect(apiBaseUrl()).toBe(expected);
    });
});

describe('userIdFromToken', () => {
    const guid = '7b0f3c52-1111-4222-8333-944455556666';

    it('accepts a GUID', () => {
        expect(userIdFromToken(jwt(guid))).toBe(guid);
    });

    it.each(['..', '', 'a/b', 'user-1', `${guid}/x`, '../account'])('refuses %j', sub => {
        expect(userIdFromToken(jwt(sub))).toBeNull();
    });

    it('makes no delete call for an id that is not a GUID', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ token: jwt('../other') }), { status: 200, headers: { 'content-type': 'application/json' } }),
        );
        const user = userEvent.setup();
        render(<DeleteAccountForm apiUrl={API} />);
        await user.type(screen.getByLabelText('Email address'), 'a@example.test');
        await user.type(screen.getByLabelText('Password'), 'Secret123');
        await user.click(screen.getByRole('checkbox'));
        await user.click(screen.getByRole('button', { name: 'Delete account' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('your account was not deleted');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe('DeleteAccountForm markup', () => {
    it('renders the button disabled on the server', () => {
        const html = renderToString(<DeleteAccountForm apiUrl={API} />);
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Delete account<\/button>/);
    });

    it('has no name on the email and password fields and keeps autocomplete', () => {
        render(<DeleteAccountForm apiUrl={API} />);
        for (const label of ['Email address', 'Password']) {
            expect(screen.getByLabelText(label)).not.toHaveAttribute('name');
        }
        expect(screen.getByLabelText('Email address')).toHaveAttribute('autocomplete', 'username');
        expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
    });

    it('sends one login for a double press', async () => {
        let release: (value: Response) => void = () => {};
        const pending = new Promise<Response>(resolve => (release = resolve));
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockReturnValue(pending);
        const user = userEvent.setup();
        render(<DeleteAccountForm apiUrl={API} />);
        await user.type(screen.getByLabelText('Email address'), 'a@example.test');
        await user.type(screen.getByLabelText('Password'), 'Secret123');
        await user.click(screen.getByRole('checkbox'));
        const button = screen.getByRole('button', { name: 'Delete account' });
        await user.dblClick(button);

        expect(fetchMock).toHaveBeenCalledTimes(1);
        release(new Response('{}', { status: 401 }));
    });

    it('announces the busy state', () => {
        render(<DeleteAccountForm apiUrl={API} />);
        expect(document.getElementById('delete-reason')).toHaveAttribute('aria-live', 'polite');
    });
});

describe('metadata', () => {
    it('sets English Open Graph and Twitter data on the legal pages and keeps the site name and type', async () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', API);
        for (const doc of ['privacy', 'terms']) {
            const meta = await generateMetadata({ params: Promise.resolve({ doc }) });
            expect(meta.openGraph).toMatchObject({ type: 'website', siteName: 'Sjølyst Innovation', locale: 'en_US' });
            expect(meta.twitter).toMatchObject({ card: 'summary_large_image', title: meta.title, description: meta.description });
            expect(String(meta.description)).toMatch(/Tree Clicker/);
        }
    });

    it('does the same on the delete account page', () => {
        expect(deleteMetadata.openGraph).toMatchObject({ type: 'website', siteName: 'Sjølyst Innovation' });
        expect(deleteMetadata.twitter).toMatchObject({
            title: 'Delete your Tree Clicker account',
            description: deleteMetadata.description,
        });
    });
});

describe('next.config headers', () => {
    const OLD_POLICY =
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; font-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";

    async function rules(api: string) {
        vi.resetModules();
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('NEXT_PUBLIC_API_URL', api);
        const config = (await import('../../next.config')).default;
        return (await config.headers!()) as Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    }

    const policyOf = (rule: { headers: Array<{ key: string; value: string }> }) =>
        rule.headers.find(h => h.key === 'Content-Security-Policy')?.value;

    const API_PATHS = ['/treeclicker/delete-account', '/treeclicker/admin'];

    it('keeps the old policy on every route and adds the API origin last, one rule per API page', async () => {
        const all = await rules(API);
        const policies = all.filter(rule => policyOf(rule));
        const apiRules = policies.slice(-API_PATHS.length);

        expect(all.slice(-API_PATHS.length)).toEqual(apiRules);
        expect(apiRules.map(rule => rule.source)).toEqual(API_PATHS);
        for (const rule of apiRules) {
            expect(policyOf(rule)).toBe(OLD_POLICY.replace("connect-src 'self'", `connect-src 'self' ${API}`));
        }
        for (const rule of policies.slice(0, -API_PATHS.length)) expect(policyOf(rule)).toBe(OLD_POLICY);
        expect(policies.filter(rule => API_PATHS.includes(rule.source))).toHaveLength(API_PATHS.length);
    });

    it('adds no rule when the setting is empty', async () => {
        const all = await rules('');
        expect(all.filter(rule => API_PATHS.includes(rule.source))).toHaveLength(0);
        for (const rule of all.filter(r => policyOf(r))) expect(policyOf(rule)).toBe(OLD_POLICY);
    });

    it('adds no rule for an address that is not accepted', async () => {
        const all = await rules('https://*.example.org');
        expect(all.filter(rule => API_PATHS.includes(rule.source))).toHaveLength(0);
    });
});
