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

1. In Notion's [Developer portal](https://app.notion.com/developers/connections), create an internal connection in your personal workspace. On its **Configuration** tab, allow it to read, insert and update content, and copy the API token.
2. Make a Notion page to hold the database. On that page choose **••• > Connections > + Add connection** and pick your connection.
3. Copy `.env.example` to `.env` and paste the token after `NOTION_TOKEN=`.
4. Create the database:

   ```sh
   npm run setup:notion -- "https://www.notion.so/your-page-link"
   ```

5. In `.env`, replace the empty `NOTION_DATA_SOURCE_ID=` and `CLUB_KEY=` lines with the ones it prints, then `npm start`.

You can edit or add rows in Notion too. A row needs at least a Name and a Date. Keep the column names as they are.

**Free plan:** Notion limits how many blocks a free workspace can ever create, and each new quest uses at least one. Check-ins and edits don't, because they're saved on the quest's own row. Keep yourself as the workspace's only member, since adding a second lowers the limit. [Notion's current limits](https://developers.notion.com/reference/workspace-block-limits)

## Share it with friends

The app needs a small server to keep your Notion token secret. On Netlify that's the function in `netlify/functions/`, and `netlify.toml` has the settings.

1. Set up Notion first (above).
2. In Netlify, choose **Add new project > Import an existing project** and pick this repo. Leave the build settings as they are.
3. Before the first deploy, add three environment variables from your `.env`: `NOTION_TOKEN`, `NOTION_DATA_SOURCE_ID` and `CLUB_KEY`. Mark the token and the key as secret. If you change one later, deploy again for it to take effect.
4. Deploy, then send your friends the invite link:

   ```
   https://<your-site>.netlify.app/#key=<CLUB_KEY>
   ```

After that, every push to `main` runs the tests and deploys.

**Free plan:** on Netlify's credit-based free plan, all your sites share 300 credits a month and each production deploy uses 15. If they run out, every site on the account is paused until the next month. Put `[skip netlify]` in the commit message when a change doesn't need a deploy.

Any host that runs Node works too: set the same three variables plus `HOST=0.0.0.0`, and serve it over HTTPS.

**Who can do what:** anyone with the invite link can see and change the board. Names are on the honour system, with no passwords, so share the link only with friends. To lock everyone out, change `CLUB_KEY` and send a new link.

## How it fits together

| File | What it does |
| --- | --- |
| `public/` | The app. `quests.js` has the quest rules and `calendar.js` the calendar links, import and export. |
| `api.js` | The API: checks the invite key and every input. |
| `notion.js`, `file-store.js` | The two places quests can be stored. |
| `server.js`, `netlify/functions/api.mjs` | Run the API on your computer or on Netlify. |

Run the tests with `npm test`.

Fonts (Pixelify Sans, Nunito, Silkscreen) are included under the SIL Open Font License; see `public/fonts/`.
