export const BUNDLED_SKILL_VERSION = '1.0.0'

const GGR_CLI_SKILL_CONTENT = `---
name: geekgeekrun-cli
version: ${BUNDLED_SKILL_VERSION}
description: Use the local GeekGeekRun (en0th/geekgeekrun) CLI and local SQLite job database to search/collect BOSS Zhipin jobs safely, filter and analyze salaries/companies, and export structured reports with zero telemetry.
---

# GeekGeekRun (en0th/geekgeekrun) CLI Skill

You are assisting a user with their local **GeekGeekRun** workspace (\`en0th/geekgeekrun\`).

## Hard Privacy & Safety Boundaries

1. **Zero Telemetry / Local-Only**: Never exfiltrate cookies, \`llm.json\` API secrets, DingTalk tokens, or personal resumes. Never read or print raw API secrets.
2. **Collect-Only by Default**: When running CLI scraping or testing filters, default to **collect-only** mode so no chat messages or not-suitable marks are sent to BOSS Zhipin without explicit user confirmation.
3. **Never Bypass Anti-Bot / CAPTCHAs**: If BOSS presents a security verification challenge, pause and ask the user to complete it manually in the browser window.

## Native \`ggr\` CLI Reference

- Inspect CLI help and available subcommands:
  \`node packages/geek-auto-start-chat-with-boss/cli.mjs --help\`
- Collect jobs with city, keyword, and job-type (\`1901\`=全职, \`1902\`=实习, \`1903\`=兼职):
  \`node packages/geek-auto-start-chat-with-boss/cli.mjs scrape --city 上海 --keyword "前端开发" --job-type 1901 --limit 50\`
- Export or inspect collected job library from the local SQLite database (\`storage/geekgeekrun.sqlite\`):
  - Tables include \`job_info\`, \`company_info\`, \`boss_info\`, \`chat_startup_log\`, \`mark_as_not_suit_log\`, \`filter_condition_snapshot\`, \`ai_job_match_record\`, and \`llm_model\` (API keys are irreversibly masked).
  - Always query \`v_job_library\` / \`v_chat_startup_log\` / \`v_mark_as_not_suit_log\` read-only when generating market summaries or job comparisons.

## Recommended Workflow

1. Clarify target role, city, salary period (month/year/day/hour), and exclusions (negation-aware: e.g. "非外包"/"无需驻场" are preserved).
2. Run a bounded collect-only scrape first, then summarize salary distribution, top hiring companies, and AI match insights from the local SQLite database.
3. Present concrete findings and ask before initiating any automated outreach.
`

export const BUNDLED_SKILLS = Object.freeze([
  Object.freeze({
    name: 'geekgeekrun-cli',
    version: BUNDLED_SKILL_VERSION,
    content: GGR_CLI_SKILL_CONTENT
  })
])
