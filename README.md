# Side Quest Club

A shared tracker for hobbies and side quests, solo or with your squad, inside a pink retro handheld. Plan a quest, invite your friends, check in for XP and climb the leaderboard.

![The quest board: a sunset hike with three friends, two of them checked in](docs/board.png)

| Calendar | Leaderboard | Custom pickers |
| --- | --- | --- |
| <img src="docs/calendar.png" alt="A month of quests, colour-coded solo and squad" width="480"> | <img src="docs/leaderboard-phone.png" alt="The squad leaderboard on a phone" width="190"> | <img src="docs/picker-phone.png" alt="The pixel date picker in the new quest form" width="190"> |

**Live at [sidequestsclub.netlify.app](https://sidequestsclub.netlify.app/).** My squad's board is invite-only, so you'll see the console but not our quests. To try it properly, run your own in under a minute:

```sh
git clone https://github.com/Niyousha99/side-quest-club.git
cd side-quest-club
npm start
```

Then open http://localhost:4321. You need Node 20.12 or newer, and there's nothing to install. Quests are saved in `data/quests.json` until you connect Notion.

## What it does

- **Quests:** solo or squad, one-off or weekly, in eight categories. Every check-in is worth 20 XP, and every 50 XP is a level.
- **Calendar:** a month view, links that add a quest to Google Calendar or Outlook, and `.ics` import and export.
- **Squads:** friends join through an invite link. They don't need an account.
- **Works like a console:** the D-pad switches tabs, A starts a quest and B closes things. It also works on phones and with just a keyboard.

## How it's built

Plain HTML, CSS and JavaScript, with no framework, no build step and no packages. The whole app is about 130 KB, fonts included.

- **Notion is the database.** A small server function sits in front of it, so the Notion token never reaches the browser.
- **Check-ins survive collisions.** Notion can't merge edits, so when two friends check in at the same moment, one save can wipe out the other. The app looks again a few seconds later and re-sends anything that went missing.
- **One API, two homes.** It's written against the web-standard `Request` and `Response`, so the same code runs on Netlify and on your computer.
- **The pickers are custom.** The dropdowns, calendar and time keypad are built on the browser's own popovers, with keyboard support.

| File | What it does |
| --- | --- |
| `public/app.js` | The screens and everything you can tap. |
| `public/pickers.js`, `public/ui.js` | The custom form controls, and the HTML templates and icons. |
| `public/quests.js` | The quest rules, shared by the app and the API. |
| `public/calendar.js` | Calendar links, import and export. |
| `api.js` | The API: checks the invite key and every input. |
| `notion.js`, `file-store.js` | The two places quests can be stored. |
| `server.js`, `netlify/functions/api.mjs` | Run the API on your computer or on Netlify. |

Run the tests with `npm test`.

## Set up your own

### Store quests in Notion

Only you need a Notion account. Your friends never see it.

1. In Notion's [Developer portal](https://app.notion.com/developers/connections), create an internal connection in your personal workspace. On its **Configuration** tab, allow it to read, insert and update content, and copy the API token.
2. Make a Notion page to hold the database. On that page choose **••• > Connections > + Add connection** and pick your connection.
3. Copy `.env.example` to `.env` and paste the token after `NOTION_TOKEN=`.
4. Create the database:

   ```sh
   npm run setup:notion -- "https://www.notion.so/your-page-link"
   ```

5. In `.env`, replace the empty `NOTION_DATA_SOURCE_ID=` and `CLUB_KEY=` lines with the ones it prints, then run `npm start`.

You can edit or add rows in Notion too. A row needs at least a Name and a Date. Keep the column names as they are.

**Free plan:** Notion limits how many blocks a free workspace can ever create, and each new quest uses at least one. Check-ins and edits don't, because they're saved on the quest's own row. Keep yourself as the workspace's only member, since adding a second lowers the limit. See [Notion's current limits](https://developers.notion.com/reference/workspace-block-limits).

### Share it with friends

1. Fork this repo. In Netlify, choose **Add new project > Import an existing project** and pick your fork. Leave the build settings as they are.
2. Before the first deploy, add three environment variables from your `.env`: `NOTION_TOKEN`, `NOTION_DATA_SOURCE_ID` and `CLUB_KEY`. Mark the token and the key as secret. If you change one later, deploy again for it to take effect.
3. If your repo is public, turn off Deploy Previews in Netlify, or keep **Untrusted deploys policy** on **Require approval**. Otherwise a stranger's pull request could run code with your secrets.
4. Deploy, then send your friends the invite link:

   ```
   https://<your-site>.netlify.app/#key=<CLUB_KEY>
   ```

After that, every push to `main` runs the tests and deploys.

**Free plan:** on Netlify's credit-based free plan, all your sites share 300 credits a month and each production deploy uses 15. If they run out, every site on the account is paused until the next month. Put `[skip netlify]` in the commit message when a change doesn't need a deploy.

Any host that runs Node works too: set the same three variables plus `HOST=0.0.0.0`, serve it over HTTPS and add rate limiting in front.

## Privacy and security

- **The invite link is the lock.** Anyone who has it can see and change the board, so share it only with friends. To lock everyone out, change `CLUB_KEY` and send a new link.
- **The key stays out of web addresses sent to servers.** It sits after the `#` in the link, which browsers don't send. The app passes it to the API in a header.
- **Names are on the honour system.** There are no passwords, so someone with the link could play as somebody else.
- **The API is closed by default.** Without a key set, it refuses everyone. It also checks every input and can only touch rows in the quest database, and on Netlify it's rate limited.
- **No trackers.** The page loads nothing from other sites.

## Next steps

- [ ] **Notion Calendar:** show quests in Notion Calendar at the right time. The database already has the date column it needs, but the time is kept in a separate text column.
- [ ] **Two-way calendar sync:** connect a calendar account so changes flow both ways on their own. For now it's import and export.
- [ ] **Several friend groups on one site:** give each group its own invite link and its own board. For now each site has one link and one board, so a second group needs its own Netlify site and Notion database.

## Licence

The code is [MIT](LICENSE). The fonts (Pixelify Sans, Nunito and Silkscreen) are included under the SIL Open Font License; see `public/fonts/`.
