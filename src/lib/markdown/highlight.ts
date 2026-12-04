import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import graphql from 'highlight.js/lib/languages/graphql';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import DOMPurify from 'dompurify';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('c', c);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('css', css);
hljs.registerLanguage('diff', diff);
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('go', go);
hljs.registerLanguage('graphql', graphql);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('python', python);
hljs.registerLanguage('rust', rust);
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
	py3: 'python',
	python3: 'python',
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	yml: 'yaml',
	md: 'markdown',
	html: 'xml',
	htm: 'xml',
	svg: 'xml',
	markup: 'xml',
	xhtml: 'xml',
	postgres: 'sql',
	postgresql: 'sql',
	mysql: 'sql',
	sqlite: 'sql',
	plsql: 'sql',
	golang: 'go',
	rs: 'rust',
	'c++': 'cpp',
	cc: 'cpp',
	cxx: 'cpp',
	hpp: 'cpp',
	h: 'c',
	patch: 'diff',
	gql: 'graphql',
	docker: 'dockerfile',
	text: 'plaintext',
	txt: 'plaintext',
	plain: 'plaintext'
};

export interface LanguageOption {
	id: string;
	label: string;
}

export const NOTE_EDITOR_LANGUAGES: readonly LanguageOption[] = [
	{ id: 'markdown', label: 'Markdown' },
	{ id: 'plaintext', label: 'Plaintext' },
	{ id: 'bash', label: 'Bash' },
	{ id: 'c', label: 'C' },
	{ id: 'cpp', label: 'C++' },
	{ id: 'css', label: 'CSS' },
	{ id: 'diff', label: 'Diff' },
	{ id: 'dockerfile', label: 'Dockerfile' },
	{ id: 'go', label: 'Go' },
	{ id: 'graphql', label: 'GraphQL' },
	{ id: 'xml', label: 'HTML/XML' },
	{ id: 'java', label: 'Java' },
	{ id: 'javascript', label: 'JavaScript' },
	{ id: 'json', label: 'JSON' },
	{ id: 'python', label: 'Python' },
	{ id: 'rust', label: 'Rust' },
	{ id: 'sql', label: 'SQL' },
	{ id: 'typescript', label: 'TypeScript' },
	{ id: 'yaml', label: 'YAML' }
] as const;

const LANGUAGE_LABELS: Record<string, string> = Object.fromEntries(
	NOTE_EDITOR_LANGUAGES.map((entry) => [entry.id, entry.label])
);

const AUTO_DETECT_LANGUAGES = NOTE_EDITOR_LANGUAGES.map((entry) => entry.id).filter(
	(id) => id !== 'markdown' && id !== 'plaintext'
);

export function formatLanguageLabel(lang?: string): string {
	const normalized = normalizeHljsLanguage(lang);
	return LANGUAGE_LABELS[normalized] ?? normalized;
}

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

function hasStrongMarkdownSignals(trimmed: string): boolean {
	if (/^\s*(```|~~~)/m.test(trimmed)) return true;
	if (/^\s*#{2,6}\s+\S/m.test(trimmed)) return true;
	if (/\[[^\]\n]+\]\((https?:\/\/|\/|#)[^)\s]+\)/.test(trimmed)) return true;
	if (/^\s*[-*+]\s+\[[ xX]\]\s+/m.test(trimmed)) return true;
	if (/(^|\s)\*\*(?!\s)[^*\n]+\*\*(?=\s|[.,:;!?)]|$)/.test(trimmed)) return true;
	return false;
}

function detectStructuralCodeLanguage(trimmed: string): string | null {
	if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
		try {
			const parsed = JSON.parse(trimmed);
			if (parsed !== null && typeof parsed === 'object') {
				return 'json';
			}
		} catch {
			// Fall through for JS objects or incomplete JSON
		}
	}

	if (
		/^diff --git\b/m.test(trimmed) ||
		(/^---\s+\S/m.test(trimmed) && /^\+\+\+\s+\S/m.test(trimmed) && /^@@\s+-\d+/m.test(trimmed))
	) {
		return 'diff';
	}

	if (/^#!.*\b(bash|sh|zsh)\b/.test(trimmed)) return 'bash';
	if (/^#!.*\bpython\d*\b/.test(trimmed)) return 'python';
	if (/^#!.*\b(node|bun|deno)\b/.test(trimmed)) return 'javascript';

	if (
		/^\s*FROM\s+\S+/im.test(trimmed) &&
		/^\s*(WORKDIR|COPY|ADD|RUN|CMD|ENTRYPOINT|ENV|EXPOSE|ARG|LABEL)\s+/im.test(trimmed)
	) {
		return 'dockerfile';
	}

	if (/^\s*#include\s*[<"][^>"]+[>"]/m.test(trimmed)) {
		return /\b(std::|iostream|vector|string|unordered_map|cout|cin|namespace|template\s*<|nullptr)\b/.test(
			trimmed
		)
			? 'cpp'
			: 'c';
	}

	if (
		(/^\s*package\s+[a-zA-Z_]\w*\b/m.test(trimmed) &&
			(/\bfunc\s+/.test(trimmed) || /\bimport\s+/.test(trimmed))) ||
		(/\bfunc\s+\w*\s*\([^)]*\).*\{/.test(trimmed) && /(:=|\bfmt\.)/.test(trimmed))
	) {
		return 'go';
	}

	if (
		/\bfn\s+[a-zA-Z_]\w*\s*\(/.test(trimmed) &&
		/(\bprintln!\s*\(|\bvec!\s*\[|\blet\s+mut\b|\bimpl\b|::\w+|->\s*[A-Za-z&[(])/.test(trimmed)
	) {
		return 'rust';
	}

	if (
		/\bpublic\s+(class|interface|enum)\s+\w+/.test(trimmed) ||
		/\bpublic\s+static\s+void\s+main\s*\(/.test(trimmed) ||
		/\bSystem\.out\.print/.test(trimmed)
	) {
		return 'java';
	}

	if (
		/^\s*(async\s+)?def\s+[a-zA-Z_]\w*\s*\([^)]*\)\s*(->\s*[^:]+)?:/m.test(trimmed) ||
		/^\s*from\s+[a-zA-Z_][\w.]*\s+import\s+/m.test(trimmed) ||
		(/\belif\b/.test(trimmed) && /:\s*$/m.test(trimmed))
	) {
		return 'python';
	}

	if (
		/^\s*(SELECT\b[\s\S]+\bFROM\b|INSERT\s+INTO\b|UPDATE\b[\s\S]+\bSET\b|DELETE\s+FROM\b|CREATE\s+(TABLE|INDEX|VIEW|DATABASE)\b|ALTER\s+TABLE\b|DROP\s+(TABLE|INDEX|VIEW)\b|WITH\s+\w+\s+AS\s*\()/i.test(
			trimmed
		)
	) {
		return 'sql';
	}

	if (
		/^\s*(query|mutation|subscription|fragment|schema|type|input|enum)\b[^{]*\{[\s\S]*\}/m.test(
			trimmed
		) &&
		!/[;=>]/.test(trimmed)
	) {
		return 'graphql';
	}

	if (
		/^\s*(<!DOCTYPE\s+html|<\?xml\b)/i.test(trimmed) ||
		(/^\s*<[a-zA-Z][\w:-]*(\s[^>]*)?>[\s\S]*<\/[a-zA-Z][\w:-]*>\s*$/s.test(trimmed) &&
			!/^\s*(import|export|const|let|var|function)\b/m.test(trimmed))
	) {
		return 'xml';
	}

	if (
		/\b(interface|type)\s+[A-Z]\w*(\s*<[^>]+>)?\s*(=|\{)/.test(trimmed) ||
		(/\b(const|let|function|export|async)\b/.test(trimmed) &&
			/(:\s*(string|number|boolean|unknown|never|any|void|Record<|Promise<|Array<)|<[A-Z]\w*>\s*\(|\bas\s+const\b)/.test(
				trimmed
			))
	) {
		return 'typescript';
	}

	if (
		/^\s*(import\s+[\s\S]+?\s+from\s+['"]|export\s+(default\s+)?(function|const|let|class|async)\b|(const|let|var)\s+[a-zA-Z_$][\w$]*\s*=|console\.(log|error|warn)\()/m.test(
			trimmed
		)
	) {
		return 'javascript';
	}

	if (
		/^\s*([.#@]?[a-zA-Z*_:[\]][^{}\n]*)\{\s*\n?[\s\S]*?[a-z-]+\s*:\s*[^;{}\n]+;/m.test(trimmed) &&
		!/\b(const|let|var|function|return|interface|type)\b/.test(trimmed)
	) {
		return 'css';
	}

	if (
		/^\s*set\s+-[euox]+\b/m.test(trimmed) ||
		(/\b(curl|wget|grep|awk|sed|jq|docker|kubectl|git|npm|bun|pnpm|export|chmod|mkdir)\b/.test(
			trimmed
		) &&
			/(\|\s*\w+|&&|\$\([^)]+\)|--[a-z-]+|\s-[a-zA-Z]+\b)/.test(trimmed) &&
			!/[{};]/.test(trimmed))
	) {
		return 'bash';
	}

	const lines = trimmed.split('\n');
	if (lines.length >= 2) {
		const yamlKeyLines = lines.filter((line) =>
			/^\s*[a-zA-Z_][a-zA-Z0-9_-]*:\s*(\S.*)?$/.test(line)
		);
		const yamlNested = lines.some((line) => /^\s{2,}([a-zA-Z0-9_-]+:|-\s+\S)/.test(line));
		const hasSentencePunctuation = /\.\s*$/m.test(trimmed);
		if (yamlKeyLines.length >= 2 && yamlNested && !hasSentencePunctuation) {
			return 'yaml';
		}
	}

	return null;
}

/**
 * Automatically detect the programming or markup language of a code snippet or note.
 * When `allowMarkdown` is true (top-level note editor), defaults to `'markdown'` for
 * Markdown syntax and natural-language prose to avoid false positives.
 */
export function detectCodeLanguage(
	code: string,
	options: { allowMarkdown?: boolean } = {}
): string {
	const allowMarkdown = options.allowMarkdown ?? false;
	const trimmed = code.trim();
	if (!trimmed) {
		return allowMarkdown ? 'markdown' : 'plaintext';
	}

	if (allowMarkdown && hasStrongMarkdownSignals(trimmed)) {
		return 'markdown';
	}

	const structural = detectStructuralCodeLanguage(trimmed);
	if (structural) {
		return structural;
	}

	if (allowMarkdown) {
		if (
			/^\s*#\s+\S/m.test(trimmed) ||
			/^\s*[-*]\s+\S/m.test(trimmed) ||
			/^\s*\d+\.\s+\S/m.test(trimmed) ||
			/^\s*>\s+\S/m.test(trimmed)
		) {
			return 'markdown';
		}
	}

	const auto = hljs.highlightAuto(trimmed, AUTO_DETECT_LANGUAGES);
	if (!auto.language || !hljs.getLanguage(auto.language)) {
		return allowMarkdown ? 'markdown' : 'plaintext';
	}

	if (allowMarkdown) {
		const hasCodeTokens =
			/[{}();=<>]|->|=>|::|\b(def|func|fn|class|import|export|const|let|var|return|SELECT|FROM|WHERE)\b/.test(
				trimmed
			);
		if (auto.relevance < 5 || !hasCodeTokens) {
			return 'markdown';
		}
	} else if (auto.relevance < 2) {
		return 'plaintext';
	}

	return auto.language;
}

export function detectNoteLanguage(source: string): { language: string; autoDetected: boolean } {
	const language = detectCodeLanguage(source, { allowMarkdown: true });
	return {
		language,
		autoDetected: language !== 'markdown' && Boolean(source.trim())
	};
}

export function highlightCode(
	code: string,
	lang?: string,
	options: { autoDetect?: boolean } = {}
): { html: string; language: string; autoDetected: boolean } {
	const rawLang = (lang ?? '').trim().toLowerCase().replace(/^language-/, '');
	const shouldAutoDetect =
		options.autoDetect !== false && (!rawLang || rawLang === 'auto');

	const language = shouldAutoDetect
		? detectCodeLanguage(code, { allowMarkdown: false })
		: normalizeHljsLanguage(lang);

	if (language === 'plaintext' || !hljs.getLanguage(language)) {
		return { html: escapeHljsHtml(code), language, autoDetected: shouldAutoDetect };
	}
	return {
		html: hljs.highlight(code, { language, ignoreIllegals: true }).value,
		language,
		autoDetected: shouldAutoDetect
	};
}

export function sanitizeHljsMarkup(raw: string): string {
	if (typeof window === 'undefined') return raw;
	return DOMPurify.sanitize(raw, {
		ALLOWED_TAGS: ['span', '#text'],
		ALLOWED_ATTR: ['class'],
		ALLOW_ARIA_ATTR: false,
		ALLOW_DATA_ATTR: false
	});
}

const FENCE_RE = /(^```([a-zA-Z0-9_-]*)[ \t]*\n)([\s\S]*?)(\n```(?=\n|$))/gm;

/**
 * Highlight Markdown source with Highlight.js while keeping exact 1:1 character
 * correspondence (no added/removed characters) so a grid-stacked <textarea> caret
 * remains in the exact same plane as the rendered text.
 * Fenced blocks without an explicit language tag are auto-detected.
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

/**
 * Highlight note editor source using either an explicit language or auto-detection.
 * Maintains exact 1:1 character correspondence with the underlying <textarea>.
 */
export function highlightNoteSource(
	source: string,
	lang: string = 'auto'
): { html: string; language: string; autoDetected: boolean } {
	const isAuto = !lang || lang === 'auto';
	const detection = isAuto
		? detectNoteLanguage(source)
		: { language: normalizeHljsLanguage(lang), autoDetected: false };

	if (!source) {
		return { html: '', language: detection.language, autoDetected: detection.autoDetected };
	}

	if (detection.language === 'markdown') {
		return {
			html: highlightMarkdownSource(source),
			language: 'markdown',
			autoDetected: detection.autoDetected
		};
	}

	const { html } = highlightCode(source, detection.language, { autoDetect: false });
	const safe = sanitizeHljsMarkup(html);
	return {
		html: source.endsWith('\n') ? `${safe} ` : safe,
		language: detection.language,
		autoDetected: detection.autoDetected
	};
}
