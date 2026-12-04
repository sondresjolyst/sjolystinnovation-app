import { site } from '@/lib/seo/site';
import { TREECLICKER_PATHS, treeclickerEnabled } from '@/lib/treeclicker';

export default function sitemap() {
    // Section anchors are not separate URLs.
    const entries = site.localeEntries('');
    if (!treeclickerEnabled()) return entries;
    return [...entries, ...Object.values(TREECLICKER_PATHS).flatMap(path => site.localeEntries(path))];
}
