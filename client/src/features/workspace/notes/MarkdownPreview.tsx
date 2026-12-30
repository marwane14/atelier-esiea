import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';

interface MarkdownPreviewProps {
  content: string;
  className?: string;
}

function isSafeHref(href: string | undefined): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  if (trimmed.startsWith('#')) return true;
  try {
    const url = new URL(trimmed, 'https://example.invalid');
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="mb-4 mt-2 border-b border-line pb-2 text-2xl font-semibold tracking-tight text-ink">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2.5 mt-6 text-lg font-semibold tracking-tight text-ink">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-2 mt-4 text-base font-semibold text-ink">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="mb-1.5 mt-3 text-sm font-semibold text-ink">{children}</h4>
  ),
  p: ({ children }) => (
    <p className="my-2.5 text-sm leading-relaxed text-ink">{children}</p>
  ),
  ul: ({ children, className }) => {
    const isTaskList = className?.includes('contains-task-list');
    return (
      <ul
        className={cn(
          'my-2.5 space-y-1.5 text-sm text-ink',
          isTaskList ? 'list-none pl-1' : 'list-disc pl-5'
        )}
      >
        {children}
      </ul>
    );
  },
  ol: ({ children }) => (
    <ol className="my-2.5 list-decimal space-y-1.5 pl-5 text-sm text-ink">{children}</ol>
  ),
  li: ({ children, className }) => {
    const isTaskItem = className?.includes('task-list-item');
    return (
      <li className={cn('leading-relaxed', isTaskItem && 'flex items-start gap-2')}>
        {children}
      </li>
    );
  },
  input: ({ type, checked }) => {
    if (type !== 'checkbox') return null;
    return (
      <input
        type="checkbox"
        checked={Boolean(checked)}
        readOnly
        className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-line-strong accent-stone-800"
      />
    );
  },
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-line-strong bg-canvas px-4 py-2 text-sm italic text-ink-secondary">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-6 border-line" />,
  a: ({ href, children }) => {
    if (!isSafeHref(href)) {
      return <span className="text-ink-secondary">{children}</span>;
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
      >
        {children}
      </a>
    );
  },
  strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
  em: ({ children }) => <em className="italic text-ink">{children}</em>,
  code: ({ className, children }) => {
    const isBlock = Boolean(className?.includes('language-'));
    if (isBlock) {
      return (
        <code className="block font-mono text-[13px] leading-relaxed text-ink">
          {children}
        </code>
      );
    }
    return (
      <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[13px] text-ink">
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-md border border-line bg-subtle p-3.5 text-sm">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-md border border-line">
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-subtle">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-line last:border-b-0">{children}</tr>,
  th: ({ children }) => (
    <th className="border-r border-line px-3 py-2 text-xs font-semibold uppercase tracking-wide text-ink-secondary last:border-r-0">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-r border-line px-3 py-2 align-top text-sm text-ink last:border-r-0">
      {children}
    </td>
  ),
};

export function MarkdownPreview({ content, className }: MarkdownPreviewProps) {
  if (!content.trim()) {
    return (
      <div className={cn('text-sm italic text-ink-muted', className)}>
        Cette note est vide. Passez en mode Éditer ou Scindé pour commencer à rédiger.
      </div>
    );
  }

  return (
    <div className={cn('max-w-none break-words', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
