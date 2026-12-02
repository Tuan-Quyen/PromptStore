import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MarkdownPreview } from './MarkdownPreview'

describe('MarkdownPreview', () => {
  it('renders headings, lists and code', () => {
    const { container } = render(<MarkdownPreview content={'# Title\n\n- one\n- two\n\n`inline`\n\n```\nblock\n```'} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Title' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(container.querySelector('pre code')).toHaveTextContent('block')
    expect(container.querySelector('p code')).toHaveTextContent('inline')
  })

  it('renders GFM tables, task lists and strikethrough', () => {
    const { container } = render(<MarkdownPreview content={'| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n~~gone~~'} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['a', 'b'])
    expect(container.querySelector('input[type="checkbox"]')).toBeInTheDocument()
    expect(container.querySelector('del')).toHaveTextContent('gone')
  })

  it('never renders raw HTML: tags, scripts and handlers are dropped', () => {
    const { container } = render(
      <MarkdownPreview content={'<script>window.__x = 1</script>\n\n<img src=x onerror="window.__x = 2">\n\n<b>bold</b> text'} />,
    )
    expect(container.querySelector('script, b, img')).toBeNull()
    expect(container.innerHTML).not.toContain('onerror')
    expect((window as unknown as { __x?: number }).__x).toBeUndefined()
  })

  it('drops javascript: link targets', () => {
    render(<MarkdownPreview content="[click](javascript:alert(1))" />)
    const href = screen.getByText('click').closest('a')?.getAttribute('href') ?? ''
    expect(href).not.toContain('javascript')
  })

  it('opens http links in a new tab without opener', () => {
    render(<MarkdownPreview content="[docs](https://example.com)" />)
    const link = screen.getByRole('link', { name: 'docs' })
    expect(link).toHaveAttribute('href', 'https://example.com')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('does not load remote images: shows alt text instead', () => {
    const { container } = render(<MarkdownPreview content="![logo](https://example.com/p.png)" />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('[image: logo]')).toBeInTheDocument()
  })

  it('empty content renders an empty container; className is applied', () => {
    const { container } = render(<MarkdownPreview content="" className="p-4" />)
    expect(container.firstChild).toHaveClass('p-4')
    expect(container.firstChild).toBeEmptyDOMElement()
  })
})
