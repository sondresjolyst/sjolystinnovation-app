import type { ComponentPropsWithoutRef, ElementType } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import type { LegalPage } from '@sjolystinnovation/app-kit/legal';

function styled<T extends keyof React.JSX.IntrinsicElements>(tag: T, className: string) {
    const Tag = tag as ElementType;
    const Styled = (props: ComponentPropsWithoutRef<T>) => <Tag className={className} {...props} />;
    return Styled;
}

const WRAP = 'wrap-anywhere';

type Node = { type: string; value?: string; children?: Node[] };

/** Turns raw HTML in the text into plain text, so it shows as written and is never parsed. */
function htmlAsText() {
    const convert = (parent: Node) => {
        parent.children = parent.children?.map((child): Node => {
            if (child.type === 'html') {
                const text: Node = { type: 'text', value: child.value ?? '' };
                return parent.type === 'root' ? { type: 'paragraph', children: [text] } : text;
            }
            convert(child);
            return child;
        });
    };
    return (tree: Node) => convert(tree);
}

/** Level 1 becomes level 2 here, since the page has its own heading. */
const components: Components = {
    h1: styled('h2', `mt-10 text-2xl font-semibold tracking-tight ${WRAP}`),
    h2: styled('h2', `mt-10 text-2xl font-semibold tracking-tight ${WRAP}`),
    h3: styled('h3', `mt-8 text-lg font-semibold ${WRAP}`),
    h4: styled('h4', `mt-6 font-semibold ${WRAP}`),
    p: styled('p', `mt-4 leading-relaxed ${WRAP}`),
    ul: styled('ul', 'mt-4 list-disc space-y-2 pl-5'),
    ol: styled('ol', 'mt-4 list-decimal space-y-2 pl-5'),
    li: styled('li', `leading-relaxed ${WRAP}`),
    a: styled('a', `font-medium text-primary underline underline-offset-4 hover:opacity-80 ${WRAP}`),
    strong: styled('strong', 'font-semibold'),
    hr: styled('hr', 'my-8 border-line'),
    blockquote: styled('blockquote', `mt-4 border-l-2 border-line pl-4 text-muted ${WRAP}`),
    code: styled('code', `rounded bg-surface px-1 py-0.5 font-mono text-sm ${WRAP}`),
    th: styled('th', 'border-b border-line py-2 pr-4 text-left font-semibold'),
    td: styled('td', `border-b border-line py-2 pr-4 align-top ${WRAP}`),
    table: (props: ComponentPropsWithoutRef<'table'>) => (
        <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-sm" {...props} />
        </div>
    ),
};

function formatDate(value: string): string | null {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

export default function LegalDocumentView({ page }: { page: LegalPage }) {
    const updated = formatDate(page.updatedAt);

    return (
        <article className="max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{page.title}</h1>
            {updated && (
                <p className="mt-3 text-sm text-muted">
                    Last updated: <time dateTime={page.updatedAt}>{updated}</time>
                </p>
            )}
            <div className="mt-8">
                <ReactMarkdown remarkPlugins={[remarkGfm, htmlAsText]} rehypePlugins={[rehypeSanitize]} components={components}>
                    {page.bodyMarkdown}
                </ReactMarkdown>
            </div>
        </article>
    );
}
