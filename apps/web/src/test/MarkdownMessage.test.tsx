import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MarkdownMessage } from '@/components/chat/MarkdownMessage';

describe('MarkdownMessage', () => {
  it('renders bold headings, lists, and tables without literal asterisks', () => {
    const md = [
      '**Bill Summary:**',
      '',
      '| Item | Qty | Total |',
      '|---|---:|---:|',
      '| Haldiram Aloo Bhujia | 25 | ₹1,375 |',
      '',
      '- **Grand Total:** ₹1,540',
    ].join('\n');

    const { container } = render(<MarkdownMessage content={md} />);
    expect(screen.getByText('Bill Summary:').tagName).toBe('STRONG');
    expect(screen.getByText('Haldiram Aloo Bhujia')).toBeInTheDocument();
    expect(screen.getByText('₹1,375')).toBeInTheDocument();
    expect(container.textContent).not.toContain('**');
  });

  it('keeps HTML tags escaped as plain text (XSS safe)', () => {
    const { container } = render(
      <MarkdownMessage content={'Hello <script>alert(1)</script> **safe**'} />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('safe').tagName).toBe('STRONG');
  });
});
