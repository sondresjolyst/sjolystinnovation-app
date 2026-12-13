'use client';

import { usePathname } from 'next/navigation';
import Shell from '@/components/treeclicker/Shell';
import Unavailable from '@/components/treeclicker/Unavailable';

/** Shown when the API cannot be reached and no earlier copy of the page is cached. The answer keeps its error status. */
export default function TreeclickerError() {
    const onDeletePage = usePathname()?.endsWith('/delete-account') ?? false;

    return (
        <Shell>
            {onDeletePage ? <Unavailable title="Delete your Tree Clicker account" kind="delete" /> : <Unavailable />}
        </Shell>
    );
}
