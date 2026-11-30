import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({
	gfm: true,
	breaks: true
});

export function escapeHtml(str: string): string {
	return String(str).replace(/[&<>"']/g, (ch) => {
		const map: Record<string, string> = {
			'&': '&amp;',
			'<': '&lt;',
			'>': '&gt;',
			'"': '&quot;',
			"'": '&#39;'
		};
		return map[ch] ?? ch;
	});
}

/**
 * Render GFM markdown into strictly sanitized HTML.
 * Safe in SSR/prerender (falls back to escaped text when DOMPurify lacks a DOM window).
 */
export function renderSafeMarkdown(markdown: string): string {
	if (!markdown.trim()) return '';
	const rawHtml = marked.parse(markdown, { async: false });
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
