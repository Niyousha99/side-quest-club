// One-time setup: creates the quest database inside a Notion page you've shared
// with your integration, then prints the lines to put in .env.
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { notion, SCHEMA } from './notion.js';

const envFile = join(import.meta.dirname, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const pageId = /([0-9a-f]{32})$/i.exec((process.argv[2] ?? '').split(/[?#]/)[0].replaceAll('-', ''))?.[1];
if (!process.env.NOTION_TOKEN || !pageId) {
  console.error('Usage: put NOTION_TOKEN in .env, then run\n  npm run setup:notion -- "<link to a Notion page>"');
  process.exit(1);
}

try {
  const db = await notion(process.env.NOTION_TOKEN, 'POST', 'databases', {
    parent: { type: 'page_id', page_id: pageId },
    title: [{ type: 'text', text: { content: 'Side Quest Club' } }],
    initial_data_source: { properties: SCHEMA },
  });
  console.log(`Created "Side Quest Club" in Notion: ${db.url}\n\nAdd these to .env:\n`);
  console.log(`NOTION_DATA_SOURCE_ID=${db.data_sources[0].id}`);
  if (!process.env.CLUB_KEY) console.log(`CLUB_KEY=${randomBytes(16).toString('hex')}`);
} catch (err) {
  console.error(err.message);
  if (err.status === 404) console.error('Share the page with your integration first: open the page, then ••• > Connections.');
  process.exit(1);
}
