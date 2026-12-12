'use client';

import { useEffect, useRef, useState } from 'react';
import { type AcceptanceOutcome, type AdminDoc, requireAcceptance, waitText } from '@/lib/treeclickerAdmin';

const DOCS: Array<{ key: AdminDoc; name: string }> = [
    { key: 'terms', name: 'the terms' },
    { key: 'privacy', name: 'the privacy policy' },
];

type Step =
    | { kind: 'idle' }
    | { kind: 'confirm'; doc: AdminDoc }
    | { kind: 'sending'; doc: AdminDoc }
    | { kind: 'result'; doc: AdminDoc; outcome: AcceptanceOutcome };

const nameOf = (doc: AdminDoc) => DOCS.find(d => d.key === doc)!.name;

const SECONDARY =
    'rounded-xl border border-line bg-background px-4 py-3 text-sm font-medium transition-colors hover:bg-surface disabled:text-muted disabled:opacity-60';

function formatTime(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'long' }).format(date);
}

function Result({ doc, outcome }: { doc: AdminDoc; outcome: AcceptanceOutcome }) {
    switch (outcome.kind) {
        case 'asked':
            return (
                <>
                    <p>
                        Players must accept {nameOf(doc)} again from {formatTime(outcome.effectiveFrom)}.
                    </p>
                    {outcome.matches === false && (
                        <p className="mt-2 font-medium">
                            The version players must accept is not the version of the stored {nameOf(doc).replace('the ', '')}. Save your changes and ask players again.
                        </p>
                    )}
                    {outcome.matches === null && <p className="mt-2">We could not check the version of the stored {nameOf(doc).replace('the ', '')}.</p>}
                </>
            );
        case 'too-many':
            return <p>Too many requests. {waitText(outcome.waitSeconds)}</p>;
        case 'offline':
            return <p>We could not reach the server. We do not know if players were asked. Check your connection and try again.</p>;
        case 'not-admin':
            return <p>This account is not an admin.</p>;
        case 'signed-out':
        case 'failed':
            return <p>Something went wrong. Try again.</p>;
    }
}

export default function AcceptAgain({ apiUrl, token, onSignedOut }: { apiUrl: string; token: string; onSignedOut: () => void }) {
    const [step, setStep] = useState<Step>({ kind: 'idle' });
    const regionRef = useRef<HTMLDivElement>(null);
    const sending = useRef(false);

    useEffect(() => {
        if (step.kind === 'confirm' || step.kind === 'result') regionRef.current?.focus();
    }, [step]);

    const open = step.kind === 'confirm' || step.kind === 'sending';

    async function ask(doc: AdminDoc) {
        if (sending.current) return;
        sending.current = true;
        setStep({ kind: 'sending', doc });
        const outcome = await requireAcceptance(apiUrl, token, doc);
        sending.current = false;
        if (outcome.kind === 'signed-out') {
            onSignedOut();
            return;
        }
        setStep({ kind: 'result', doc, outcome });
    }

    const failed = step.kind === 'result' && step.outcome.kind !== 'asked';
    const mismatch = step.kind === 'result' && step.outcome.kind === 'asked' && step.outcome.matches !== true;

    return (
        <section aria-labelledby="accept-again-heading" className="mt-10 border-t border-line pt-6">
            <h2 id="accept-again-heading" className="text-lg font-semibold tracking-tight">
                Ask players to accept again
            </h2>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                {DOCS.map(({ key, name }) => (
                    <button
                        key={key}
                        type="button"
                        disabled={open}
                        onClick={() => setStep({ kind: 'confirm', doc: key })}
                        className={SECONDARY}
                    >
                        Ask players to accept {name} again
                    </button>
                ))}
            </div>

            <div
                ref={regionRef}
                tabIndex={-1}
                role={step.kind === 'result' ? (failed || mismatch ? 'alert' : 'status') : undefined}
                className={`mt-4 min-h-40 rounded-xl text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-32 ${
                    open ? 'border border-line bg-surface px-4 py-3' : failed || mismatch ? 'border border-red-300 bg-red-50 px-4 py-3 text-red-900' : step.kind === 'result' ? 'border border-line bg-surface px-4 py-3' : ''
                }`}
            >
                {open && (
                    <>
                        <p>Every player must accept {nameOf(step.doc)} again before cloud save works for them. Save your changes first. This cannot be undone.</p>
                        <div className="mt-4 flex flex-wrap gap-3">
                            <button
                                type="button"
                                disabled={step.kind === 'sending'}
                                aria-busy={step.kind === 'sending'}
                                onClick={() => ask(step.doc)}
                                className="rounded-xl bg-red-700 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:bg-surface disabled:text-muted disabled:ring-1 disabled:ring-line disabled:ring-inset"
                            >
                                Ask players
                            </button>
                            <button type="button" disabled={step.kind === 'sending'} onClick={() => setStep({ kind: 'idle' })} className={SECONDARY}>
                                Cancel
                            </button>
                        </div>
                    </>
                )}
                {step.kind === 'result' && <Result doc={step.doc} outcome={step.outcome} />}
            </div>
        </section>
    );
}
