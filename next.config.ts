import { defineAppConfig } from '@sjolystinnovation/app-kit/next-config';
import { TREECLICKER_PATHS } from './src/lib/treeclicker';

const dev = process.env.NODE_ENV !== 'production';
const treeclickerApi = process.env.NEXT_PUBLIC_API_URL;

/**
 * Only the delete account page talks to the game API from the browser, so only that page gets its
 * origin in connect-src. Every other page keeps connect-src 'self'. The policy is built by app-kit
 * for a config with the API URL, and only its Content-Security-Policy header is taken from it.
 */
async function deleteAccountPolicy() {
    if (!treeclickerApi) return [];
    const withApi = await defineAppConfig({ apiUrl: treeclickerApi, dev }).headers?.();
    const policy = withApi?.find(rule => rule.source === '/:path*')?.headers.find(h => h.key === 'Content-Security-Policy');
    return policy ? [{ source: TREECLICKER_PATHS.deleteAccount, headers: [policy] }] : [];
}

export default defineAppConfig({
    apiUrl: undefined,
    dev,
    // Files under public/ are served with no max-age, so every repeat view revalidates each photo.
    // They are content that changes only when a photo is replaced.
    pathHeaders: [{
        source: '/:path*.(avif|jpg|png|svg|ico|webp)',
        headers: [
            { key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' },
        ],
    }],
}, {
    headers: deleteAccountPolicy,
    // scripts/prepare-images.mjs already resizes every photo to its display size and encodes it
    // as mozjpeg, so the runtime optimizer would re-encode work that is already done. Serving the
    // files as they are also keeps the root filesystem read-only, since the optimizer's only
    // cache is on disk.
    images: {
        unoptimized: true,
    },
});
