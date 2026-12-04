import { handleOAuthCallback } from '../../../_lib/oauth';
import type { CfContext } from '../../../_lib/types';

export async function onRequestGet(context: CfContext): Promise<Response> {
	return handleOAuthCallback('github', context);
}
