# Live sources

Official pages with the newest information. Leafy Goose reads them before it
drafts an answer and refreshes them every few hours. An agent with web access
can read them directly.

One source per line:

    - <type>: <target> | label: <name> | <option>: <value>

Types:

- `rss`: a feed. Reads the newest item. `match` keeps only titles that contain
  the text. `follow: no` uses the item summary instead of the full page.
- `page`: a web page, as text.
- `github-file`: a file in a GitHub repository, as `owner/repo/branch/path`.
- `github-discussions`: recent open discussions in `owner/repo`, titles and
  links only. Needs `GITHUB_TOKEN`. `category` keeps one category.

Other options: `limit` (items to list), `max-chars` (text kept per source).

## Sources

- rss: https://dev-rel.org/blog/feed.xml | label: Latest Community Digest | match: Community Digest | max-chars: 4500
- rss: https://dev-rel.org/blog/feed.xml | label: Latest DRF blog posts | follow: no | limit: 5 | max-chars: 1200
- page: https://dev-rel.org/community/touchpoints | label: Community Touchpoints page | max-chars: 2500
- github-file: DevRel-Foundation/governance/main/code_of_conduct.md | label: Current Code of Conduct | max-chars: 4500
- github-discussions: DevRel-Foundation/governance | label: Recent governance discussions | limit: 10
