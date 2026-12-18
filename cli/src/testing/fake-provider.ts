import type { Provider } from "../providers/base.js";
import type { SkillFile, SkillInfo } from "../types.js";

export interface FakeSkill {
  info: SkillInfo;
  files: SkillFile[];
}

/** An in-memory provider. `fetched` records each fetch, so a test can prove a provider was never asked. */
export function fakeProvider(name: string, skills: Record<string, FakeSkill>): Provider & { fetched: string[] } {
  const fetched: string[] = [];
  const provider = {
    name,
    displayName: name,
    fetched,
    clearCache: () => {},
    list: () => Promise.resolve(Object.values(skills).map((s) => s.info)),
    info: (n: string) => Promise.resolve(skills[n]?.info ?? null),
    fetch: (n: string) => {
      fetched.push(n);
      const s = skills[n];
      return s ? Promise.resolve(s.files) : Promise.reject(new Error(`not found: ${n}`));
    },
    search: () => Promise.resolve([]),
  };
  return provider;
}

/** A one-file skill whose SKILL.md body is `body`. */
export function fakeSkill(name: string, version: string, body = "Body", extra: Partial<SkillInfo> = {}): FakeSkill {
  return {
    info: { name, version, description: `${name} skill`, source: "arcana", ...extra },
    files: [{ path: "SKILL.md", content: `---\nname: ${name}\ndescription: ${name} skill\n---\n${body}\n` }],
  };
}
