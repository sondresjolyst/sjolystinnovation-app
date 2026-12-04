import Image from 'next/image';
import Link from 'next/link';
import Footer from '@/components/Footer';
import { COMPANY } from '@/lib/company';

/** The frame for the English Treeclicker pages. The header and footer stay in the site's own language. */
export default function Shell({ children }: { children: React.ReactNode }) {
    return (
        <>
            <header className="border-b border-line/80 bg-background">
                <div className="mx-auto flex h-16 max-w-5xl items-center px-5">
                    <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight">
                        <Image src="/logo.png" alt="" width={128} height={256} priority className="h-7 w-auto" />
                        <span>{COMPANY.name}</span>
                    </Link>
                </div>
            </header>
            <main id="innhold" lang="en" className="border-b border-line">
                <div className="mx-auto max-w-5xl px-5 py-12 sm:py-16">{children}</div>
            </main>
            <Footer />
        </>
    );
}
