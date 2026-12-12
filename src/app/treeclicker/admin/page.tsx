import type { Metadata } from 'next';
import AdminPanel from '@/components/treeclicker/AdminPanel';
import Shell from '@/components/treeclicker/Shell';
import Unavailable from '@/components/treeclicker/Unavailable';
import { apiBaseUrl, TREECLICKER_ADMIN_PATH, treeclickerMetadata } from '@/lib/treeclicker';

const TITLE = 'Treeclicker legal pages';
const DESCRIPTION = 'Edit the Treeclicker terms and privacy policy.';

// The page is for the admin only, so it is kept out of search whatever the API address is.
export const metadata: Metadata = {
    ...treeclickerMetadata({ title: TITLE, description: DESCRIPTION, path: TREECLICKER_ADMIN_PATH }),
    robots: { index: false, follow: false },
};

export default function AdminPage() {
    const apiUrl = apiBaseUrl();
    if (apiUrl === '') {
        return (
            <Shell>
                <Unavailable title={TITLE} />
            </Shell>
        );
    }

    return (
        <Shell>
            <div className="max-w-3xl">
                <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{TITLE}</h1>
                <p className="mt-3 text-sm text-muted">Sign in with an admin account to edit the terms and the privacy policy.</p>
                <AdminPanel apiUrl={apiUrl} />
            </div>
        </Shell>
    );
}
