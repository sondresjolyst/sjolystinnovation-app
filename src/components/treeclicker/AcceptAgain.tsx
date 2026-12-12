'use client';

import { useEffect, useRef, useState } from 'react';
import { type AdminDoc, type CallFailure, parseTimestamp, readSavedAt, requireAcceptance, waitText } from '@/lib/treeclickerAdmin';

const DOCS: Array<{ key: AdminDoc; name: string }> = [
    { key: 'terms', name: 'the terms' },
    { key: 'privacy', name: 'the privacy policy' },
];

type Step =
    | { kind: 'idle' }
    | { kind: 'reading'; doc: AdminDoc }
    | { kind: 'confirm'; doc: AdminDoc; savedAt: string }
    | { kind: 'sending'; doc: AdminDoc; savedAt: string }
    | { kind: 'asked'; doc: AdminDoc }
    | { kind: 'failed'; failure: CallFailure; afterAsking: boolean };

const nameOf = (doc: AdminDoc) => DOCS.find(d => d.key === doc)!.name;

const SECONDARY =
    'rounded-xl border border-line bg-background px-4 py-3 text-sm font-medium transition-colors hover:bg-surface disabled:text-muted disabled:opacity-60';

function formatTime(value: string): string {
    const date = parseTimestamp(value);
    return date ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'long' }).format(date) : value;
}

function Failure({ failure, afterAsking }: { failure: CallFailure; afterAsking: boolean }) {
    switch (failure.kind) {
        case 'too-many':
            return <p>Too many requests. {waitText(failure.waitSeconds)}</p>;
        case 'offline':
            return afterAsking ? (
                <p>We could not reach the server. We do not know if players were asked. Check your connection and try again.</p>
            ) : (
                <p>We could not reach the server. Check your connection and try again.</p>
            );
        case 'not-admin':
            return <p>This account is not an admin.</p>;
        case 'signed-out':
        case 'failed':
            return <p>Something went wrong. Try again.</p>;
    }
}

export default function AcceptAgain({
    apiUrl,
    getToken,
    onEnded,
}: {
    apiUrl: string;
    getToken: () => string | null;
    onEnded: (usedToken: string) => void;
}) {
    const [step, setStep] = useState<Step>({ kind: 'idle' });
    const regionRef = useRef<HTMLDivElement>(null);
    const buttons = useRef<Partial<Record<AdminDoc, HTMLButtonElement | null>>>({});
    const returnTo = useRef<AdminDoc | null>(null);
    const sending = useRef(false);

    useEffect(() => {
        if (step.kind === 'confirm' || step.kind === 'asked' || step.kind === 'failed') regionRef.current?.focus();
        if (step.kind === 'idle' && returnTo.current) {
            buttons.current[returnTo.current]?.focus();
            returnTo.current = null;
        }
    }, [step]);

    const busy = step.kind !== 'idle' && step.kind !== 'asked' && step.kind !== 'failed';

    async function start(doc: AdminDoc) {
        const token = getToken();
        if (sending.current || token === null) return;
        sending.current = true;
        setStep({ kind: 'reading', doc });
        const read = await readSavedAt(apiUrl, token, doc);
        sending.current = false;
        if (read.kind === 'read') setStep({ kind: 'confirm', doc, savedAt: read.savedAt });
        else if (read.kind === 'signed-out') onEnded(token);
        else setStep({ kind: 'failed', failure: read, afterAsking: false });
    }

    async function ask(doc: AdminDoc, savedAt: string) {
        const token = getToken();
        if (sending.current || token === null) return;
        sending.current = true;
        setStep({ kind: 'sending', doc, savedAt });
        const outcome = await requireAcceptance(apiUrl, token, doc);
        sending.current = false;
        if (outcome.kind === 'asked') setStep({ kind: 'asked', doc });
        else if (outcome.kind === 'signed-out') onEnded(token);
        else setStep({ kind: 'failed', failure: outcome, afterAsking: true });
    }

    const showsConfirm = step.kind === 'confirm' || step.kind === 'sending';
    const bad = step.kind === 'failed';

    return (
        <section aria-labelledby="accept-again-heading" className="mt-10 border-t border-line pt-6">
            <h2 id="accept-again-heading" className="text-lg font-semibold tracking-tight">
                Ask players to accept again
            </h2>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                {DOCS.map(({ key, name }) => (
                    <button
                        key={key}
                        ref={element => {
                            buttons.current[key] = element;
                        }}
                        type="button"
                        disabled={busy}
                        onClick={() => start(key)}
                        className={SECONDARY}
                    >
                        Ask players to accept {name} again
                    </button>
                ))}
            </div>

            <div
                ref={regionRef}
                tabIndex={-1}
                role={step.kind === 'asked' ? 'status' : bad ? 'alert' : undefined}
                className={`mt-4 min-h-44 rounded-xl text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-32 ${
                    bad ? 'border border-red-300 bg-red-50 px-4 py-3 text-red-900' : showsConfirm || step.kind === 'asked' ? 'border border-line bg-surface px-4 py-3' : ''
                }`}
            >
                {showsConfirm && (
                    <>
                        <p>
                            Players will be asked to accept {nameOf(step.doc)} that were saved on {formatTime(step.savedAt)}. Changes you have not saved are not included. Every
                            player must accept before cloud save and name changes work for them. This cannot be undone.
                        </p>
                        <div className="mt-4 flex flex-wrap gap-3">
                            <button
                                type="button"
                                disabled={step.kind === 'sending'}
                                aria-busy={step.kind === 'sending'}
                                onClick={() => ask(step.doc, step.savedAt)}
                                className="rounded-xl bg-red-700 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:bg-surface disabled:text-muted disabled:ring-1 disabled:ring-line disabled:ring-inset"
                            >
                                Ask players
                            </button>
                            <button
                                type="button"
                                disabled={step.kind === 'sending'}
                                onClick={() => {
                                    returnTo.current = step.doc;
                                    setStep({ kind: 'idle' });
                                }}
                                className={SECONDARY}
                            >
                                Cancel
                            </button>
                        </div>
                    </>
                )}
                {step.kind === 'asked' && (
                    <p>Players are asked to accept {nameOf(step.doc)}. It reaches players who are in the game within about 1 minute.</p>
                )}
                {step.kind === 'failed' && <Failure failure={step.failure} afterAsking={step.afterAsking} />}
            </div>
        </section>
    );
}
