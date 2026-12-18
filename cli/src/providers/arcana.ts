import { GitHubProvider } from "./github.js";
import { CLI_VERSION, OFFICIAL_REPO, SKILLS_REF_ENV } from "../constants.js";
import { CliError } from "../utils/errors.js";
import { HttpError } from "../utils/http.js";
import type { SkillFile, SkillInfo } from "../types.js";

/** The git ref the official skills are read from: ARCANA_SKILLS_REF when set, else the tag of this CLI version. */
export function officialSkillsRef(env: NodeJS.ProcessEnv = process.env, version: string = CLI_VERSION): string {
  const override = env[SKILLS_REF_ENV]?.trim();
  return override ? override : `v${version}`;
}

export class ArcanaProvider extends GitHubProvider {
  private readonly ref: string;

  constructor() {
    const ref = officialSkillsRef();
    super(OFFICIAL_REPO.owner, OFFICIAL_REPO.name, { name: "arcana", displayName: "Arcana (official)", branch: ref });
    this.ref = ref;
  }

  override list(): Promise<SkillInfo[]> {
    return this.atRef(() => super.list());
  }

  override fetch(skillName: string): Promise<SkillFile[]> {
    return this.atRef(() => super.fetch(skillName));
  }

  /** A 404 here means the ref does not exist (an unreleased CLI build or a mistyped override): say which. */
  private async atRef<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (err) {
      if (!(err instanceof HttpError) || err.statusCode !== 404) throw err;
      const repo = `${OFFICIAL_REPO.owner}/${OFFICIAL_REPO.name}`;
      const message = process.env[SKILLS_REF_ENV]?.trim()
        ? `${SKILLS_REF_ENV}=${this.ref} names a branch or tag that ${repo} does not have.`
        : `The official skills for this CLI are read from tag ${this.ref}, which ${repo} does not have. ` +
          `Install a released version, or set ${SKILLS_REF_ENV}=master to read the development branch.`;
      throw new CliError(message, "SKILLS_REF_NOT_FOUND", 1);
    }
  }
}
