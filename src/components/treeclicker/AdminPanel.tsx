'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { LegalPagesEditor } from '@sjolystinnovation/app-kit/admin';
import AcceptAgain from '@/components/treeclicker/AcceptAgain';
import { createLegalService, signIn, type SignInOutcome, waitText } from '@/lib/treeclickerAdmin';

const FIELD_CLASS =
    'w-full rounded-xl border border-line bg-background px-4 py-3 text-sm transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none disabled:opacity-50';

const emptySubscribe = () => () => {};

type Notice = SignInOutcome | { kind: 'ended' };

function Result({ notice }: { notice: Notice }) {
    switch (notice.kind) {
        case 'ended':
            return <>Your sign-in ended. Sign in again.</>;
        case 'wrong-credentials':
            return <>The email address or the password is wrong. Check both and try again.</>;
        case 'too-many':
            return <>Too many attempts. {waitText(notice.waitSeconds)}</>;
        case 'locked':
            return notice.waitSeconds === null ? (
                <>Too many wrong passwords. The account is locked for up to 30 minutes. Try again after that.</>
            ) : (
                <>Too many wrong passwords. The account is locked. {waitText(notice.waitSeconds)}</>
            );
        case 'offline':
            return <>We could not reach the server. Check your connection and try again.</>;
        case 'not-admin':
            return <>This account is not an admin. You are not signed in.</>;
        case 'failed':
        case 'signed-in':
            return <>Something went wrong. Try again.</>;
    }
}

function SignedIn({ apiUrl, token, onSignOut, onEnded }: { apiUrl: string; token: string; onSignOut: () => void; onEnded: () => void }) {
    const service = useMemo(() => createLegalService(apiUrl, token, onEnded), [apiUrl, token, onEnded]);

    return (
        <div className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted">You are signed in.</p>
                <button
                    type="button"
                    onClick={onSignOut}
                    className="rounded-xl border border-line bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-surface"
                >
                    Sign out
                </button>
            </div>
            <p className="mt-4 text-sm text-muted">The public pages can show the old text for up to 1 hour after a save.</p>
            <div className="mt-6">
                <LegalPagesEditor
                    service={service}
                    keys={['terms', 'privacy']}
                    keyLabels={{ terms: 'Terms', privacy: 'Privacy policy' }}
                    locales={['en']}
                    localeLabels={{ en: 'English' }}
                    dateLocale="en-GB"
                />
            </div>
            <AcceptAgain apiUrl={apiUrl} token={token} onSignedOut={onEnded} />
        </div>
    );
}

export default function AdminPanel({ apiUrl }: { apiUrl: string }) {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    // The token lives in this component only. It is never written to storage or a cookie.
    const [token, setToken] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<Notice | null>(null);
    const resultRef = useRef<HTMLDivElement>(null);
    const sending = useRef(false);

    // The button stays off until the page is hydrated, so the form can never be sent as a plain page request.
    const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);

    const available = apiUrl !== '';
    const canSubmit = hydrated && available && !busy && email.trim() !== '' && password !== '';

    useEffect(() => {
        if (notice) resultRef.current?.focus();
    }, [notice]);

    // A sign out and an ended sign-in both drop the token. Only the ended one says so.
    const dropToken = useCallback(() => setToken(null), []);
    const endSignIn = useCallback(() => {
        setToken(null);
        setNotice({ kind: 'ended' });
    }, []);

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canSubmit || sending.current) return;
        sending.current = true;

        setBusy(true);
        setNotice(null);
        const result = await signIn(apiUrl, email.trim(), password);
        sending.current = false;
        setPassword('');
        setBusy(false);
        if (result.kind === 'signed-in') {
            setEmail('');
            setToken(result.token);
        } else {
            setNotice(result);
        }
    }

    if (token !== null) return <SignedIn apiUrl={apiUrl} token={token} onSignOut={dropToken} onEnded={endSignIn} />;

    let reason: React.ReactNode = 'Enter your email address and password to sign in.';
    if (busy) reason = 'Signing in…';
    else if (canSubmit) reason = 'You will see the legal pages after you sign in.';

    return (
        <form onSubmit={submit} className="mt-8 grid max-w-xl gap-5">
            <label className="grid gap-2 text-sm">
                <span className="font-medium">Email address</span>
                <input
                    type="email"
                    required
                    maxLength={200}
                    autoComplete="username"
                    value={email}
                    disabled={busy}
                    onChange={event => setEmail(event.target.value)}
                    className={FIELD_CLASS}
                />
            </label>

            <label className="grid gap-2 text-sm">
                <span className="font-medium">Password</span>
                <input
                    type="password"
                    required
                    maxLength={128}
                    autoComplete="current-password"
                    value={password}
                    disabled={busy}
                    onChange={event => setPassword(event.target.value)}
                    className={FIELD_CLASS}
                />
            </label>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
                <button
                    type="submit"
                    disabled={!canSubmit}
                    aria-busy={busy}
                    aria-describedby="admin-reason"
                    className="shrink-0 justify-self-start rounded-xl bg-primary px-5 py-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-surface disabled:text-muted disabled:ring-1 disabled:ring-line disabled:ring-inset"
                >
                    Sign in
                </button>
                <p id="admin-reason" aria-live="polite" className="min-h-10 text-sm text-muted sm:py-3">
                    {reason}
                </p>
            </div>

            <div
                ref={resultRef}
                tabIndex={-1}
                role={notice ? (notice.kind === 'ended' ? 'status' : 'alert') : undefined}
                className={`min-h-16 rounded-xl text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    notice ? (notice.kind === 'ended' ? 'border border-line bg-surface px-4 py-3' : 'border border-red-300 bg-red-50 px-4 py-3 text-red-900') : ''
                }`}
            >
                {notice && <Result notice={notice} />}
            </div>
        </form>
    );
}
