/* @vitest-environment jsdom */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import MarkdownPreview from './MarkdownPreview';

describe('MarkdownPreview security', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sanitizes script tags and inline handlers in rendered output', () => {
    const { container, getByPlaceholderText } = render(<MarkdownPreview />);

    fireEvent.change(getByPlaceholderText('Enter your markdown here...'), {
      target: {
        value: '[safe](javascript:alert(1))\n\n<img src=x onerror="alert(2)" />\n\n<script>alert(3)</script>',
      },
    });

    const preview = container.querySelector('.markdown-preview-box');

    expect(preview).toBeTruthy();
    expect(preview?.querySelector('script')).toBeNull();
    expect(preview?.querySelector('[onerror]')).toBeNull();
    expect(preview?.innerHTML.includes('javascript:')).toBe(false);
  });

  it('shows a placeholder for a remote image in the preview, but copies the HTML unchanged', () => {
    const { container, getByPlaceholderText, getByText } = render(<MarkdownPreview />);

    fireEvent.change(getByPlaceholderText('Enter your markdown here...'), {
      target: { value: '![logo](https://example.com/logo.png)' },
    });

    const img = container.querySelector('.markdown-preview-box img');
    expect(img?.hasAttribute('src')).toBe(false);
    expect(img?.getAttribute('alt')).toBe('[remote image blocked]');

    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    fireEvent.click(getByText('Copy HTML'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('src="https://example.com/logo.png"'));
  });
});
