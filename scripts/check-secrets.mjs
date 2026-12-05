// pre-commit 檢查：擋下 .env 與疑似 API key。也可以手動跑 `npm run check-secrets`。
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PATTERNS = [
  ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenRouter key', /sk-or-(v1-)?[A-Za-z0-9]{20,}/],
  ['OpenAI key', /sk-(proj-)?[A-Za-z0-9]{32,}/],
  ['GitHub token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}/],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const BAD_FILE = /(^|\/)\.env(\.(?!example$)[^/]*)?$|\.(pem|key)$/;

const all = process.argv.includes('--all');
const files = execSync(all ? 'git -c core.quotePath=false ls-files' : 'git -c core.quotePath=false diff --cached --name-only --diff-filter=ACM', { encoding: 'utf8' })
  .split('\n').filter(Boolean);

const problems = [];
for (const f of files) {
  if (BAD_FILE.test(f)) { problems.push(`${f}: 不能提交密鑰檔`); continue; }
  if (/(^|\/)(node_modules|public\/mediapipe)\//.test(f) || /\.(png|jpe?g|gif|webp|ico|wasm|tflite|woff2?)$/.test(f)) continue;
  let text;
  try {
    text = all ? readFileSync(f, 'utf8') : execSync(`git show ":${f}"`, { encoding: 'utf8', maxBuffer: 1 << 26 });
  } catch { continue; }
  for (const [name, re] of PATTERNS) if (re.test(text)) problems.push(`${f}: 疑似 ${name}`);
}

if (problems.length) {
  console.error('\n✋ 偵測到可能的密鑰，已擋下這次 commit：\n  ' + problems.join('\n  '));
  console.error('\n把 key 移到 .env（已被 .gitignore 排除），變數名稱寫進 .env.example。\n');
  process.exit(1);
}
