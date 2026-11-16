# Injection and untrusted input

Examples in JavaScript or TypeScript, Python and Go. The rule is the same in each: data stays data.

## Contents
- SQL
- Command execution
- XSS
- Path traversal
- SSRF
- File uploads
- Deserialization and templates
- Regular expressions

## SQL

```python
# BAD
cursor.execute(f"SELECT * FROM users WHERE id = {user_id}")
# GOOD
cursor.execute("SELECT id, email FROM users WHERE id = %s", (user_id,))
```

```go
// BAD
db.QueryContext(ctx, fmt.Sprintf("SELECT * FROM users WHERE id = %d", id))
// GOOD
db.QueryContext(ctx, "SELECT id, email FROM users WHERE id = $1", id)
```

Identifiers (column names in `ORDER BY`, table names) cannot be parameters: map them from an allowlist. ORM raw-query helpers are
injectable too (`$queryRawUnsafe`, `Sequelize.literal`, `text()` with f-strings); use the tagged or bound forms.

## Command execution

```python
# BAD: a shell parses the string
subprocess.run(f"convert {filename} out.png", shell=True)
# GOOD: an argument list, no shell, and "--" before user-controlled arguments where the tool supports it
subprocess.run(["convert", "--", str(UPLOAD_DIR / filename), "out.png"], check=True, timeout=30)
```

Prefer a library over a subprocess. When a subprocess is unavoidable, validate the argument against an allowlist and never let it start
with `-`.

## XSS

```tsx
// BAD: HTML from a user rendered as HTML
<div dangerouslySetInnerHTML={{ __html: comment.body }} />
element.innerHTML = userInput

// GOOD: render as text (React escapes by default)
<div>{comment.body}</div>
element.textContent = userInput

// When rich HTML is a feature: sanitize with an allowlist, on the server or right before rendering
import DOMPurify from 'isomorphic-dompurify'
<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(comment.html) }} />
```

Other sinks: `href` and `src` with user URLs (allow only `https:` and relative URLs, never `javascript:`), JSON embedded in a `<script>`
tag (escape `<` as `<`), and server templates with auto-escaping turned off. A strict CSP (`hardening.md`) limits the damage of a
miss.

## Path traversal

```ts
// BAD: "../../etc/passwd" walks out of the folder
const file = path.join(UPLOAD_DIR, req.params.name)

// GOOD: resolve, then confirm the result is still inside the folder
const resolved = path.resolve(UPLOAD_DIR, req.params.name)
if (!resolved.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) throw new ValidationError('name')
```

Better still, store files under generated ids and keep the user's file name only as metadata.

## SSRF

A server that fetches a user-supplied URL can be pointed at internal services and cloud metadata endpoints.

1. Allowlist schemes (`https:`) and, where possible, hosts.
2. Resolve the host and reject private, loopback, link-local and metadata addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`,
   `127.0.0.0/8`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`), then connect to the address you checked so DNS rebinding cannot
   swap it.
3. Do not follow redirects automatically, or re-check every hop.
4. Set short timeouts and a response size limit.
5. Run the fetcher with egress rules that block internal networks when the platform allows it.

## File uploads

- Limit size before reading the body; reject at the proxy too.
- Check the type by content (magic bytes), not by extension or the client's `Content-Type`.
- Store outside the web root or in object storage with private access; serve through signed, short-lived URLs.
- Generate the stored name; never reuse the uploaded one as a path.
- Serve user files with `Content-Disposition: attachment` or from a separate domain, and `X-Content-Type-Options: nosniff`, so an
  uploaded HTML or SVG file cannot run script on your origin.
- Scan with an antivirus service when files are shared with other users.

## Deserialization and templates

Never unpickle (`pickle`, `marshal`), `yaml.load` without `SafeLoader`, or Java and .NET native deserialization on untrusted data. Never
build a server-side template from user input (template injection); pass user data as variables. Never `eval`, `new Function` or
`vm.runInContext` user input.

## Regular expressions

Nested quantifiers such as `(a+)+` or `(\w+\s?)*` can take exponential time on crafted input (ReDoS). Bound input length before matching,
avoid nested quantifiers, and prefer linear-time engines (RE2, Go's `regexp`, Rust's `regex`) for patterns that run on user input.
