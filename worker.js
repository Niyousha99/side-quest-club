// Cloudflare Workers entry point. public/ is served as static assets; see wrangler.jsonc.
import { handle } from './api.js';
import { notionStore } from './notion.js';

export default {
  fetch: (req, env) => handle(req, {
    store: notionStore({ token: env.NOTION_TOKEN, dataSourceId: env.NOTION_DATA_SOURCE_ID }),
    clubKey: env.CLUB_KEY,
  }),
};
