'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CompanySettingsForm, LegalPagesEditor } from '@sjolystinnovation/app-kit/admin';
import AcceptAgain from '@/components/treeclicker/AcceptAgain';
import { userIdFromToken } from '@/lib/deleteAccount';
import { createLegalService, createSettingsService, logout, signIn, type SignInOutcome, waitText } from '@/lib/treeclickerAdmin';
import { ADMIN_COMPANY_STRINGS, ADMIN_EDITOR_STRINGS } from '@/lib/treeclickerAdminStrings';

const FIELD_CLASS =
    'w-full rounded-xl border border-line bg-background px-4 py-3 text-sm transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none disabled:opacity-50';

const emptySubscribe = () => () => {};

type Notice = SignInOutcome | { kind: 'ended' };

function Result({ notice }: { notice: Notice }) {
    switch (notice.kind) {
        case 'ended':
            return <>Your sign-in ended. Sign in again with the same account to keep your changes.</>;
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

type Session = { token: string; refreshToken: string };
type FocusTarget = 'line' | 'heading';

/**
 * The sign-in and, once signed in, the editor. When a sign-in ends by itself, the editor stays on the
 * page, covered and inert, so the text typed so far is not lost. A new sign-in of the same account
 * goes on with that editor. Another account gets a fresh editor. Sign out removes the editor.
 */
export default function AdminPanel({ apiUrl }: { apiUrl: string }) {
    const [email, setEmail] = useState('');
    // The password is read from the field when the form is sent. Only whether it is filled is kept in state.
    const [hasPassword, setHasPassword] = useState(false);
    const passwordRef = useRef<HTMLInputElement>(null);
    // The tokens live in this ref only. They are never written to storage or a cookie.
    const sessionRef = useRef<Session | null>(null);
    const [signedIn, setSignedIn] = useState(false);
    const [everSignedIn, setEverSignedIn] = useState(false);
    const [editorKey, setEditorKey] = useState(0);
    // Goes up on every sign out, so the accept section starts again and drops any answer still on its way.
    const [acceptKey, setAcceptKey] = useState(0);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<Notice | null>(null);
    const resultRef = useRef<HTMLDivElement>(null);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const signedLineRef = useRef<HTMLParagraphElement>(null);
    const focusNext = useRef<FocusTarget | null>(null);
    const loaded = useRef(false);
    // The account of a sign-in that ended by itself, while its editor is kept.
    const keptFor = useRef<string | null>(null);
    const sending = useRef(false);

    // The button stays off until the page is hydrated, so the form can never be sent as a plain page request.
    const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);

    const available = apiUrl !== '';
    const canSubmit = hydrated && available && !busy && email.trim() !== '' && hasPassword;

    useEffect(() => {
        if (notice) resultRef.current?.focus();
    }, [notice]);

    useEffect(() => {
        const target = focusNext.current;
        focusNext.current = null;
        if (target === 'line') signedLineRef.current?.focus();
        if (target === 'heading') headingRef.current?.focus();
    }, [signedIn]);

    const getToken = useCallback(() => sessionRef.current?.token ?? null, []);

    // A 401 ends the sign-in. It counts only for the token that got it, so a late answer for an old token changes nothing.
    const endSignIn = useCallback((usedToken: string) => {
        if (sessionRef.current?.token !== usedToken) return;
        keptFor.current = userIdFromToken(usedToken);
        sessionRef.current = null;
        setSignedIn(false);
        setAcceptKey(key => key + 1);
        setNotice({ kind: 'ended' });
    }, []);

    const signOut = useCallback(() => {
        const ended = sessionRef.current;
        sessionRef.current = null;
        if (ended) logout(apiUrl, ended.refreshToken);
        focusNext.current = 'heading';
        // Sign out removes the editor, so no draft or saved text stays on the page.
        keptFor.current = null;
        loaded.current = false;
        setNotice(null);
        setSignedIn(false);
        setEverSignedIn(false);
        setAcceptKey(key => key + 1);
        setEditorKey(key => key + 1);
    }, [apiUrl]);

    const markLoaded = useCallback(() => {
        loaded.current = true;
    }, []);

    // The service reads the token through getToken when a call is made, never while rendering.
    // eslint-disable-next-line react-hooks/refs
    const [service] = useState(() => createLegalService(apiUrl, getToken, endSignIn, markLoaded));

    // eslint-disable-next-line react-hooks/refs
    const [settingsService] = useState(() => createSettingsService(apiUrl, getToken, endSignIn));

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canSubmit || sending.current) return;
        sending.current = true;

        setBusy(true);
        setNotice(null);
        const result = await signIn(apiUrl, email.trim(), passwordRef.current?.value ?? '');
        sending.current = false;
        if (passwordRef.current) passwordRef.current.value = '';
        setHasPassword(false);
        setBusy(false);
        if (result.kind === 'signed-in') {
            sessionRef.current = { token: result.token, refreshToken: result.refreshToken };
            // The kept editor goes on only for the same account. Any other account starts fresh.
            const account = userIdFromToken(result.token);
            if (!loaded.current || keptFor.current === null || account !== keptFor.current) setEditorKey(key => key + 1);
            keptFor.current = null;
            focusNext.current = 'line';
            setEmail('');
            setEverSignedIn(true);
            setSignedIn(true);
        } else {
            setNotice(result);
        }
    }

    let reason: React.ReactNode = 'Enter your email address and password to sign in.';
    if (busy) reason = 'Signing in…';
    else if (canSubmit) reason = 'You will see the legal pages after you sign in.';

    return (
        <>
            <p className="mt-3 text-sm text-muted">
                {signedIn
                    ? 'Edit the terms and the privacy policy that players see in the game and on the website.'
                    : 'Sign in with an admin account to edit the terms and the privacy policy.'}
            </p>

            {!signedIn && (
                <form onSubmit={submit} className="mt-8 grid max-w-xl gap-5">
                    <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold tracking-tight focus:outline-none">
                        Sign in
                    </h2>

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
                            ref={passwordRef}
                            disabled={busy}
                            onChange={event => setHasPassword(event.target.value !== '')}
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
            )}

            {signedIn && (
                <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
                    <p ref={signedLineRef} tabIndex={-1} className="text-sm text-muted focus:outline-none">
                        You are signed in.
                    </p>
                    <button
                        type="button"
                        onClick={signOut}
                        className="rounded-xl border border-line bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-surface"
                    >
                        Sign out
                    </button>
                </div>
            )}

            {everSignedIn && (
                <div inert={!signedIn} aria-hidden={signedIn ? undefined : true} className={`mt-6 transition-opacity ${signedIn ? '' : 'opacity-50 select-none'}`}>
                    <p className="text-sm text-muted">The public pages can show the old text for up to 1 hour after a save.</p>
                    <div className="mt-6">
                        <LegalPagesEditor
                            key={editorKey}
                            service={service}
                            keys={['terms', 'privacy']}
                            keyLabels={{ terms: 'Terms', privacy: 'Privacy policy' }}
                            locales={['en']}
                            localeLabels={{ en: 'English' }}
                            dateLocale="en-GB"
                            strings={ADMIN_EDITOR_STRINGS}
                        />
                    </div>
                    <AcceptAgain key={acceptKey} apiUrl={apiUrl} getToken={getToken} onEnded={endSignIn} />
                    <section aria-labelledby="company-heading" className="mt-12 border-t border-line pt-8">
                        <h2 id="company-heading" className="text-lg font-semibold tracking-tight">
                            Company details
                        </h2>
                        <p className="mt-2 mb-6 text-sm text-muted">
                            The name of the game and the company name, organisation number, address and contact email address that the emails from Treeclicker show.
                        </p>
                        <CompanySettingsForm key={editorKey} service={settingsService} strings={ADMIN_COMPANY_STRINGS} />
                    </section>
                </div>
            )}
        </>
    );
}
