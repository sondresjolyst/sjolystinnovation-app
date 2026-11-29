import type { Metadata } from 'next';
import Link from 'next/link';
import DeleteAccountForm from '@/components/treeclicker/DeleteAccountForm';
import Shell from '@/components/treeclicker/Shell';
import { COMPANY } from '@/lib/company';
import { apiBaseUrl, TREECLICKER_PATHS, treeclickerEnabled } from '@/lib/treeclicker';

const TITLE = 'Delete your Treeclicker account';
const DESCRIPTION = 'Sign in and delete your Treeclicker account and cloud save, without the game installed.';

export const metadata: Metadata = {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: TREECLICKER_PATHS.deleteAccount },
    openGraph: { title: TITLE, description: DESCRIPTION, url: TREECLICKER_PATHS.deleteAccount, locale: 'en_US' },
    ...(treeclickerEnabled() ? {} : { robots: { index: false, follow: false } }),
};

export default function DeleteAccountPage() {
    return (
        <Shell>
            <div className="max-w-2xl">
                <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{TITLE}</h1>
                <p className="mt-3 text-sm text-muted">Treeclicker is a game by {COMPANY.legalName}.</p>

                <p className="mt-8 text-pretty">
                    Your account and your cloud save are deleted at once. This cannot be undone. A save on your phone stays on your
                    phone. Read the{' '}
                    <Link href={TREECLICKER_PATHS.privacy} className="font-medium text-primary underline underline-offset-4">
                        privacy policy
                    </Link>{' '}
                    for what is kept.
                </p>

                <DeleteAccountForm apiUrl={apiBaseUrl()} />
            </div>
        </Shell>
    );
}
