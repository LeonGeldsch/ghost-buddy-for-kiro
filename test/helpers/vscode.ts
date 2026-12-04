// A stand-in for the "vscode" module, so the extension runs under Node.
// test/helpers/register-vscode.ts makes `import "vscode"` and `require("vscode")`
// resolve to this file. Tests import `fake` to set it up and to read what the
// extension did.

type Listener<T> = (event: T) => void;
type Command = (...args: unknown[]) => unknown;

const disposable = { dispose() {} };

export const fake = {
  commands: new Map<string, Command>(),
  /** The registered webview view provider. */
  provider: null as any,
  errors: [] as string[],
  /** Information messages: [message, options]. */
  infos: [] as [string, unknown][],
  quickPickItems: null as any[] | null,
  /** Values set with the "setContext" command, by key. */
  context: new Map<string, unknown>(),
  /** Answers the next quick pick; returns the picked item or undefined. */
  pick: (_items: any[]): any => undefined,
  /** Open workspace folders: file paths, or { scheme, fsPath } for other schemes.
   *  null means no folder is open, which VS Code reports as undefined. */
  folders: [] as (string | { scheme: string; fsPath: string })[] | null,
  /** The ghostBuddy.minPoseSeconds setting; undefined uses the default. */
  minPoseSeconds: undefined as number | undefined,
  configListeners: [] as Listener<{
    affectsConfiguration(s: string): boolean;
  }>[],
  folderListeners: [] as Listener<unknown>[],
};

export const window = {
  registerWebviewViewProvider(_id: string, provider: unknown) {
    fake.provider = provider;
    return disposable;
  },
  async showQuickPick(items: any[]) {
    fake.quickPickItems = items;
    return fake.pick(items);
  },
  showErrorMessage(message: string) {
    fake.errors.push(message);
  },
  async showInformationMessage(message: string, options?: unknown) {
    fake.infos.push([message, options]);
    return undefined;
  },
};

export const commands = {
  registerCommand(id: string, fn: Command) {
    fake.commands.set(id, fn);
    return disposable;
  },
  async executeCommand(id: string, ...args: unknown[]) {
    if (id === "setContext") fake.context.set(args[0] as string, args[1]);
  },
};

export const workspace = {
  get workspaceFolders() {
    return fake.folders?.map((f) => ({
      uri: typeof f === "string" ? { scheme: "file", fsPath: f } : f,
    }));
  },
  getConfiguration() {
    return {
      get: (key: string, fallback: unknown) =>
        key === "minPoseSeconds" && fake.minPoseSeconds !== undefined
          ? fake.minPoseSeconds
          : fallback,
    };
  },
  onDidChangeConfiguration(listener: (typeof fake.configListeners)[number]) {
    fake.configListeners.push(listener);
    return disposable;
  },
  onDidChangeWorkspaceFolders(listener: Listener<unknown>) {
    fake.folderListeners.push(listener);
    return disposable;
  },
};

export const QuickPickItemKind = { Separator: -1 };

export const Disposable = {
  from: (...items: { dispose(): void }[]) => ({
    dispose: () => items.forEach((d) => d.dispose()),
  }),
};
