// Tests for lint-migration.sh: each unsafe pattern is reported with file and line, safe forms pass, and exit codes are stable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./lint-migration.sh', import.meta.url));
const hasBash = spawnSync('bash', ['--version']).status === 0;

function lint(files) {
    const dir = mkdtempSync(join(tmpdir(), 'lint-migration-'));
    try {
        for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
        const result = spawnSync('bash', [SCRIPT, dir], { encoding: 'utf8' });
        return { status: result.status, out: result.stdout, err: result.stderr };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('safe expand-style statements pass with exit 0', { skip: !hasBash }, () => {
    const { status, out } = lint({
        '0001_safe.sql': [
            'CREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint NOT NULL);',
            'CREATE INDEX CONCURRENTLY orders_user_id_idx ON orders (user_id);',
            'ALTER TABLE users ADD COLUMN opt_in boolean NOT NULL DEFAULT false;',
            'ALTER TABLE orders ADD CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id) NOT VALID;',
            'ALTER TABLE orders ADD CONSTRAINT orders_user_nn CHECK (user_id IS NOT NULL) NOT VALID;',
            'DROP TABLE IF EXISTS old_orders;',
            '-- CREATE INDEX commented_out ON orders (status);',
        ].join('\n'),
    });
    assert.equal(status, 0);
    assert.match(out, /no unsafe statements/);
});

test('each unsafe pattern is reported with its file and line', { skip: !hasBash }, () => {
    const { status, out, err } = lint({
        '0002_unsafe.sql': [
            'CREATE INDEX orders_status_idx ON orders (status);',
            'ALTER TABLE orders ALTER COLUMN user_id SET NOT NULL;',
            'ALTER TABLE users ADD COLUMN region text NOT NULL;',
            'ALTER TABLE users RENAME COLUMN name TO full_name;',
            'ALTER TABLE users ALTER COLUMN age TYPE bigint;',
            'ALTER TABLE users DROP COLUMN legacy;',
            'ALTER TABLE orders ADD CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id);',
        ].join('\n'),
    });
    assert.equal(status, 1);
    const lines = out.trim().split('\n');
    assert.equal(lines.length, 7, out);
    assert.match(lines[0], /0002_unsafe\.sql:1: index built without CONCURRENTLY/);
    assert.match(out, /:2: SET NOT NULL/);
    assert.match(out, /:3: NOT NULL column added without a DEFAULT/);
    assert.match(out, /:4: rename breaks code/);
    assert.match(out, /:5: column type change/);
    assert.match(out, /:6: DROP without IF EXISTS/);
    assert.match(out, /:7: foreign key added without NOT VALID/);
    assert.match(err, /7 statement\(s\) to review/);
});

test('a missing path and a missing argument exit 2 with a usage message', { skip: !hasBash }, () => {
    const missing = spawnSync('bash', [SCRIPT, join(tmpdir(), 'does-not-exist-lint-migration')], { encoding: 'utf8' });
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /does not exist/);
    const noArgs = spawnSync('bash', [SCRIPT], { encoding: 'utf8' });
    assert.equal(noArgs.status, 2);
    assert.match(noArgs.stderr, /usage/);
});
