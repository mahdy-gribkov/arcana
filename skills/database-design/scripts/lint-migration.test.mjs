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
            'DROP TABLE IF EXISTS old_orders; -- lint-migration: allow contract step, no reader since release 41',
            '-- CREATE INDEX commented_out ON orders (status);',
            '/* DROP TABLE users;',
            '   /* nested */ CREATE INDEX x ON y (z); */',
            "UPDATE orders SET note = 'it is -- not a comment; DROP TABLE x' WHERE id = 1;",
            "DO $$ BEGIN EXECUTE 'DROP TABLE y'; END $$;",
            'ALTER TABLE users ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();',
            'CREATE UNIQUE INDEX CONCURRENTLY users_email_key ON users (email);',
            'ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE USING INDEX users_email_key;',
            'DROP INDEX CONCURRENTLY orders_status_idx;',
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
    assert.match(out, /:6: DROP is a contract step/);
    assert.match(out, /:7: FOREIGN KEY or CHECK added without NOT VALID/);
    assert.match(err, /7 statement\(s\) to review/);
});

test('the contract, constraint, index-drop, rewrite and enum cases are reported', { skip: !hasBash }, () => {
    const { status, out } = lint({
        '0003_more.sql': [
            'ALTER TABLE users DROP COLUMN IF EXISTS legacy;',
            'ALTER TABLE orders ADD CONSTRAINT orders_amount_ck CHECK (amount > 0);',
            'DROP INDEX orders_status_idx;',
            'ALTER TABLE users ADD COLUMN public_id uuid NOT NULL DEFAULT gen_random_uuid();',
            'ALTER TABLE users ADD COLUMN seq bigint GENERATED ALWAYS AS IDENTITY;',
            'ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);',
            "ALTER TYPE order_status ADD VALUE 'refunded';",
        ].join('\n'),
    });
    assert.equal(status, 1);
    assert.equal(out.trim().split('\n').length, 7, out);
    assert.match(out, /:1: DROP is a contract step/);
    assert.match(out, /:2: FOREIGN KEY or CHECK added without NOT VALID/);
    assert.match(out, /:3: DROP INDEX without CONCURRENTLY/);
    assert.match(out, /:4: column added with a volatile DEFAULT/);
    assert.match(out, /:5: column added with a volatile DEFAULT, identity/);
    assert.match(out, /:6: UNIQUE or PRIMARY KEY built under an exclusive lock/);
    assert.match(out, /:7: enum ADD VALUE beside other statements/);
});

test('statements on a table created earlier in the same file are exempt, and enum ADD VALUE alone passes', { skip: !hasBash }, () => {
    const { status, out } = lint({
        '0004_new_table.sql': [
            'CREATE TABLE IF NOT EXISTS public."Audit" (id bigint PRIMARY KEY, at timestamptz NOT NULL);',
            'CREATE INDEX audit_at_idx ON public."Audit" (at);',
            'ALTER TABLE "Audit" ADD COLUMN who text NOT NULL;',
        ].join('\n'),
        '0005_enum.sql': "BEGIN;\nALTER TYPE order_status ADD VALUE 'refunded';\nCOMMIT;\n",
    });
    assert.equal(status, 0, out);
});

test('an index on an existing table is still flagged when another table is created in the file', { skip: !hasBash }, () => {
    const { status, out } = lint({
        '0006.sql': 'CREATE TABLE audit (id bigint);\nCREATE INDEX orders_at_idx ON orders (at);\n',
    });
    assert.equal(status, 1);
    assert.match(out, /0006\.sql:2: index built without CONCURRENTLY/);
});

test('an allow marker without a reason does not suppress the hit', { skip: !hasBash }, () => {
    const { status } = lint({ '0007.sql': 'DROP TABLE old_orders; -- lint-migration: allow\n' });
    assert.equal(status, 1);
});

test('a missing path and a missing argument exit 2 with a usage message', { skip: !hasBash }, () => {
    const missing = spawnSync('bash', [SCRIPT, join(tmpdir(), 'does-not-exist-lint-migration')], { encoding: 'utf8' });
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /does not exist/);
    const noArgs = spawnSync('bash', [SCRIPT], { encoding: 'utf8' });
    assert.equal(noArgs.status, 2);
    assert.match(noArgs.stderr, /usage/);
});
