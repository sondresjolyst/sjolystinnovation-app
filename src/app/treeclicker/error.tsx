'use client';

import Shell from '@/components/treeclicker/Shell';
import Unavailable from '@/components/treeclicker/Unavailable';

/** Shown when the API cannot be reached and no earlier copy of the page is cached. The answer keeps its error status. */
export default function TreeclickerError() {
    return (
        <Shell>
            <Unavailable />
        </Shell>
    );
}
