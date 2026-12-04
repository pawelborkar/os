/**
 * Signs out by clearing the HttpOnly session cookie.
 * Route: POST /api/auth/logout
 */
import { clearSessionCookie, jsonResponse } from '../../_lib/session.js';

export async function onRequestPost({ request }) {
	return jsonResponse({ ok: true }, 200, {
		'Set-Cookie': clearSessionCookie(request)
	});
}
