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
                    phone.
                </p>

                <p className="mt-4 text-pretty">
                    We delete your email address, your display name and your password. We keep proof of the terms you accepted for 3 years.
                    It holds no name, no email address and no password. A purchase record stays for up to 13 months after the purchase.
                    Backup copies are replaced within 6 months. Read the{' '}
                    <Link href={TREECLICKER_PATHS.privacy} className="font-medium text-primary underline underline-offset-4">
                        privacy policy
                    </Link>{' '}
                    for the details.
                </p>

                <DeleteAccountForm apiUrl={apiBaseUrl()} />
            </div>
        </Shell>
    );
}
