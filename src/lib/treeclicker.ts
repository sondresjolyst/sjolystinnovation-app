import type { Metadata } from 'next';
import { COMPANY } from './company';

export type LegalDocKey = 'privacy' | 'terms';

export const TREECLICKER_PATHS = {
    privacy: '/treeclicker/privacy',
    terms: '/treeclicker/terms',
    deleteAccount: '/treeclicker/delete-account',
} as const;

/** Kept out of TREECLICKER_PATHS, which feeds the sitemap and the footer. */
export const TREECLICKER_ADMIN_PATH = '/treeclicker/admin';

export const LEGAL_DOCS: Record<LegalDocKey, { title: string; linkLabel: string; description: string; path: string }> = {
    privacy: {
        title: 'Privacy policy for Tree Clicker',
        linkLabel: 'Privacy policy',
        description: 'How Tree Clicker handles your data, from Sjølyst Innovation AS.',
        path: TREECLICKER_PATHS.privacy,
    },
    terms: {
        title: 'Terms for Tree Clicker',
        linkLabel: 'Terms',
        description: 'The terms for the game Tree Clicker, from Sjølyst Innovation AS.',
        path: TREECLICKER_PATHS.terms,
    },
};

export function isLegalDoc(value: string): value is LegalDocKey {
    return Object.hasOwn(LEGAL_DOCS, value);
}

/**
 * The game API's base URL without a trailing slash, or an empty string when the setting is empty
 * or not acceptable. Only an origin is accepted, with no path, query or hash. Only https is accepted, plus http on localhost and 127.0.0.1 for local testing. The literal `process.env.NEXT_PUBLIC_API_URL` is what Next inlines at build time.
 */
export function apiBaseUrl(): string {
    const value = process.env.NEXT_PUBLIC_API_URL;
    if (!value || /[\s*]/.test(value)) return '';
    try {
        const url = new URL(value);
        if (url.username || url.password || !url.hostname) return '';
        if (url.pathname !== '/' || url.search || url.hash || /[?#]/.test(value)) return '';
        const local = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
        if (url.protocol !== 'https:' && !local) return '';
        return url.toString().replace(/\/$/, '');
    } catch {
        return '';
    }
}

export function treeclickerEnabled(): boolean {
    return apiBaseUrl() !== '';
}

/**
 * English metadata for a Treeclicker page. Open Graph and Twitter replace the root's whole entries,
 * so the site name, type and card are repeated here.
 */
export function treeclickerMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
    return {
        title,
        description,
        alternates: { canonical: path },
        openGraph: { type: 'website', siteName: COMPANY.name, locale: 'en_US', url: path, title, description },
        twitter: { card: 'summary_large_image', title, description },
        ...(treeclickerEnabled() ? {} : { robots: { index: false, follow: false } }),
    };
}
