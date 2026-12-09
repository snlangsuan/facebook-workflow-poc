type TTree = Record<string, unknown>

interface IFakeSnapshot {
  val: () => unknown
}

interface IFakeRef {
  set: (value: unknown) => Promise<void>
  remove: () => Promise<void>
  once: (event: 'value') => Promise<IFakeSnapshot>
}

function splitPath(path: string): string[] {
  return path.split('/').filter(Boolean)
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

export function createFakeRtdb(): { ref: (path: string) => IFakeRef; reset: () => void; dump: () => TTree } {
  let root: TTree = {}

  function read(path: string): unknown {
    let node: unknown = root
    for (const key of splitPath(path)) {
      if (!node || typeof node !== 'object') {
        return null
      }
      node = (node as TTree)[key]
    }
    return node === undefined ? null : clone(node)
  }

  function write(path: string, value: unknown): void {
    const keys = splitPath(path)
    const last = keys.pop()
    if (!last) {
      root = (value as TTree) ?? {}
      return
    }
    let node: TTree = root
    for (const key of keys) {
      const next = node[key]
      if (!next || typeof next !== 'object') {
        node[key] = {}
      }
      node = node[key] as TTree
    }
    if (value === null || value === undefined) {
      delete node[last]
    } else {
      node[last] = clone(value)
    }
  }

  return {
    ref: (path: string): IFakeRef => ({
      set: async (value: unknown): Promise<void> => write(path, value),
      remove: async (): Promise<void> => write(path, null),
      once: async (): Promise<IFakeSnapshot> => {
        const value = read(path)
        return { val: (): unknown => value }
      },
    }),
    reset: (): void => {
      root = {}
    },
    dump: (): TTree => clone(root),
  }
}
