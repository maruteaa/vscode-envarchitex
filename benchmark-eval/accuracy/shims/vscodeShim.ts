import * as path from 'node:path';

export class Position {
  constructor(
    public readonly line: number,
    public readonly character: number
  ) {}

  translate(lineDelta = 0, characterDelta = 0): Position {
    return new Position(this.line + lineDelta, this.character + characterDelta);
  }

  with(line?: number, character?: number): Position {
    return new Position(line ?? this.line, character ?? this.character);
  }

  isEqual(other: Position): boolean {
    return this.line === other.line && this.character === other.character;
  }
}

export class Range {
  public readonly start: Position;
  public readonly end: Position;

  constructor(start: Position, end: Position);
  constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
  constructor(
    startOrLine: Position | number,
    endOrChar: Position | number,
    endLine?: number,
    endCharacter?: number
  ) {
    if (typeof startOrLine === 'number') {
      this.start = new Position(startOrLine, endOrChar as number);
      this.end = new Position(endLine ?? 0, endCharacter ?? 0);
    } else {
      this.start = startOrLine;
      this.end = endOrChar as Position;
    }
  }

  get isEmpty(): boolean {
    return this.start.isEqual(this.end);
  }

  get isSingleLine(): boolean {
    return this.start.line === this.end.line;
  }
}

export class Uri {
  readonly scheme: string;
  readonly authority: string;
  readonly path: string;
  readonly query: string;
  readonly fragment: string;
  readonly fsPath: string;

  private constructor(
    scheme: string,
    authority: string,
    uriPath: string,
    query = '',
    fragment = '',
    fsPath?: string
  ) {
    this.scheme = scheme;
    this.authority = authority;
    this.path = uriPath;
    this.query = query;
    this.fragment = fragment;
    this.fsPath = fsPath ?? uriPath;
  }

  static file(fsPath: string): Uri {
    const resolved = path.resolve(fsPath);
    const norm = resolved.replace(/\\/g, '/');
    const uriPath = norm.startsWith('/') ? norm : `/${norm}`;
    return new Uri('file', '', uriPath, '', '', resolved);
  }

  static parse(value: string): Uri {
    if (value.startsWith('file://')) {
      let rest = value.slice('file://'.length);
      if (/^\/[A-Za-z]:/.test(rest)) {
        const fsP = rest.slice(1).replace(/\//g, path.sep);
        return new Uri('file', '', rest, '', '', fsP);
      }
      if (!rest.startsWith('/')) {
        rest = '/' + rest;
      }
      return new Uri('file', '', rest, '', '', rest);
    }
    return Uri.file(value);
  }

  toString(): string {
    return `${this.scheme}://${this.authority}${this.path}`;
  }
}

export class Disposable {
  constructor(private readonly callOnDispose: () => void) {}

  static from(...disposables: { dispose(): unknown }[]): Disposable {
    return new Disposable(() => {
      for (const d of disposables) {
        d.dispose();
      }
    });
  }

  dispose(): void {
    this.callOnDispose();
  }
}

export interface OutputChannel {
  name: string;
  append(value: string): void;
  appendLine(value: string): void;
  clear(): void;
  show(preserveFocus?: boolean): void;
  hide(): void;
  dispose(): void;
}

export function createNoopOutputChannel(name = 'EnvArchitex-Eval'): OutputChannel {
  return {
    name,
    append() {},
    appendLine() {},
    clear() {},
    show() {},
    hide() {},
    dispose() {}
  };
}

export const window = {
  createOutputChannel(name: string): OutputChannel {
    return createNoopOutputChannel(name);
  },
  showWarningMessage(_message: string, ..._items: string[]): Promise<string | undefined> {
    return Promise.resolve(undefined);
  },
  showInformationMessage(_message: string, ..._items: string[]): Promise<string | undefined> {
    return Promise.resolve(undefined);
  },
  showErrorMessage(_message: string, ..._items: string[]): Promise<string | undefined> {
    return Promise.resolve(undefined);
  }
};
