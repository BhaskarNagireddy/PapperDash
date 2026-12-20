import { connect } from 'node:net';

/**
 * Malware scanning port. 'unavailable' is distinct from 'infected': the document stays in processing and
 * the outbox retries, so a scanner outage delays uploads instead of either accepting them unscanned
 * (fail-open) or rejecting clean files as malware.
 */
export type ScanResult = 'clean' | 'infected' | 'unavailable';

export abstract class MalwareScanner {
  abstract scan(file: Buffer): Promise<ScanResult>;
}

/**
 * Does not scan. Wired only when configuration explicitly selects it, which loadConfig allows only in
 * development/test; production refuses to start with it.
 */
export class PassThroughScanner extends MalwareScanner {
  async scan(_file: Buffer): Promise<ScanResult> {
    return 'clean';
  }
}

const CHUNK_BYTES = 64 * 1024;

/**
 * ClamAV adapter: streams the file to a clamd daemon over TCP using the INSTREAM protocol.
 * Any connection error, timeout or unrecognised reply is 'unavailable' (fail-closed), never 'clean'.
 * File contents and signature names are never logged.
 */
export class ClamAvScanner extends MalwareScanner {
  constructor(
    private readonly host: string,
    private readonly port = 3310,
    private readonly timeoutMs = 30_000,
  ) {
    super();
  }

  scan(file: Buffer): Promise<ScanResult> {
    return new Promise((resolve) => {
      const socket = connect({ host: this.host, port: this.port });
      const reply: Buffer[] = [];
      let settled = false;
      const done = (result: ScanResult) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(result);
      };
      socket.setTimeout(this.timeoutMs, () => done('unavailable'));
      socket.on('error', () => done('unavailable'));
      socket.on('data', (chunk: Buffer) => reply.push(chunk));
      socket.on('end', () => {
        const text = Buffer.concat(reply).toString('utf8');
        if (/\bOK\b/.test(text)) done('clean');
        else if (/\bFOUND\b/.test(text)) done('infected');
        else done('unavailable');
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let at = 0; at < file.length; at += CHUNK_BYTES) {
          const chunk = file.subarray(at, at + CHUNK_BYTES);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.length);
          socket.write(size);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4)); // zero-length chunk ends the stream
      });
    });
  }
}
