// Fails when a Stripe API key or webhook signing secret appears in a tracked file.
// Committed keys are the leading cause of Stripe key takeovers; keys belong in AWS Secrets Manager.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PATTERNS = [
  { name: 'Stripe live key', re: /\b[sr]k_live_[A-Za-z0-9]{16,}/ },
  { name: 'Stripe test key', re: /\b[sr]k_test_[A-Za-z0-9]{16,}/ },
  { name: 'Stripe webhook secret', re: /\bwhsec_[A-Za-z0-9]{16,}/ },
  { name: 'AWS access key id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/ },
  { name: 'Private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Netlify token', re: /\bnfp_[A-Za-z0-9]{20,}/ },
];

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const findings = [];
for (const file of files) {
  const base = file.split('/').pop();
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) findings.push(`${file}: tracked env file`);
}
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // deleted in the working tree
  }
  if (text.includes('\0')) continue; // binary
  text.split('\n').forEach((line, i) => {
    // Reviewed false positive: the patterns are fixed, linear (no nested quantifiers) and only read files in this
    // repository, never user input, so they cannot cause a regular-expression denial of service.
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos
    for (const p of PATTERNS) if (p.re.test(line)) findings.push(`${file}:${i + 1}: ${p.name}`);
  });
}

if (findings.length) {
  console.error('Secrets found in the repository. Remove them, rotate/revoke the exposed credentials, and use a secrets manager:\n  ' + findings.join('\n  '));
  process.exit(1);
}
console.log('No secrets found');
