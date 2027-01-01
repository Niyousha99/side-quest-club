// Netlify entry point for the API. netlify.toml publishes public/ as the site.
import { handle } from '../../api.js';
import { notionStore } from '../../notion.js';

export default (req) => {
  const { NOTION_TOKEN, NOTION_DATA_SOURCE_ID, CLUB_KEY } = process.env;
  return handle(req, {
    store: notionStore({ token: NOTION_TOKEN, dataSourceId: NOTION_DATA_SOURCE_ID }),
    clubKey: CLUB_KEY,
  });
};

export const config = { path: '/api/*' };
