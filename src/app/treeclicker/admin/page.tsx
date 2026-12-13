import type { Metadata } from 'next';
import AdminPanel from '@/components/treeclicker/AdminPanel';
import Shell from '@/components/treeclicker/Shell';
import Unavailable from '@/components/treeclicker/Unavailable';
import { apiBaseUrl, TREECLICKER_ADMIN_PATH, treeclickerMetadata } from '@/lib/treeclicker';

const TITLE = 'Tree Clicker legal pages';
const DESCRIPTION = 'Edit the Tree Clicker terms and privacy policy.';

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
                <Unavailable title={TITLE} kind="admin" />
            </Shell>
        );
    }

    return (
        <Shell>
            <div className="max-w-3xl">
                <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{TITLE}</h1>
                <AdminPanel apiUrl={apiUrl} />
            </div>
        </Shell>
    );
}
