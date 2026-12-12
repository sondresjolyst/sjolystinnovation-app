'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { COMPANY } from '@/lib/company';
import { deleteAccount, type Outcome } from '@/lib/deleteAccount';

const FIELD_CLASS =
    'w-full rounded-xl border border-line bg-background px-4 py-3 text-sm transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none disabled:opacity-50';

const emptySubscribe = () => () => {};

function Mail() {
    return (
        <a href={`mailto:${COMPANY.email}`} className="font-medium underline underline-offset-4">
            {COMPANY.email}
        </a>
    );
}

function waitText(seconds: number | null): string {
    if (seconds === null) return 'Wait a while and try again.';
    if (seconds < 60) return `Wait ${seconds} ${seconds === 1 ? 'second' : 'seconds'} and try again.`;
    const minutes = Math.ceil(seconds / 60);
    return `Wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} and try again.`;
}

function Result({ outcome }: { outcome: Outcome }) {
    switch (outcome.kind) {
        case 'deleted':
            return (
                <>
                    Your account and your cloud save are deleted. The game save on your phone stays.
                </>
            );
        case 'wrong-credentials':
            return <>The email address or the password is wrong. Check both and try again.</>;
        case 'too-many':
            return (
                <>
                    Too many attempts. {waitText(outcome.waitSeconds)}
                    {outcome.afterLogin && ' Your account was not deleted.'}
                </>
            );
        case 'locked':
            return outcome.waitSeconds === null ? (
                <>Too many wrong passwords. The account is locked for up to 30 minutes. Try again after that.</>
            ) : (
                <>Too many wrong passwords. The account is locked. {waitText(outcome.waitSeconds)}</>
            );
        case 'offline':
            return outcome.afterLogin ? (
                <>
                    We do not know if your account was deleted. Try again. If it says the email address or the password is wrong, the account is
                    gone.
                </>
            ) : (
                <>We could not reach the server. Your account was not deleted. Check your connection and try again.</>
            );
        case 'blocked':
            return (
                <>
                    This account cannot be deleted here. Write to <Mail />.
                </>
            );
        case 'failed':
            return outcome.afterLogin ? (
                <>
                    You signed in, but your account was not deleted. You can try again. If it keeps failing, write to <Mail />.
                </>
            ) : (
                <>
                    Something went wrong. Your account was not deleted. Try again, or write to <Mail />.
                </>
            );
    }
}

export default function DeleteAccountForm({ apiUrl }: { apiUrl: string }) {
    const [email, setEmail] = useState('');
    // The password is read from the field when the form is sent. Only whether it is filled is kept in state.
    const [hasPassword, setHasPassword] = useState(false);
    const passwordRef = useRef<HTMLInputElement>(null);
    const [confirmed, setConfirmed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [outcome, setOutcome] = useState<Outcome | null>(null);
    const resultRef = useRef<HTMLDivElement>(null);
    const sending = useRef(false);

    // The button stays off until the page is hydrated, so the form can never be sent as a plain page request.
    const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);

    const available = apiUrl !== '';
    const done = outcome?.kind === 'deleted';
    const filled = email.trim() !== '' && hasPassword && confirmed;
    const canSubmit = hydrated && available && !busy && !done && filled;

    useEffect(() => {
        if (outcome) resultRef.current?.focus();
    }, [outcome]);

    let reason: React.ReactNode = 'Enter your email address and password and tick the box to continue.';
    if (!available)
        reason = (
            <>
                Deleting is not available right now. Write to <Mail /> to delete your account.
            </>
        );
    else if (busy) reason = 'Deleting your account…';
    else if (done) reason = 'Your account is deleted.';
    else if (canSubmit) reason = 'This cannot be undone.';

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canSubmit || sending.current) return;
        sending.current = true;

        setBusy(true);
        setOutcome(null);
        const result = await deleteAccount(apiUrl, email.trim(), passwordRef.current?.value ?? '');
        sending.current = false;
        if (result.kind === 'deleted') {
            if (passwordRef.current) passwordRef.current.value = '';
            setHasPassword(false);
            setEmail('');
            setConfirmed(false);
        }
        setBusy(false);
        setOutcome(result);
    }

    const locked = !available || busy || done;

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
                    disabled={locked}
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
                    disabled={locked}
                    onChange={event => setHasPassword(event.target.value !== '')}
                    className={FIELD_CLASS}
                />
            </label>

            <label className="flex items-start gap-3 text-sm">
                <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={locked}
                    onChange={event => setConfirmed(event.target.checked)}
                    className="mt-0.5 size-5 shrink-0 accent-primary disabled:opacity-50"
                />
                <span>I understand that this cannot be undone</span>
            </label>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
                <button
                    type="submit"
                    disabled={!canSubmit}
                    aria-busy={busy}
                    aria-describedby="delete-reason"
                    className="shrink-0 justify-self-start rounded-xl bg-red-700 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:bg-surface disabled:text-muted disabled:ring-1 disabled:ring-line disabled:ring-inset"
                >
                    Delete account
                </button>
                <p id="delete-reason" aria-live="polite" className="min-h-10 text-sm text-muted sm:py-3">
                    {reason}
                </p>
            </div>

            <div
                ref={resultRef}
                tabIndex={-1}
                role={outcome ? (done ? 'status' : 'alert') : undefined}
                className={`min-h-24 rounded-xl text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    outcome ? (done ? 'border border-line bg-surface px-4 py-3' : 'border border-red-300 bg-red-50 px-4 py-3 text-red-900') : ''
                }`}
            >
                {outcome && <Result outcome={outcome} />}
            </div>

            <p className="text-sm text-muted">
                Forgot your password? In the game, select the profile picture at the top, then &quot;Sign in&quot;, then &quot;Forgot password&quot;. Or write to <Mail /> from the email address the account uses.
            </p>
        </form>
    );
}
