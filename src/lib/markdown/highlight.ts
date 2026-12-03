import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import DOMPurify from 'dompurify';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('python', python);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);

const LANG_ALIASES: Record<string, string> = {
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	jsx: 'javascript',
	ts: 'typescript',
	tsx: 'typescript',
	py: 'python',
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	yml: 'yaml',
	md: 'markdown',
	html: 'xml',
	svg: 'xml',
	markup: 'xml',
	postgres: 'sql',
	postgresql: 'sql'
};

export function escapeHljsHtml(str: string): string {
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

export function normalizeHljsLanguage(lang?: string): string {
	const cleaned = (lang ?? '').trim().toLowerCase().replace(/^language-/, '');
	if (!cleaned) return 'plaintext';
	return LANG_ALIASES[cleaned] ?? cleaned;
}

export function highlightCode(code: string, lang?: string): { html: string; language: string } {
	const language = normalizeHljsLanguage(lang);
	if (language === 'plaintext' || !hljs.getLanguage(language)) {
		return { html: escapeHljsHtml(code), language };
	}
	return {
		html: hljs.highlight(code, { language, ignoreIllegals: true }).value,
		language
	};
}

function sanitizeHljsMarkup(raw: string): string {
	if (typeof window === 'undefined') return raw;
	return DOMPurify.sanitize(raw, {
		ALLOWED_TAGS: ['span', '#text'],
		ALLOWED_ATTR: ['class'],
		ALLOW_ARIA_ATTR: false,
		ALLOW_DATA_ATTR: false
	});
}

const FENCE_RE = /(^```([a-zA-Z0-9_-]*)\n)([\s\S]*?)(\n```(?=\n|$))/gm;

/**
 * Highlight Markdown source with Highlight.js while keeping exact 1:1 character
 * correspondence (no added/removed characters) so a grid-stacked <textarea> caret
 * remains in the exact same plane as the rendered text.
 */
export function highlightMarkdownSource(source: string): string {
	if (!source) return '';

	let out = '';
	let lastIndex = 0;

	for (const match of source.matchAll(FENCE_RE)) {
		const index = match.index ?? 0;
		if (index > lastIndex) {
			out += hljs.highlight(source.slice(lastIndex, index), {
				language: 'markdown',
				ignoreIllegals: true
			}).value;
		}
		const openFence = match[1];
		const langTag = match[2];
		const codeBody = match[3];
		const closeFence = match[4];
		const { html } = highlightCode(codeBody, langTag);
		out += `<span class="hljs-comment">${escapeHljsHtml(openFence)}</span>${html}<span class="hljs-comment">${escapeHljsHtml(closeFence)}</span>`;
		lastIndex = index + match[0].length;
	}

	if (lastIndex < source.length) {
		out += hljs.highlight(source.slice(lastIndex), {
			language: 'markdown',
			ignoreIllegals: true
		}).value;
	}

	const safe = sanitizeHljsMarkup(out);
	return source.endsWith('\n') ? `${safe} ` : safe;
}
