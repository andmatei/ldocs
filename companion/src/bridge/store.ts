import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AgentIdentity, OpenDocRecord, StagedProposal } from '../core/types.js';

export interface InstallRecord {
  schemaVersion: 1;
  secret: string;
  port: number;
}

export type UpsertIdentityInput = Omit<AgentIdentity, 'id' | 'kind'> & { id?: string | undefined };
export type NewProposalInput = Omit<StagedProposal, 'id' | 'status' | 'createdAt'>;
export type ProposalPatch = Partial<
  Pick<
    StagedProposal,
    | 'kind'
    | 'quote'
    | 'body'
    | 'replace'
    | 'status'
    | 'postedAt'
    | 'anchorStatus'
    | 'overlapsOpaque'
    | 'error'
    | 'remoteIds'
  >
>;

export function defaultDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env['LDOCS_COMPANION_DATA']) return env['LDOCS_COMPANION_DATA'];
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'ldocs-companion');
  }
  return join(env['XDG_DATA_HOME'] ?? join(homedir(), '.local', 'share'), 'ldocs-companion');
}

function assertSafeDocId(docId: string): string {
  if (!/^[\w-]{1,128}$/.test(docId)) {
    throw new Error(`Invalid documentId for storage path: ${docId}`);
  }
  return docId;
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, path);
}

async function readJsonOptional<T>(path: string): Promise<T | null> {
  try {
    const raw = await readFile(path, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

const DEFAULT_IDENTITIES: AgentIdentity[] = [
  {
    id: 'default-opencode',
    handle: 'opencode',
    displayName: 'OpenCode Assistant',
    kind: 'local',
    harness: 'opencode',
    mode: 'suggestion',
    tags: ['writing', 'review'],
  },
];

export class CompanionStore {
  readonly dataDir: string;
  private readonly fileLocks = new Map<string, Promise<unknown>>();

  private constructor(dataDir: string) {
    this.dataDir = dataDir;
  }

  private async withFileLock<T>(path: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.fileLocks.get(path) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((r) => {
      release = r;
    });
    const chained = prev.then(() => next);
    this.fileLocks.set(path, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.fileLocks.get(path) === chained) this.fileLocks.delete(path);
    }
  }

  static async open(dataDir: string = defaultDataDir()): Promise<CompanionStore> {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const store = new CompanionStore(dataDir);
    const existing = await readJsonOptional<{ schemaVersion: 1; identities: AgentIdentity[] }>(
      store.identitiesPath(),
    );
    if (!existing) {
      await writeJsonAtomic(store.identitiesPath(), {
        schemaVersion: 1,
        identities: DEFAULT_IDENTITIES,
      });
    }
    return store;
  }

  installPath(): string {
    return join(this.dataDir, 'install.json');
  }

  private identitiesPath(): string {
    return join(this.dataDir, 'identities.json');
  }

  private openDocsPath(): string {
    return join(this.dataDir, 'open-docs.json');
  }

  private proposalsPath(docId: string): string {
    return join(this.dataDir, 'documents', assertSafeDocId(docId), 'proposals.json');
  }

  async readInstall(): Promise<InstallRecord | null> {
    return readJsonOptional<InstallRecord>(this.installPath());
  }

  async ensureInstall(port: number): Promise<InstallRecord> {
    const path = this.installPath();
    return this.withFileLock(path, async () => {
      const existing = await readJsonOptional<InstallRecord>(path);
      const record: InstallRecord = {
        schemaVersion: 1,
        secret:
          existing?.secret && /^[0-9a-f]{64}$/.test(existing.secret)
            ? existing.secret
            : randomBytes(32).toString('hex'),
        port,
      };
      await writeJsonAtomic(path, record);
      return record;
    });
  }

  async listIdentities(): Promise<AgentIdentity[]> {
    const data = await readJsonOptional<{ schemaVersion: 1; identities: AgentIdentity[] }>(
      this.identitiesPath(),
    );
    return data?.identities ?? [];
  }

  async getIdentity(id: string): Promise<AgentIdentity | undefined> {
    return (await this.listIdentities()).find((i) => i.id === id);
  }

  async findIdentityByIdOrHandle(idOrHandle: string): Promise<AgentIdentity | undefined> {
    const cleaned = idOrHandle.replace(/^@+/, '').trim().toLowerCase();
    if (!cleaned) return undefined;
    return (await this.listIdentities()).find(
      (i) => i.id === idOrHandle || i.handle.toLowerCase() === cleaned,
    );
  }

  async upsertIdentity(input: UpsertIdentityInput): Promise<AgentIdentity> {
    const path = this.identitiesPath();
    return this.withFileLock(path, async () => {
      const handle = input.handle.replace(/^@+/, '').trim();
      if (!handle || !/^[a-zA-Z0-9._-]+$/.test(handle)) {
        throw new Error('Handle must contain only letters, numbers, dots, underscores, or hyphens');
      }
      const list = await this.listIdentities();
      const id = input.id?.trim() || randomUUID();
      const dup = list.find(
        (item) => item.id !== id && item.handle.toLowerCase() === handle.toLowerCase(),
      );
      if (dup) {
        throw new Error(`Identity handle "@${handle}" already exists`);
      }

      const record: AgentIdentity = {
        id,
        handle,
        displayName: input.displayName.trim() || handle,
        kind: 'local',
        harness: input.harness,
        command: input.command?.trim() || undefined,
        mode: input.mode,
        tags: input.tags.map((t) => t.trim()).filter(Boolean),
        systemPrompt: input.systemPrompt?.trim() || undefined,
        commentPrefix: Boolean(input.commentPrefix),
      };

      const next = list.some((i) => i.id === id)
        ? list.map((i) => (i.id === id ? record : i))
        : [...list, record];
      await writeJsonAtomic(path, { schemaVersion: 1, identities: next });
      return record;
    });
  }

  async deleteIdentity(id: string): Promise<boolean> {
    const path = this.identitiesPath();
    return this.withFileLock(path, async () => {
      const list = await this.listIdentities();
      const next = list.filter((i) => i.id !== id);
      if (next.length === list.length) return false;
      await writeJsonAtomic(path, { schemaVersion: 1, identities: next });
      return true;
    });
  }

  async listProposals(docId: string): Promise<StagedProposal[]> {
    const data = await readJsonOptional<{ schemaVersion: 1; proposals: StagedProposal[] }>(
      this.proposalsPath(docId),
    );
    return data?.proposals ?? [];
  }

  async addProposal(docId: string, input: NewProposalInput): Promise<StagedProposal> {
    const path = this.proposalsPath(docId);
    return this.withFileLock(path, async () => {
      const list = await this.listProposals(docId);
      const proposal: StagedProposal = {
        ...input,
        id: randomUUID(),
        documentId: docId,
        status: 'staged',
        createdAt: new Date().toISOString(),
      };
      await writeJsonAtomic(path, {
        schemaVersion: 1,
        proposals: [proposal, ...list],
      });
      return proposal;
    });
  }

  async updateProposal(
    docId: string,
    id: string,
    patch: ProposalPatch,
  ): Promise<StagedProposal | null> {
    const path = this.proposalsPath(docId);
    return this.withFileLock(path, async () => {
      const list = await this.listProposals(docId);
      let updated: StagedProposal | null = null;
      const next = list.map((item) => {
        if (item.id !== id) return item;
        updated = { ...item, ...patch };
        return updated;
      });
      if (!updated) return null;
      await writeJsonAtomic(path, { schemaVersion: 1, proposals: next });
      return updated;
    });
  }

  async deleteProposal(docId: string, id: string): Promise<boolean> {
    const path = this.proposalsPath(docId);
    return this.withFileLock(path, async () => {
      const list = await this.listProposals(docId);
      const next = list.filter((item) => item.id !== id);
      if (next.length === list.length) return false;
      await writeJsonAtomic(path, { schemaVersion: 1, proposals: next });
      return true;
    });
  }

  async setOpenDoc(record: OpenDocRecord): Promise<void> {
    const path = this.openDocsPath();
    return this.withFileLock(path, async () => {
      const list = await this.listOpenDocs();
      const next = [record, ...list.filter((d) => d.documentId !== record.documentId)].slice(0, 20);
      await writeJsonAtomic(path, { schemaVersion: 1, docs: next });
    });
  }

  async listOpenDocs(): Promise<OpenDocRecord[]> {
    const data = await readJsonOptional<{ schemaVersion: 1; docs: OpenDocRecord[] }>(
      this.openDocsPath(),
    );
    return data?.docs ?? [];
  }
}
