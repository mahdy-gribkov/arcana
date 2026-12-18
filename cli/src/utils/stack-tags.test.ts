import { describe, it, expect } from "vitest";
import { infraTags, tagsForStack, typeAndLang } from "./stack-tags.js";

describe("stack tags", () => {
  it("maps npm, Python and Go names with versions and extras stripped, and keeps bare tag words", () => {
    expect(tagsForStack(["next@16", "@prisma/client@6", "FastAPI==0.120", "httpx[http2]"]).sort()).toEqual(
      ["database", "fastapi", "httpx", "next", "nextjs", "prisma", "react", "web"].sort(),
    );
    expect(tagsForStack(["github.com/gin-gonic/gin/v2", "docker", "  Kubernetes "])).toEqual([
      "gin",
      "web",
      "docker",
      "kubernetes",
    ]);
    // A Go module only matches on a path boundary; free text that is not a tag word adds nothing.
    expect(tagsForStack(["github.com/gin-gonic/ginx", "not a tag!"])).toEqual([]);
  });

  it("reads infrastructure markers through the path test once per tag", () => {
    const paths = new Set(["Dockerfile", ".github/workflows", ".gitlab-ci.yml"]);
    expect(infraTags((p) => paths.has(p))).toEqual(["docker", "ci-cd", "github-actions", "gitlab-ci"]);
    expect(infraTags(() => false)).toEqual([]);
  });

  it("picks type and language from manifests in the disk scan's order", () => {
    const has =
      (...files: string[]) =>
      (p: string) =>
        files.includes(p);
    expect(typeAndLang(has("go.mod", "package.json"), new Set())).toEqual({ type: "Go", lang: "go" });
    expect(typeAndLang(has("Cargo.toml"), new Set())).toEqual({ type: "Rust", lang: "rust" });
    expect(typeAndLang(has("pyproject.toml"), new Set())).toEqual({ type: "Python", lang: "python" });
    expect(typeAndLang(has("package.json"), new Set(["next"]))).toEqual({ type: "Next.js", lang: "javascript" });
    expect(typeAndLang(has("package.json"), new Set(["react"]))).toEqual({ type: "React", lang: "javascript" });
    expect(typeAndLang(has("package.json"), new Set())).toEqual({ type: "Node.js", lang: "javascript" });
    // TypeScript only on evidence: a tsconfig.json or a typescript dependency.
    expect(typeAndLang(has("package.json", "tsconfig.json"), new Set(["next"]))).toEqual({
      type: "Next.js",
      lang: "typescript",
    });
    expect(typeAndLang(has("package.json"), new Set(["typescript"]))).toEqual({ type: "Node.js", lang: "typescript" });
    expect(typeAndLang(has(), new Set())).toEqual({ type: "Unknown", lang: "general" });
  });
});
