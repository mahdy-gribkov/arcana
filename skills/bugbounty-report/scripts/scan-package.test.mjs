import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanPath, scanText } from './scan-package.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'scan-package.mjs');
const rules = (text, options) => scanText(text, options).map((finding) => finding.rule);
// Windows profile paths are built from parts so no literal user path sits in this file.
const windowsPath = (...parts) => ['C:', 'Users', ...parts].join('\\');

test('clean text with reserved domains and placeholders has no findings', () => {
    const text = [
        'fetch("http://localhost:3000/x")',
        'fetch("https://attacker.example.com/cb")',
        'contact: researcher@example.com',
        `path: ${windowsPath('<name>', 'poc')}`,
        'path: /home/user/poc/',
        'a plain hyphen - is fine',
    ].join('\n');
    assert.deepEqual(scanText(text), []);
});

test('flags a real email, a production endpoint and local user paths', () => {
    assert.deepEqual(rules('mail me at jane.doe@gmail.com'), ['email']);
    assert.deepEqual(rules('curl https://api.vendor-prod.com/v1/items'), ['external-endpoint']);
    assert.deepEqual(rules(`open ${windowsPath('jane', 'Desktop', 'poc.js')}`), ['windows-user-path']);
    assert.deepEqual(rules('cd /Users/jane/work/poc/'), ['unix-home-path']);
    assert.deepEqual(rules('cd /home/jane/work/'), ['unix-home-path']);
});

test('flags secrets and never prints their value', () => {
    const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
    const found = scanText(`const t = "${token}"`);
    assert.equal(found[0].rule, 'secret-github-token');
    assert.equal(found[0].excerpt, '[redacted]');
    assert.ok(!JSON.stringify(found).includes(token));
    // Built at run time so repository secret scanners do not report the fixture itself.
    assert.deepEqual(rules(['AKIA', 'ABCDEFGHIJKLMNOP'].join('')), ['secret-aws-key']);
    assert.deepEqual(rules('-----BEGIN RSA PRIVATE KEY-----'), ['secret-private-key']);
    assert.deepEqual(rules('password = "hunter2hunter2hunter2"'), ['secret-assignment']);
    assert.deepEqual(rules('const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123"'), ['secret-jwt']);
});

test('flags em dash, en dash and emoji only with the style option', () => {
    const style = { style: true };
    assert.deepEqual(rules(`a ${String.fromCharCode(0x2014)} b`, style), ['dash-character']);
    assert.deepEqual(rules(`1${String.fromCharCode(0x2013)}2`, style), ['dash-character']);
    assert.deepEqual(rules('done \u{1F680}', style), ['emoji']);
    assert.deepEqual(rules(`a ${String.fromCharCode(0x2014)} b, done \u{1F680}`), []);
});

// Fixtures are joined at run time so repository secret scanners do not report this file.
const join2 = (...parts) => parts.join('');

test('flags Stripe, Google, GitHub fine-grained, npm and Bearer tokens and never prints them', () => {
    const cases = [
        [join2('sk_', 'live_', 'a1B2c3D4e5F6g7H8i9J0'), 'secret-stripe-key'],
        [join2('AIza', 'Sy', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'), 'secret-google-api-key'],
        [join2('github_pat_', 'A1b2C3d4E5'.repeat(8), 'xy'), 'secret-github-fine-grained-token'],
        [join2('npm_', 'a1b2c3d4e5f6'.repeat(3)), 'secret-npm-token'],
    ];
    for (const [value, rule] of cases) {
        const found = scanText(`const k = "${value}"`);
        assert.deepEqual(found.map((finding) => finding.rule), [rule], value.slice(0, 6));
        assert.ok(!JSON.stringify(found).includes(value));
    }
    const bearer = join2('Authorization: Bearer ', 'abcDEF123456ghiJKL7890mno');
    assert.deepEqual(rules(bearer), ['secret-bearer-token']);
    assert.deepEqual(rules('Authorization: Bearer <token>'), []);
});

test('a URL password is a secret, and no excerpt prints it', () => {
    const password = join2('Sup3rS3cret', 'Passw0rd');
    const found = scanText(`fetch("https://admin:${password}@api.vendor-prod.com/x")`);
    assert.deepEqual(found.map((finding) => finding.rule), ['secret-url-credentials', 'external-endpoint']);
    assert.ok(!JSON.stringify(found).includes(password));
    assert.match(found[1].excerpt, /admin:\*\*\*@api\.vendor-prod\.com/);
    assert.deepEqual(rules('postgres://app:<password>@localhost:5432/db'), []);
});

test('an email or endpoint excerpt masks any token on the same line', () => {
    const token = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
    const found = scanText(`curl -H "x: ${token}" https://api.vendor-prod.com # jane@gmail.com`);
    assert.deepEqual(found.map((finding) => finding.rule), ['secret-github-token', 'email', 'external-endpoint']);
    assert.ok(!JSON.stringify(found).includes(token));
});

test('reports 1-based line numbers', () => {
    const [finding] = scanText('ok\nok\nsee jane@gmail.com');
    assert.equal(finding.line, 3);
});

test('scanPath walks a folder, skips node_modules and binaries, reports relative paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'poc-'));
    mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'pkg', 'index.js'), 'jane@gmail.com');
    writeFileSync(join(dir, 'poc.js'), 'ok');
    writeFileSync(join(dir, 'README.md'), 'contact jane@gmail.com');
    writeFileSync(join(dir, 'shot.png'), Buffer.from([0, 1, 2, 0x6a, 0x61, 0x6e, 0x65, 0x40]));
    const results = scanPath(dir);
    assert.deepEqual(results.map((result) => [result.file, result.rule]), [['README.md', 'email']]);
});

test('scanPath reports a symbolic link (to a folder or a file) without following it', () => {
    const outside = mkdtempSync(join(tmpdir(), 'outside-'));
    writeFileSync(join(outside, 'leak.txt'), 'jane@gmail.com');
    const dir = mkdtempSync(join(tmpdir(), 'poc-'));
    writeFileSync(join(dir, 'poc.js'), 'ok');
    symlinkSync(outside, join(dir, 'linked-dir'));
    symlinkSync(join(outside, 'leak.txt'), join(dir, 'linked-file.txt'));
    const results = scanPath(dir).map((result) => [result.file, result.rule]).sort();
    assert.deepEqual(results, [['linked-dir', 'symlink'], ['linked-file.txt', 'symlink']]);
});

test('scanPath decodes UTF-16 files with a byte order mark', () => {
    const dir = mkdtempSync(join(tmpdir(), 'poc-'));
    const text = 'contact jane@gmail.com';
    writeFileSync(join(dir, 'le.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
    writeFileSync(join(dir, 'be.txt'), Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()]));
    const results = scanPath(dir).map((result) => [result.file, result.rule]).sort();
    assert.deepEqual(results, [['be.txt', 'email'], ['le.txt', 'email']]);
});

test('scanPath names a file it cannot read', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'poc-'));
    writeFileSync(join(dir, 'locked.txt'), 'x');
    chmodSync(join(dir, 'locked.txt'), 0o000);
    assert.throws(() => scanPath(dir), /Cannot read .*locked\.txt: EACCES/);
    chmodSync(join(dir, 'locked.txt'), 0o600);
});

test('scanPath refuses an archive and a missing path with actionable errors', () => {
    assert.throws(() => scanPath('poc.zip'), /extract it into an empty folder/);
    assert.throws(() => scanPath(join(tmpdir(), 'no-such-folder-for-scan')), /does not exist/);
});

test('the CLI exits 0 on a clean folder, 1 on findings, 2 on bad usage', () => {
    const clean = mkdtempSync(join(tmpdir(), 'poc-'));
    writeFileSync(join(clean, 'a.txt'), 'nothing here');
    assert.match(execFileSync('node', [SCRIPT, clean], { encoding: 'utf8' }), /0 finding/);
    const dirty = mkdtempSync(join(tmpdir(), 'poc-'));
    writeFileSync(join(dirty, 'a.txt'), 'jane@gmail.com');
    const failed = spawnSync('node', [SCRIPT, dirty], { encoding: 'utf8' });
    assert.equal(failed.status, 1);
    assert.match(failed.stdout, /a\.txt:1 email/);
    assert.equal(spawnSync('node', [SCRIPT], { encoding: 'utf8' }).status, 2);
    const asJson = spawnSync('node', [SCRIPT, dirty, '--json'], { encoding: 'utf8' });
    assert.equal(JSON.parse(asJson.stdout)[0].rule, 'email');
});
