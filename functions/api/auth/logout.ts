/**
 * Signs out by clearing the HttpOnly session cookie.
 * Route: POST /api/auth/logout
 */
import { clearSessionCookie, jsonResponse } from '../../_lib/session';
import type { CfContext } from '../../_lib/types';

export async function onRequestPost({ request }: Pick<CfContext, 'request'>): Promise<Response> {
	return jsonResponse({ ok: true }, 200, {
		'Set-Cookie': clearSessionCookie(request)
	});
}
