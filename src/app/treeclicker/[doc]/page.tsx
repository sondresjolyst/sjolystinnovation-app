import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import LegalDocumentView from '@/components/treeclicker/LegalDocumentView';
import Shell from '@/components/treeclicker/Shell';
import Unavailable from '@/components/treeclicker/Unavailable';
import { getLegalDocument } from '@/lib/legalDocument';
import { isLegalDoc, LEGAL_DOCS, treeclickerEnabled } from '@/lib/treeclicker';

type Props = { params: Promise<{ doc: string }> };

// Next reads this as a literal. It matches LEGAL_REVALIDATE, which the fetch uses.
export const revalidate = 3600;

/** No page is built ahead, so the build does not need the API. Each one is made on its first view and then cached. */
export function generateStaticParams() {
    return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { doc } = await params;
    if (!isLegalDoc(doc)) return {};
    const { title, description, path } = LEGAL_DOCS[doc];

    return {
        title,
        description,
        alternates: { canonical: path },
        openGraph: { title, description, url: path, locale: 'en_US' },
        ...(treeclickerEnabled() ? {} : { robots: { index: false, follow: false } }),
    };
}

export default async function LegalDocumentPage({ params }: Props) {
    const { doc } = await params;
    if (!isLegalDoc(doc)) notFound();

    if (!treeclickerEnabled()) {
        return (
            <Shell>
                <Unavailable title={LEGAL_DOCS[doc].title} />
            </Shell>
        );
    }

    const page = await getLegalDocument(doc);
    return (
        <Shell>
            <LegalDocumentView page={page} />
        </Shell>
    );
}
