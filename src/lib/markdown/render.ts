import { Marked, type Tokens } from 'marked';
import DOMPurify from 'dompurify';
import { escapeHljsHtml, highlightCode, sanitizeHljsMarkup } from './highlight';

const markdownParser = new Marked({
	gfm: true,
	breaks: true,
	renderer: {
		code({ text, lang }: Tokens.Code): string {
			const { html, language } = highlightCode(text, lang);
			return `<pre><code class="hljs language-${language}">${html}</code></pre>\n`;
		}
	}
});

export function escapeHtml(str: string): string {
	return escapeHljsHtml(str);
}

/**
 * Render GFM markdown with Highlight.js syntax-highlighted code blocks into strictly sanitized HTML.
 * Safe in SSR/prerender (falls back to escaped text when DOMPurify lacks a DOM window).
 */
export function renderSafeMarkdown(markdown: string): string {
	if (!markdown.trim()) return '';
	const rawHtml = markdownParser.parse(markdown, { async: false }) as string;
	if (typeof window === 'undefined') {
		return `<p>${escapeHtml(markdown)}</p>`;
	}
	return DOMPurify.sanitize(rawHtml, {
		USE_PROFILES: { html: true },
		FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form'],
		FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick']
	});
}

/**
 * Render note preview for either Markdown (with auto-detected fenced code blocks)
 * or a directly detected/selected code language.
 */
export function renderNotePreview(source: string, language: string = 'markdown'): string {
	if (!source.trim()) return '';
	if (language === 'markdown') {
		return renderSafeMarkdown(source);
	}
	const { html, language: resolved } = highlightCode(source, language, { autoDetect: false });
	const safe = sanitizeHljsMarkup(html);
	return `<pre><code class="hljs language-${escapeHljsHtml(resolved)}">${safe}</code></pre>`;
}

/**
 * Insert indentation or wrap selection inside a <textarea> without breaking undo history cleanly.
 */
export function handleMarkdownTextareaKeydown(
	event: KeyboardEvent,
	getValue: () => string,
	setValue: (next: string) => void
): void {
	const target = event.currentTarget;
	if (!(target instanceof HTMLTextAreaElement)) return;

	if (event.key === 'Tab') {
		event.preventDefault();
		const start = target.selectionStart;
		const end = target.selectionEnd;
		const val = getValue();
		const next = val.slice(0, start) + '  ' + val.slice(end);
		setValue(next);
		queueMicrotask(() => {
			target.selectionStart = target.selectionEnd = start + 2;
		});
		return;
	}

	if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
		event.preventDefault();
		wrapSelection(target, '**', '**', getValue, setValue);
	} else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'e') {
		event.preventDefault();
		wrapSelection(target, '`', '`', getValue, setValue);
	}
}

function wrapSelection(
	target: HTMLTextAreaElement,
	prefix: string,
	suffix: string,
	getValue: () => string,
	setValue: (next: string) => void
): void {
	const start = target.selectionStart;
	const end = target.selectionEnd;
	const val = getValue();
	const selected = val.slice(start, end) || 'text';
	const next = val.slice(0, start) + prefix + selected + suffix + val.slice(end);
	setValue(next);
	queueMicrotask(() => {
		target.selectionStart = start + prefix.length;
		target.selectionEnd = start + prefix.length + selected.length;
	});
}
