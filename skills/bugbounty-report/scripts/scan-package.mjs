// Scan a PoC package folder for what must not ship in a bug bounty submission: personal data, secrets,
// local user paths, production endpoints and symbolic links; with --style also em/en dashes and emojis.
// Exit 1 when anything is found, 2 on bad usage or an unreadable file.
// Usage: node scan-package.mjs <folder-or-file> [--json] [--style]
// Printed excerpts never carry a secret: secret matches and URL passwords are masked before printing.
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRECTORIES = new Set(['node_modules', '.git']);
const BINARY_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.zip', '.gz', '.tar', '.7z', '.ico', '.woff', '.woff2', '.ttf', '.mp4', '.mov']);
const RESERVED_HOST = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|(?:[\w-]+\.)*(?:example\.(?:com|org|net)|test|invalid|example|localhost))(?::\d+)?$/i;
const RESERVED_EMAIL_DOMAIN = /@(?:[\w-]+\.)*(?:example\.(?:com|org|net)|test|invalid|example)$/i;
const MAX_EXCERPT = 100;

/**
 * Rules whose matched value is a secret: the report prints the rule and place, never the value. Token shapes for
 * Stripe, Google, GitHub fine-grained and npm follow gitleaks config/gitleaks.toml (commit 5f6ec56, read 2026-12-17).
 */
const SECRET_RULES = [
    { id: 'secret-aws-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
    { id: 'secret-github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
    { id: 'secret-github-fine-grained-token', pattern: /\bgithub_pat_\w{82}\b/ },
    { id: 'secret-api-key', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
    { id: 'secret-stripe-key', pattern: /\b(?:sk|rk)_(?:test|live|prod)_[A-Za-z0-9]{10,99}\b/ },
    { id: 'secret-google-api-key', pattern: /\bAIza[\w-]{35}(?![\w-])/ },
    { id: 'secret-npm-token', pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
    { id: 'secret-bearer-token', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/ },
    { id: 'secret-url-credentials', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"<>]+:[^\s/@'"<>{}$]+@/i },
    { id: 'secret-slack-token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
    { id: 'secret-private-key', pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
    { id: 'secret-jwt', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/ },
    { id: 'secret-assignment', pattern: /\b(?:api[_-]?key|secret|token|password|passwd)\b\s*[:=]\s*['"][^'"\s]{12,}['"]/i },
];
/**
 * The same patterns, global, to mask every secret in a line before any excerpt of it is printed. A URL keeps its user
 * and host and loses only the password (URL_PASSWORD), so the endpoint check still sees the host.
 */
const SECRET_MASKS = SECRET_RULES.filter((rule) => rule.id !== 'secret-url-credentials')
    .map((rule) => new RegExp(rule.pattern.source, `${rule.pattern.flags}g`));
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]*:\/\/[^\s/:@'"<>]+:)[^\s/@'"<>]+@/gi;
const PLACE_RULES = [
    { id: 'windows-user-path', pattern: /\b[A-Za-z]:\\+Users\\+(?!<|\{|%|Public\b|Default\b)[^\\\s<>"']+/ },
    { id: 'unix-home-path', pattern: /(?:\/Users|\/home)\/(?!<|\{|\$|user\b|username\b|runner\b)[A-Za-z0-9._-]+\// },
];
/** Opt-in house style (--style): some programs and researchers forbid these characters in a package. */
const STYLE_RULES = [
    // Built from code points so this source holds no dash character, not even as an escape.
    { id: 'dash-character', pattern: new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`) },
    { id: 'emoji', pattern: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u },
];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_PATTERN = /\bhttps?:\/\/([^\s/"'`<>)\]]+)/gi;

/** The line with every secret and URL password masked, so no excerpt can print one. */
function mask(line) {
    let masked = line.replace(URL_PASSWORD, '$1***@');
    for (const pattern of SECRET_MASKS) masked = masked.replace(pattern, '[redacted]');
    return masked;
}

function excerpt(maskedLine) {
    const trimmed = maskedLine.trim();
    return trimmed.length > MAX_EXCERPT ? `${trimmed.slice(0, MAX_EXCERPT)}...` : trimmed;
}

/** Findings for one file's text: [{ line, rule, excerpt }]. `style` adds the dash and emoji rules. */
export function scanText(text, { style = false } = {}) {
    const findings = [];
    const placeRules = style ? [...PLACE_RULES, ...STYLE_RULES] : PLACE_RULES;
    text.split(/\r?\n/).forEach((line, index) => {
        const lineNumber = index + 1;
        for (const rule of SECRET_RULES) {
            if (rule.pattern.test(line)) findings.push({ line: lineNumber, rule: rule.id, excerpt: '[redacted]' });
        }
        // Emails and hosts are read from the masked line: a URL password is not an email address.
        const masked = mask(line);
        for (const rule of placeRules) {
            if (rule.pattern.test(masked)) findings.push({ line: lineNumber, rule: rule.id, excerpt: excerpt(masked) });
        }
        for (const [email] of masked.matchAll(EMAIL)) {
            if (!RESERVED_EMAIL_DOMAIN.test(email)) findings.push({ line: lineNumber, rule: 'email', excerpt: excerpt(masked) });
        }
        for (const [, host] of masked.matchAll(URL_PATTERN)) {
            const bareHost = host.includes('@') ? host.split('@').pop() : host;
            if (!RESERVED_HOST.test(bareHost)) findings.push({ line: lineNumber, rule: 'external-endpoint', excerpt: excerpt(masked) });
        }
    });
    return findings;
}

/**
 * Every regular file under `target`, plus every symbolic link found (never followed: a link can point outside the
 * package, and a link to a folder made the read fail with EISDIR). The link target is not printed, as it can be a local path.
 */
function collectFiles(target) {
    const files = [];
    const links = [];
    const walk = (directory) => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            const path = join(directory, entry.name);
            if (entry.isSymbolicLink()) links.push(path);
            else if (entry.isDirectory()) { if (!SKIP_DIRECTORIES.has(entry.name)) walk(path); }
            else if (entry.isFile()) files.push(path);
        }
    };
    if (statSync(target).isDirectory()) walk(target);
    else files.push(target);
    return { files, links };
}

/** Text of a file: UTF-16 with a byte order mark is decoded, any other file with a NUL byte is binary (null). */
function readText(buffer) {
    if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer.subarray(2));
    if (buffer[0] === 0xfe && buffer[1] === 0xff) return new TextDecoder('utf-16le').decode(Buffer.from(buffer.subarray(2)).swap16());
    return buffer.includes(0) ? null : buffer.toString('utf8');
}

/** Scan a folder or a single file. Throws an actionable Error for a zip, a missing path or an unreadable file. */
export function scanPath(target, { style = false } = {}) {
    const absolute = resolve(target);
    if (/\.(zip|tgz|gz|tar|7z)$/i.test(absolute)) {
        throw new Error(`Cannot scan the archive ${absolute}: extract it into an empty folder and scan that folder, so every packaged file is read.`);
    }
    let stats;
    try {
        stats = statSync(absolute);
    } catch {
        throw new Error(`Cannot scan ${absolute}: the path does not exist. Pass the PoC package folder.`);
    }
    const root = stats.isDirectory() ? absolute : resolve(absolute, '..');
    const shown = (path) => relative(root, path).split('\\').join('/');
    const results = [];
    const { files, links } = collectFiles(absolute);
    for (const link of links) {
        results.push({ file: shown(link), line: 0, rule: 'symlink', excerpt: 'symbolic link, not followed: replace it with the real file or remove it' });
    }
    for (const file of files) {
        if (BINARY_EXTENSIONS.has(extname(file).toLowerCase())) continue;
        let buffer;
        try {
            buffer = readFileSync(file);
        } catch (error) {
            throw new Error(`Cannot read ${file}: ${error.code ?? error.message}. Fix its permissions or remove it, then scan again.`);
        }
        const text = readText(buffer);
        if (text === null) continue;
        for (const finding of scanText(text, { style })) results.push({ file: shown(file), ...finding });
    }
    return results;
}

function main() {
    const args = process.argv.slice(2);
    const asJson = args.includes('--json');
    const style = args.includes('--style');
    const target = args.find((arg) => !arg.startsWith('--'));
    if (!target) {
        process.stderr.write('Usage: node scan-package.mjs <package-folder> [--json] [--style]\n');
        process.exitCode = 2;
        return;
    }
    let results;
    try {
        results = scanPath(target, { style });
    } catch (error) {
        process.stderr.write(`${error.message}\n`);
        process.exitCode = 2;
        return;
    }
    if (asJson) process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    else {
        for (const result of results) process.stdout.write(`${result.file}:${result.line} ${result.rule} ${result.excerpt}\n`);
        process.stdout.write(`scan-package: ${results.length} finding(s)\n`);
    }
    process.exitCode = results.length === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
