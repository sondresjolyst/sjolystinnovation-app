import type { Metadata } from 'next';
import Link from 'next/link';
import DeleteAccountForm from '@/components/treeclicker/DeleteAccountForm';
import Shell from '@/components/treeclicker/Shell';
import { COMPANY } from '@/lib/company';
import { apiBaseUrl, TREECLICKER_PATHS, treeclickerMetadata } from '@/lib/treeclicker';

const TITLE = 'Delete your Tree Clicker account';
const DESCRIPTION = 'Sign in and delete your Tree Clicker account and cloud save, without the game installed.';

export const metadata: Metadata = treeclickerMetadata({ title: TITLE, description: DESCRIPTION, path: TREECLICKER_PATHS.deleteAccount });

export default function DeleteAccountPage() {
    return (
        <Shell>
            <div className="max-w-2xl">
                <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{TITLE}</h1>
                <p className="mt-3 text-sm text-muted">Tree Clicker is a game by {COMPANY.legalName}.</p>

                <p className="mt-8 text-pretty">
                    This deletes your account and your cloud save at once. You cannot undo it. The game save on your phone stays on your
                    phone. Read the{' '}
                    <Link href={TREECLICKER_PATHS.privacy} className="font-medium text-primary underline underline-offset-4">
                        privacy policy
                    </Link>{' '}
                    for what we keep.
                </p>

                <DeleteAccountForm apiUrl={apiBaseUrl()} />
            </div>
        </Shell>
    );
}
