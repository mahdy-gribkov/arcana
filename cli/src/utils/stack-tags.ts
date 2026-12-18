/**
 * What a project's stack says about it: the tag tables and marker files that map packages and paths to
 * skill tags. Pure functions over a path test and name lists, so the disk scan (project-context.ts) and
 * the MCP recommend tool (which never reads the client's disk) share one copy of every table.
 */

export interface ProjectContext {
  /** Project name from directory or package.json */
  name: string;
  /** Detected primary type */
  type: string;
  /** Primary language */
  lang: string;
  /** All detected tech tags */
  tags: string[];
  /** Extracted preferences from CLAUDE.md */
  preferences: string[];
  /** Names of existing .claude/rules/*.md files */
  ruleFiles: string[];
  /** Raw content of CLAUDE.md if it exists */
  claudeMdContent: string | null;
  /** Names of currently installed skills */
  installedSkills: string[];
}

/** Map npm package names to tech tags */
export const PACKAGE_TAG_MAP: Record<string, string[]> = {
  next: ["next", "nextjs", "react"],
  react: ["react"],
  "react-dom": ["react"],
  vue: ["vue"],
  svelte: ["svelte"],
  angular: ["angular"],
  tailwindcss: ["tailwind"],
  prisma: ["prisma", "database"],
  "@prisma/client": ["prisma", "database"],
  "drizzle-orm": ["drizzle", "database"],
  express: ["express", "node"],
  fastify: ["fastify", "node"],
  hono: ["hono", "node"],
  vitest: ["testing"],
  jest: ["testing"],
  mocha: ["testing"],
  playwright: ["playwright", "testing"],
  cypress: ["cypress", "testing"],
  remotion: ["remotion", "react"],
  three: ["threejs"],
  docker: ["docker"],
  electron: ["electron"],
  "react-native": ["react-native", "react", "mobile"],
  expo: ["expo", "react-native", "mobile"],
  graphql: ["graphql"],
  "@apollo/client": ["graphql", "apollo"],
  trpc: ["trpc"],
  "@trpc/server": ["trpc"],
  mongoose: ["mongodb", "database"],
  pg: ["postgresql", "database"],
  redis: ["redis"],
  ioredis: ["redis"],
  "socket.io": ["websocket"],
  ws: ["websocket"],
  webpack: ["webpack"],
  vite: ["vite"],
  tsup: ["tsup"],
  eslint: ["linting"],
  prettier: ["formatting"],
  storybook: ["storybook"],
  "@storybook/react": ["storybook", "react"],
};

/** Map Go module paths to tags */
export const GO_MODULE_TAG_MAP: Record<string, string[]> = {
  "github.com/gin-gonic/gin": ["gin", "web"],
  "github.com/gofiber/fiber": ["fiber", "web"],
  "github.com/labstack/echo": ["echo", "web"],
  "github.com/gorilla/mux": ["gorilla", "web"],
  "gorm.io/gorm": ["gorm", "database"],
  "github.com/jmoiron/sqlx": ["sqlx", "database"],
  "github.com/jackc/pgx": ["postgresql", "database"],
  "github.com/go-redis/redis": ["redis"],
  "github.com/rs/zerolog": ["zerolog", "logging"],
  "go.uber.org/zap": ["zap", "logging"],
  "github.com/stretchr/testify": ["testing"],
  "google.golang.org/grpc": ["grpc"],
  "google.golang.org/protobuf": ["protobuf"],
};

/** Map Python packages to tags */
export const PYTHON_PACKAGE_TAG_MAP: Record<string, string[]> = {
  django: ["django", "web"],
  flask: ["flask", "web"],
  fastapi: ["fastapi", "web"],
  pytorch: ["pytorch", "ml"],
  torch: ["pytorch", "ml"],
  tensorflow: ["tensorflow", "ml"],
  numpy: ["numpy"],
  pandas: ["pandas"],
  sqlalchemy: ["sqlalchemy", "database"],
  pytest: ["testing"],
  celery: ["celery", "async"],
  scrapy: ["scrapy", "scraping"],
  playwright: ["playwright", "testing"],
  requests: ["requests"],
  httpx: ["httpx"],
};

/** Files or folders whose presence adds tags. A path test answers for the disk or for a list of paths. */
const INFRA_MARKERS: readonly { paths: readonly string[]; tags: readonly string[] }[] = [
  { paths: ["Dockerfile", "docker-compose.yml", "docker-compose.yaml"], tags: ["docker"] },
  { paths: [".github/workflows"], tags: ["ci-cd", "github-actions"] },
  { paths: [".gitlab-ci.yml"], tags: ["ci-cd", "gitlab-ci"] },
  { paths: ["k8s", "kubernetes"], tags: ["kubernetes"] },
  { paths: ["terraform", "main.tf"], tags: ["terraform"] },
];

/** Tags from the infrastructure marker files that `has` reports present. */
export function infraTags(has: (path: string) => boolean): string[] {
  const tags = new Set<string>();
  for (const marker of INFRA_MARKERS) {
    if (marker.paths.some(has)) marker.tags.forEach((t) => tags.add(t));
  }
  return [...tags];
}

/**
 * Primary type and language from the manifest files `has` reports and the npm dependency names. A
 * package.json project is TypeScript only with a tsconfig.json or a typescript dependency; else JavaScript.
 */
export function typeAndLang(has: (path: string) => boolean, deps: ReadonlySet<string>): { type: string; lang: string } {
  if (has("go.mod")) return { type: "Go", lang: "go" };
  if (has("Cargo.toml")) return { type: "Rust", lang: "rust" };
  if (has("requirements.txt") || has("pyproject.toml")) return { type: "Python", lang: "python" };
  if (has("package.json")) {
    const lang = has("tsconfig.json") || deps.has("typescript") ? "typescript" : "javascript";
    if (deps.has("next")) return { type: "Next.js", lang };
    if (deps.has("react")) return { type: "React", lang };
    return { type: "Node.js", lang };
  }
  return { type: "Unknown", lang: "general" };
}

/** A version or extra suffix on a stack entry: `next@16`, `fastapi==0.120`, `httpx[http2]`. */
const STACK_SUFFIX = /(?:@[^/@]*$|[=<>!~[].*$)/;
/** A bare word that is a tag in itself (typescript, docker); anything else is only looked up in the tables. */
const TAG_WORD = /^[a-z0-9][a-z0-9.+-]{0,39}$/;

/**
 * Tags for stack entries an agent names: npm, Python and Go package names (a Go module matches by
 * prefix, so `github.com/gin-gonic/gin/v2` counts) and bare tag words.
 */
export function tagsForStack(entries: readonly string[]): string[] {
  const tags = new Set<string>();
  for (const entry of entries) {
    const raw = entry.trim().toLowerCase();
    const name = raw.startsWith("@") ? "@" + raw.slice(1).replace(STACK_SUFFIX, "") : raw.replace(STACK_SUFFIX, "");
    const mapped = [
      ...(PACKAGE_TAG_MAP[name] ?? []),
      ...(PYTHON_PACKAGE_TAG_MAP[name] ?? []),
      ...Object.entries(GO_MODULE_TAG_MAP)
        .filter(([mod]) => name === mod || name.startsWith(mod + "/"))
        .flatMap(([, t]) => t),
    ];
    mapped.forEach((t) => tags.add(t));
    if (mapped.length === 0 && TAG_WORD.test(name)) tags.add(name);
  }
  return [...tags];
}
