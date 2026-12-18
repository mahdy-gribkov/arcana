export class CliError extends Error {
  constructor(
    message: string,
    public readonly code: string = "CLI_ERROR",
    public readonly exitCode: number = 1,
    /** The next step, printed as the `hint:` line under the error. */
    public readonly hint?: string,
  ) {
    super(message);
    this.name = "CliError";
  }
}
