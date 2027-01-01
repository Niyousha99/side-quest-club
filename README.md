# side-quest-club

A shared tracker for hobbies and side quests, solo or squad, in a pink handheld console. Plan quests, check in for XP, and swap events with your calendar.

Plain HTML, CSS and JavaScript with no packages to install. Needs Node 20.12 or newer.

## Run it

```sh
npm start
```

Open http://localhost:4321. Until you connect Notion, quests are saved in `data/quests.json`.

## Store quests in Notion

Only you need a Notion account. Your friends never see it.

1. Create an internal integration at https://www.notion.so/my-integrations and allow it to read, insert and update content.
2. Make a Notion page to hold the database. On that page choose **••• > Connections** and add your integration.
3. Copy `.env.example` to `.env` and paste the integration's secret after `NOTION_TOKEN=`.
4. Create the database:

   ```sh
   npm run setup:notion -- "https://www.notion.so/your-page-link"
   ```

5. Paste the lines it prints (`NOTION_DATA_SOURCE_ID` and `CLUB_KEY`) into `.env`, then `npm start`.

You can edit or add rows in Notion too. A row needs at least a Name and a Date. Keep the column names as they are.

**Free plan:** Notion limits how many blocks a free workspace can ever create, and each new quest uses at least one. Check-ins and edits don't, because they're saved on the quest's own row. Keep yourself as the workspace's only member, since adding a second lowers the limit. [Notion's current limits](https://developers.notion.com/reference/workspace-block-limits)

## Share it with friends

The app needs a small server to keep your Notion token secret, so a static host such as GitHub Pages won't work. Cloudflare Workers has a free plan, and `wrangler.jsonc` is ready for it. Wrangler is Cloudflare's own deploy tool; `npx` downloads it when you run these:

```sh
npx wrangler login
npx wrangler secret put NOTION_TOKEN
npx wrangler secret put NOTION_DATA_SOURCE_ID
npx wrangler secret put CLUB_KEY
npx wrangler deploy
```

Then send your friends the invite link:

```
https://<your-worker-address>/#key=<CLUB_KEY>
```

Any host that runs Node works too: set the same three variables plus `HOST=0.0.0.0`, and serve it over HTTPS.

**Who can do what:** anyone with the invite link can see and change the board. Names are on the honour system, with no passwords, so share the link only with friends. To lock everyone out, change `CLUB_KEY` and send a new link.

## How it fits together

| File | What it does |
| --- | --- |
| `public/` | The app. `quests.js` has the quest rules and `calendar.js` the calendar links, import and export. |
| `api.js` | The API: checks the invite key and every input. |
| `notion.js`, `file-store.js` | The two places quests can be stored. |
| `server.js`, `worker.js` | Run the API on Node or on Cloudflare Workers. |

Run the tests with `npm test`.

Fonts (Pixelify Sans, Nunito, Silkscreen) are included under the SIL Open Font License; see `public/fonts/`.
