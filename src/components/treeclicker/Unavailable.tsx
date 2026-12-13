import { COMPANY } from '@/lib/company';

export default function Unavailable({ title = 'Tree Clicker', kind = 'text' }: { title?: string; kind?: 'text' | 'delete' | 'admin' }) {
    if (kind === 'admin') {
        return (
            <div className="max-w-2xl">
                <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h1>
                <p className="mt-6 text-muted text-pretty">The admin page is not available. This build has no API address.</p>
            </div>
        );
    }

    return (
        <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h1>
            <p className="mt-6 text-muted text-pretty">
                {kind === 'delete' ? 'Deleting is not available right now. Write to' : 'The text is not available right now. You can ask for it at'}{' '}
                <a href={`mailto:${COMPANY.email}`} className="text-foreground underline underline-offset-4">
                    {COMPANY.email}
                </a>
                {kind === 'delete' ? ' to delete your account.' : '.'}
            </p>
        </div>
    );
}
