import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { COMPANY } from '@/lib/company';
import { getLegalDocument, LEGAL_REVALIDATE } from '@/lib/legalDocument';
import LegalDocumentView from '@/components/treeclicker/LegalDocumentView';
import Unavailable from '@/components/treeclicker/Unavailable';
import LegalPage, { generateMetadata, generateStaticParams } from '@/app/treeclicker/[doc]/page';

const API = 'https://api.example.test';

const page = {
    key: 'privacy',
    locale: 'en',
    title: 'Privacy policy',
    bodyMarkdown: '## What we keep\n\nYour **email** and [the rules](https://example.test/rules).',
    updatedAt: '2026-11-29T07:22:47.661610Z',
    version: '2026-11-29T07:22:47.661610Z',
};

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', API);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('getLegalDocument', () => {
    it('reads the English text from the API and caches it for an hour', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(page));

        const result = await getLegalDocument('privacy');

        expect(result).toEqual(page);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0]!;
        expect(String(url)).toBe(`${API}/api/content/legal/privacy?locale=en`);
        expect(init).toMatchObject({ next: { revalidate: 3600 } });
        expect(LEGAL_REVALIDATE).toBe(3600);
    });

    it('throws when the API cannot be reached, so nothing is cached', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
        await expect(getLegalDocument('terms')).rejects.toThrow();
    });

    it('throws when the API answers with an error or has no text', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ code: 'x' }, 500));
        await expect(getLegalDocument('terms')).rejects.toThrow();
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ code: 'notFound' }, 404));
        await expect(getLegalDocument('terms')).rejects.toThrow();
    });
});

describe('LegalDocumentView', () => {
    it('shows the title, the text and the date of the last update', () => {
        render(<LegalDocumentView page={page} />);

        expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: 'What we keep' })).toBeInTheDocument();
        expect(screen.getByText('email')).toBeInTheDocument();
        expect(screen.getByText(/Last updated/)).toHaveTextContent('Last updated: 29 November 2026');
        expect(screen.getByRole('link', { name: 'the rules' })).toHaveAttribute('href', 'https://example.test/rules');
    });

    it('does not let a script in the text reach the page as an element', () => {
        const body = 'Hello <script>window.hacked = true</script>\n\n<img src=x onerror="window.hacked = true">\n\n[bad](javascript:alert(1))';
        const { container } = render(<LegalDocumentView page={{ ...page, bodyMarkdown: body }} />);

        expect(container.querySelector('script')).toBeNull();
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('[onerror]')).toBeNull();
        expect(container.querySelector('a[href^="javascript"]')).toBeNull();
        expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
    });
});

describe('LegalDocumentView markup', () => {
    it('puts no node attribute on any element', () => {
        const body = ['# A', '## B', '### C', 'text [l](https://example.test) **b** `c`', '- x', '1. y', '> q', '---', '| a | b |\n| - | - |\n| 1 | 2 |'].join('\n\n');
        const { container } = render(<LegalDocumentView page={{ ...page, bodyMarkdown: body }} />);
        expect(container.querySelectorAll('*').length).toBeGreaterThan(10);
        expect(container.querySelectorAll('[node]')).toHaveLength(0);
        expect(container.innerHTML).not.toContain('[object Object]');
    });
});

describe('Unavailable for the delete page', () => {
    it('says deleting is not available and gives the contact email', () => {
        render(<Unavailable kind="delete" />);

        expect(screen.getByText(/Deleting is not available right now/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: COMPANY.email })).toHaveAttribute('href', `mailto:${COMPANY.email}`);
        expect(screen.queryByText(/The text is not available/)).toBeNull();
    });
});

describe('Unavailable', () => {
    it('says the text is not available and gives the contact email', () => {
        render(<Unavailable />);

        expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
        expect(screen.getByText(/not available right now/i)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: COMPANY.email })).toHaveAttribute('href', `mailto:${COMPANY.email}`);
    });
});

describe('the legal page route', () => {
    const params = (doc: string) => ({ params: Promise.resolve({ doc }) });

    it('lists no pages at build time, so the build does not need the API', async () => {
        expect(generateStaticParams()).toEqual([]);
    });

    it('has English metadata and a canonical address', async () => {
        const privacy = await generateMetadata(params('privacy'));
        expect(privacy.title).toBe('Privacy policy for Tree Clicker');
        expect(privacy.description).toMatch(/Tree Clicker/);
        expect(privacy.alternates?.canonical).toBe('/treeclicker/privacy');
        const terms = await generateMetadata(params('terms'));
        expect(terms.title).toBe('Terms for Tree Clicker');
        expect(terms.alternates?.canonical).toBe('/treeclicker/terms');
    });

    it('does not let search engines index the page while the setting is empty', async () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', '');
        expect((await generateMetadata(params('privacy'))).robots).toMatchObject({ index: false });
    });

    it('marks the main element as English and shows the text', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(page));
        render(await LegalPage(params('privacy')));

        expect(screen.getByRole('main')).toHaveAttribute('lang', 'en');
        expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument();
    });

    it('shows the unavailable state without calling the API when the setting is empty', async () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', '');
        const fetchMock = vi.spyOn(globalThis, 'fetch');
        render(await LegalPage(params('terms')));

        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.getByRole('main')).toHaveAttribute('lang', 'en');
        expect(screen.getByText(/not available right now/i)).toBeInTheDocument();
    });

    it('lets the error from an unreachable API through, so the answer is an error status', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
        await expect(LegalPage(params('privacy'))).rejects.toThrow();
    });

    it('answers 404 for any other document', async () => {
        await expect(LegalPage(params('cookies'))).rejects.toMatchObject({ digest: expect.stringContaining('404') });
    });
});
