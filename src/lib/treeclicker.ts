export type LegalDocKey = 'privacy' | 'terms';

export const TREECLICKER_PATHS = {
    privacy: '/treeclicker/privacy',
    terms: '/treeclicker/terms',
    deleteAccount: '/treeclicker/delete-account',
} as const;

export const LEGAL_DOCS: Record<LegalDocKey, { title: string; linkLabel: string; description: string; path: string }> = {
    privacy: {
        title: 'Privacy policy for Treeclicker',
        linkLabel: 'Privacy policy',
        description: 'How Treeclicker handles your data, from Sjølyst Innovation AS.',
        path: TREECLICKER_PATHS.privacy,
    },
    terms: {
        title: 'Terms of use for Treeclicker',
        linkLabel: 'Terms of use',
        description: 'The terms of use for the game Treeclicker, from Sjølyst Innovation AS.',
        path: TREECLICKER_PATHS.terms,
    },
};

export function isLegalDoc(value: string): value is LegalDocKey {
    return Object.hasOwn(LEGAL_DOCS, value);
}

/**
 * The game API's base URL without a trailing slash, or an empty string when the setting is empty
 * or not a URL. The literal `process.env.NEXT_PUBLIC_API_URL` is what Next inlines at build time.
 */
export function apiBaseUrl(): string {
    const value = process.env.NEXT_PUBLIC_API_URL;
    if (!value) return '';
    try {
        return new URL(value).toString().replace(/\/$/, '');
    } catch {
        return '';
    }
}

export function treeclickerEnabled(): boolean {
    return apiBaseUrl() !== '';
}
