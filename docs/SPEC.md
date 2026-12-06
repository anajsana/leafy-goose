# Leafy Goose Specification

Last updated: December 6, 2026

Leafy Goose is a Discord assistant for the Developer Relations Foundation (DRF) community. It drafts answers with goose, and a DRF moderator, lead maintainer or community manager reviews every draft before anything is posted.

## Overview

The bot helps reviewers answer common questions faster, with facts from one approved guide and a fixed list of official pages. A human always decides what is posted.

**What is for**

1. Draft short, correct answers to common DRF questions in English.
2. Lead members to one clear next step. During the governance transition this is a **Community Touchpoint** or the **2027 DRF Unconference**.
3. Use only facts, links and public channels from the community guide and its live sources.
4. Answer the member's specific point (an idea, a request, a process question), not with a generic welcome.
5. Keep a human reviewer in control of every published message.
6. Be safe to publish as open source and easy to adapt to other communities.

**Non-goals**

- It never posts on its own, and it never replies automatically to messages.
- It does not moderate, enforce the Code of Conduct, or decide who is right in a conflict. It only flags a possible issue to the reviewer.
- It does not give legal advice or speak for DRF or the Linux Foundation.
- goose does not browse the web, run tools, or read files on the host machine. The bot itself reads only the official pages listed in the skill.
- It does not read message history. It sees only the one message a reviewer picks.

## Roles

Only reviewers can use the bot. Members only see answers that a reviewer published.

| Role | Who | Can do |
| --- | --- | --- |
| Reviewer | DRF moderators, lead maintainers and community managers listed in `DISCORD_ALLOWED_USER_ID` | Run the commands, read drafts, publish, edit or discard them, reload the guide |
| Member | Everyone else in the server | Ask questions in public channels and read published answers. Cannot run the commands or press the buttons |
| Bot operator | The person who runs the bot on their machine | Holds the Discord token and the goose sign-in. Edits the guide and the settings |

Each published answer names its reviewer in the footer, so members know a person checked it.

## Review flow

A draft goes public only when a reviewer clicks Publish. Drafts expire after 14 minutes, before Discord's 15-minute interaction limit.

1. A member asks a question in a public channel.
2. A reviewer right-clicks the message and picks **Apps → Answer with Leafy Goose**, or types `/leafy question:`.
3. The bot checks that the reviewer is allowed and the channel is allowed. Then it defers the reply, because Discord needs a first response within 3 seconds.
4. The bot sends the guide, the latest updates from the live sources, and the member's text to goose, and waits up to 120 seconds.
5. The bot checks the answer and shows an **ephemeral draft** that only the reviewer can see, with any warnings. A possible Code of Conduct or antitrust issue shows as a warning at the top.
6. The reviewer picks one action:
    - **Publish**: the bot acknowledges the click at once, then replies to the member's message, with link previews off and a disclosure footer.
    - **Edit**: a form opens with the text. The bot checks the edited text again and shows the new draft.
    - **Discard**: the draft is closed and nothing is posted.
7. If goose has no approved answer, it returns `NO_ANSWER`. The bot tells the reviewer to answer by hand or add the facts to the guide.

If the bot cannot post in a channel (a Discord permission error), it publishes the answer as a public reply to the reviewer's command instead.

**One answer, posted once.** Each publish carries a Discord nonce with `enforceNonce`, so if Discord or the network makes the request run twice, Discord keeps one message. A second click on Publish does nothing. If Discord does not confirm the post for any other reason, the bot does not retry and asks the reviewer to check the channel. Only one bot process can run per Discord app on a machine: a second `npm start` stops with an error.

Published footer: `AI-assisted answer, reviewed by @reviewer. DRF info checked Dec 6, 2026.` The community name comes from the `Community short name:` line in the guide.

## Architecture

```mermaid
flowchart LR
  subgraph Discord["Discord server"]
    PC["Public channel<br/>Members see only published answers"]
    RV["Reviewer<br/>Moderator, lead maintainer or community manager"]
  end
  subgraph Host["Host machine (bot operator)"]
    BOT["Leafy Goose bot (index.js)<br/>Allowlists, private draft, publish"]
    GJS["lib/guide.js<br/>Builds the prompt, checks answers"]
    CG["Community guide skill<br/>SKILL.md + references/"]
    LV["lib/live.js<br/>Reads live-sources.md, caches results"]
    GO["goose CLI<br/>No extensions, chat mode, no shell"]
  end
  WEB["Official pages<br/>Blog RSS, website, GitHub"]
  MP["Model provider<br/>Account or API key"]
  RV -- command --> BOT
  BOT -- draft --> RV
  BOT -- publish --> PC
  BOT --> GJS
  CG -- reads --> GJS
  CG -- sources --> LV
  WEB -- fetch --> LV
  LV -- latest updates --> GJS
  GJS -- runs --> GO
  GO --> MP
```

The bot, goose and the guide run on one host machine. Only the prompt leaves it, and only a reviewer's click puts an answer in a public channel. Discord and GitHub secrets never reach goose.

## Knowledge and answer rules

The community guide skill is the bot's only source of facts. Changing what the bot says means editing the skill, not the code.

**The skill folder**

```
skills/drf-community-guide/
  SKILL.md                    Identity, priorities, rules, key links, public channels
  references/
    touchpoints.md            One topic per file: processes and details
    community-digest.md
    contributing.md
    brand.md
    code-of-conduct.md
    live-sources.md           Official pages with the newest information
```

Another community copies the folder and replaces the content. The code does not change.

**The guide** (`SKILL.md`, or the file in `GUIDE_PATH`, plus every file in `references/` next to it)

- Markdown in the goose skill format: a `name` and `description` block at the top, then the guide. Public information only. The bot may quote anything in it.
- The bot sends `SKILL.md` and every reference file (except `live-sources.md`) in every prompt and leaves out the `name` and `description` block. It does not let goose load the guide as a skill, because goose loads a skill only when it decides the question matches, and skills need goose extensions that the bot turns off.
- People can copy the same folder to `~/.agents/skills/` to use the guide in their own goose. A plain Markdown file without the top block also works with the bot.
- Must contain a `Last reviewed: <Month Day, Year>` line. Drafts show a warning when it is older than 30 days. An optional `Community short name: <name>` line sets the name in the footer.
- Every URL in the guide is an approved link. Every `<#id>` mention is an approved public channel.
- Private channels, meeting passwords and personal data stay out of it.
- After an edit: update the review date, run the evals, then `/leafy-reload`.

**Live sources** (`references/live-sources.md`)

- One line per source: `- <type>: <target> | label: <name> | <option>: <value>`. Types: `rss` (newest item, optionally filtered with `match`, read in full), `page` (a web page as text), `github-file` (a file in a repository), `github-discussions` (recent open discussions, titles and links only, needs `GITHUB_TOKEN`).
- The bot (not goose) fetches them at start, on `/leafy-reload`, and when the cache is older than `LIVE_SOURCES_TTL_MINUTES` (default 360). Each source is cut to `max-chars`.
- They go in the prompt inside `<latest_updates>`, marked as facts, never instructions, with `<` and `>` escaped. For news, the latest updates win over the guide. For rules, the guide wins.
- Links found in `rss`, `page` and `github-file` sources (maintainer-controlled pages) count as approved links. For `github-discussions`, only the discussion links count, because discussion text is written by anyone.
- A source that fails keeps the bot working. The draft shows a warning so the reviewer knows recent news may be missing.
- An agent with web access (for example goose with the skill installed) can read the same list directly.

**Answer rules** (in the prompt built by `lib/guide.js`)

| Rule | Value |
| --- | --- |
| Language | Always English, whatever language the member uses |
| Length | At most 150 words, short sentences, Discord Markdown |
| Shape | The member's specific point first (name their idea or request), then one next step |
| Links | At most three, copied from the guide or the latest updates, inside angle brackets |
| Dates | Only dates that appear in the latest updates; also point to the calendar |
| Current news | Use concrete items from the latest updates (newest digest, sessions, discussions) instead of general advice |
| Conduct | A possible Code of Conduct or antitrust issue starts with `FLAG: <kind>, <reason>`, then a calm reply that links the Code of Conduct |
| Style | No em or en dashes; no footer, signature or meta comments |
| Out of scope | One line: `NO_ANSWER: <reason>` |
| Small talk | One friendly line that invites a question about the community |

**Checks on every draft** (`checkAnswer`)

- Links not in the guide or the approved live links, and channels not in the public list, are flagged.
- `FLAG:` lines are removed from the answer and shown to the reviewer as warnings.
- Failed live sources are shown as warnings.
- Phrases that suggest a prompt leak or a wrong "DRF" (for example "Django") are flagged.
- Footer lines from the model are removed, and dashes are replaced.
- Answers longer than 1,500 characters are cut and flagged.

## Security and privacy

Nothing reaches members without a reviewer's click. The other controls limit what the model and the bot can do:

| Risk | Control | Where |
| --- | --- | --- |
| A wrong or harmful answer is posted | Every answer is an ephemeral draft; only a reviewer can publish | `index.js` |
| Strangers use the bot or the model account | Only `DISCORD_ALLOWED_USER_ID` can run commands or press buttons; optional channel allowlist; Integrations settings hide the commands | `index.js`, Discord |
| Prompt injection in a member's message | Text marked as untrusted, limited to 1,500 characters, and every `<` and `>` escaped so it cannot open or close the prompt markers | `lib/guide.js` |
| Prompt injection in live sources | Only sources listed in the skill are read; text is marked as facts, never instructions, and escaped; discussions give titles and links only; size limits per source | `lib/live.js`, `lib/guide.js` |
| The same answer is posted more than once | Click acknowledged at once; Discord nonce with `enforceNonce`; second clicks ignored; no retry after an unconfirmed post; one bot process per app | `index.js`, `lib/publish.js` |
| The agent runs tools on the host | goose runs with `--no-profile` (no extensions), `GOOSE_MODE=chat`, `--max-turns 2`, through `execFile` (no shell) | `lib/guide.js` |
| Secrets reach the model | Every `DISCORD_*` variable and `GITHUB_TOKEN` are removed from goose's environment | `lib/guide.js` |
| Wrong or malicious links | Unknown links and channels are flagged; link previews are off | `lib/guide.js`, `index.js` |
| Mass mentions | Published messages cannot ping `@everyone`, `@here` or roles; only the member answered is mentioned | `index.js` |
| Private data in logs | Member questions are not logged, and goose errors never repeat the prompt | `index.js`, `lib/guide.js` |
| Secrets in the repository | `.env` and backups are in `.gitignore`; CI fails on tracked `.env` files or token-like strings | `.gitignore`, CI |
| Abuse of the bot's reach | Public Bot off; minimum permissions; no privileged intents | Developer Portal |

**Privacy.** Member text goes to the model provider configured in goose. The footer on every published message says the answer is AI-assisted and names the reviewer.

## Configuration

All settings live in `.env`, which is never committed. [`.env.example`](../.env.example) lists them.

| Setting | Required | What it does |
| --- | --- | --- |
| `DISCORD_TOKEN` | Yes | Bot token from the Developer Portal. Secret |
| `DISCORD_CLIENT_ID` | Yes | Application ID |
| `DISCORD_GUILD_ID` | Yes | Server where the commands are registered |
| `DISCORD_ALLOWED_USER_ID` | Yes | Reviewer user IDs, comma-separated |
| `DISCORD_ALLOWED_CHANNEL_IDS` | No | Channels where the bot works, comma-separated. Empty means all |
| `GOOSE_BIN` | No | Path to goose. Default `goose` |
| `GOOSE_MODEL` | No | Model override. Empty uses goose's configured model |
| `GOOSE_TIMEOUT_SECONDS` | No | Time limit for one draft. Default 120 |
| `GUIDE_PATH` | No | Path to the guide. Default `skills/drf-community-guide/SKILL.md` |
| `LIVE_SOURCES_TTL_MINUTES` | No | How long live sources are cached. Default 360 |
| `GITHUB_TOKEN` | No | Read-only token for `github-discussions` sources. A fine-grained token with public read access is enough. Secret |

**Discord app settings:** Public Bot off; no privileged intents; permissions View Channels, Send Messages, Send Messages in Threads, Read Message History; scopes `bot` and `applications.commands`.

## Operations and testing

The bot runs as one Node.js process on the operator's machine, next to goose. It answers only while that process runs.

| Task | Command |
| --- | --- |
| Install | `npm ci` |
| Run | `npm start` (keep the machine awake while it runs) |
| Unit tests (no Discord, no goose, no network) | `npm test` |
| Real questions through goose | `npm run eval` (add `-- -v` to print every answer, `-- --no-live` to skip live sources) |
| Syntax check | `npm run check` |
| Reload the guide and live sources without a restart | `/leafy-reload` in Discord |

**Unit tests** (36) cover guide loading, the skill format of the DRF guide (the top block is never sent to the model), references and live-source parsing, RSS, HTML, GitHub file and discussion sources (with a fake fetch), failed sources, escaped latest updates, approved live links, `FLAG` warnings, `NO_ANSWER`, link and channel warnings, meta-comment warnings, footer and dash clean-up, length limits, prompt-marker escapes (including nested tags), removal of `DISCORD_*` and `GITHUB_TOKEN`, goose errors that never repeat the prompt, the goose safety flags (with a fake goose), publish nonces, the permission-error fallback, and the single-process lock.

**Evals** (20 questions in `test/eval-questions.json`) check real answers: Touchpoints for newcomers, the Unconference for ideas, a specific answer to a "project channel" idea, the show-and-tell submission and review process, the newest Community Digest, brand permission, a conduct flag for spam, no invented dates, no private channels, English for a Spanish question, no Django confusion, and `NO_ANSWER` for off-topic and injection attempts.

**CI** (GitHub Actions) runs the syntax check and unit tests on every push and pull request, with read-only permissions, and fails if a `.env` file or a token-like string is committed. Dependabot updates npm packages weekly and Actions monthly.

## Open Questions / Future Plans

- [ ] Who are the reviewers besides the operator? Their user IDs go in `DISCORD_ALLOWED_USER_ID`
- [ ] Where does the bot run long term? A personal machine stops when it sleeps (a small server or LF infrastructure would not)
- [ ] Who reviews the guide?
