import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'

/** Drops the `node` prop react-markdown passes to every override so it never reaches the DOM. */
function strip<T extends { node?: unknown }>(props: T): Omit<T, 'node'> {
  const { node, ...rest } = props
  void node
  return rest
}

// Generated content is untrusted (ARCHITECTURE Conventions): no raw HTML (`skipHtml`, no rehype-raw),
// default `urlTransform` (drops javascript: URLs), and no remote images (they would load on view).
const components: Components = {
  h1: (p) => <h1 className="mt-6 mb-3 text-xl font-semibold first:mt-0" {...strip(p)} />,
  h2: (p) => <h2 className="mt-5 mb-2 text-lg font-semibold first:mt-0" {...strip(p)} />,
  h3: (p) => <h3 className="mt-4 mb-2 text-base font-semibold first:mt-0" {...strip(p)} />,
  h4: (p) => <h4 className="mt-3 mb-1 text-sm font-semibold first:mt-0" {...strip(p)} />,
  p: (p) => <p className="my-3 leading-relaxed first:mt-0 last:mb-0" {...strip(p)} />,
  ul: (p) => <ul className="my-3 list-disc pl-6" {...strip(p)} />,
  ol: (p) => <ol className="my-3 list-decimal pl-6" {...strip(p)} />,
  blockquote: (p) => <blockquote className="my-3 border-l-2 border-border pl-4 text-muted-foreground" {...strip(p)} />,
  hr: () => <hr className="my-4 border-border" />,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
      {children}
    </a>
  ),
  img: ({ alt }) => <span className="text-muted-foreground">[image{alt ? `: ${alt}` : ''}]</span>,
  pre: (p) => <pre className="my-3 overflow-x-auto rounded-md border border-border/60 bg-muted/50 p-3 font-mono text-sm" {...strip(p)} />,
  code: ({ className, children }) => (
    <code
      className={cn('font-mono text-[0.9em] [:not(pre)>&]:rounded [:not(pre)>&]:bg-muted/50 [:not(pre)>&]:px-1', className)}
    >
      {children}
    </code>
  ),
  table: (p) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm" {...strip(p)} />
    </div>
  ),
  th: (p) => <th className="border border-border bg-muted px-3 py-1.5 text-left font-medium" {...strip(p)} />,
  td: (p) => <td className="border border-border px-3 py-1.5" {...strip(p)} />,
}

const remarkPlugins = [remarkGfm]

/** Markdown rendered with GFM and raw HTML disabled. Long lines wrap (DESIGN.md Patterns: Preview). */
export function MarkdownPreview({ content, className }: { content: string; className?: string }) {
  return (
    <div className={cn('text-sm break-words', className)} data-slot="markdown-preview">
      <Markdown remarkPlugins={remarkPlugins} skipHtml components={components}>
        {content}
      </Markdown>
    </div>
  )
}
