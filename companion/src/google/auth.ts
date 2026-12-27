import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface TokenProvider {
  getAccessToken(forceRefresh?: boolean): Promise<string>;
}

const TOKEN_TTL_MS = 45 * 60_000;

export function createGcloudAdcProvider(): TokenProvider {
  let cached: string | null = null;
  let fetchedAt = 0;

  return {
    async getAccessToken(forceRefresh = false): Promise<string> {
      const now = Date.now();
      if (!forceRefresh && cached && now - fetchedAt < TOKEN_TTL_MS) {
        return cached;
      }
      try {
        const { stdout } = await execFileAsync(
          'gcloud',
          ['auth', 'application-default', 'print-access-token'],
          { encoding: 'utf8', timeout: 15_000 },
        );
        const token = stdout.trim();
        if (!token) throw new Error('gcloud returned an empty access token');
        cached = token;
        fetchedAt = now;
        return token;
      } catch (err) {
        throw new Error(
          'Google ADC token unavailable. Run: gcloud auth login --update-adc --enable-gdrive-access',
          { cause: err },
        );
      }
    },
  };
}
