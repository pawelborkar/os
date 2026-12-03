import type { HandleClientError } from '@sveltejs/kit';

const RELOAD_GUARD_KEY = 'os_chunk_reload_at_v1';
const RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadError(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	const msg = error.message.toLowerCase();
	return (
		msg.includes('failed to fetch dynamically imported module') ||
		msg.includes('importing a module script failed') ||
		msg.includes('error loading dynamically imported module') ||
		msg.includes('loading chunk') ||
		msg.includes('unable to preload css')
	);
}

export const handleError: HandleClientError = ({ error, event, message }) => {
	if (typeof window !== 'undefined' && isChunkLoadError(error)) {
		try {
			const lastReload = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? '0');
			const now = Date.now();
			if (!Number.isFinite(lastReload) || now - lastReload > RELOAD_COOLDOWN_MS) {
				window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
				window.location.assign(event.url.href);
				return { message: 'Updating to the latest version…' };
			}
		} catch {
			window.location.reload();
			return { message: 'Updating to the latest version…' };
		}
	}

	return {
		message: message || 'Something went wrong.'
	};
};
