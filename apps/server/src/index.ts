import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config, ensureDataDir, lanUrls } from './config';
import { createApp, logger } from './app';

const execFileAsync = promisify(execFile);

async function readGitVersion(): Promise<string> {
  try {
    const { stdout } = await execFileAsync(config.gitPath, ['--version'], { timeout: 10_000 });
    return stdout.trim().replace(/^git version\s+/i, '');
  } catch {
    logger.warn({ gitPath: config.gitPath }, 'git executable not found');
    return 'not-found';
  }
}

async function main(): Promise<void> {
  ensureDataDir();
  const gitVersion = await readGitVersion();
  const app = createApp({ gitVersion });
  const auth: 'token' | 'open' = config.accessToken ? 'token' : 'open';
  // Every non-loopback IPv4 address a device on the LAN could use to reach us.
  const lan = lanUrls(config.port);

  // Express 5 also passes listen() callbacks to the server's 'error' event, so
  // the startup log is wired to an explicit 'listening' listener instead: a bind
  // failure must not claim the server started.
  const server = app.listen(config.port, config.host);

  server.on('listening', () => {
    logger.info(
      {
        host: config.host,
        port: config.port,
        url: `http://${config.host}:${config.port}`,
        networkMode: config.networkMode,
        lanUrls: lan,
        auth,
        dataDir: config.dataDir,
        webDist: config.webDist,
        gitVersion,
      },
      'GitDeck server listening',
    );

    if (config.networkMode && auth === 'open') {
      logger.warn(
        { host: config.host, port: config.port, lanUrls: lan },
        'Network mode is enabled without an access token: anyone who can reach this port can run arbitrary ' +
          'git commands (including destructive ones). Set GITDECK_TOKEN to require a Bearer token for /api.',
      );
    }
  });

  // Readable startup failures instead of an unhandled 'error' event.
  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      logger.error(
        { host: config.host, port: config.port },
        `Cannot start GitDeck: ${config.host}:${config.port} is already in use. ` +
          'Stop the process using that port or set PORT to a free one.',
      );
    } else if (error.code === 'EACCES') {
      logger.error(
        { host: config.host, port: config.port },
        `Cannot start GitDeck: permission denied while binding ${config.host}:${config.port}. ` +
          'Ports below 1024 usually require elevated privileges.',
      );
    } else {
      logger.error({ err: error, host: config.host, port: config.port }, 'Cannot start GitDeck server');
    }
    process.exit(1);
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main();
