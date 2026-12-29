import console from 'node:console';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, copyFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const expected = [
  'package.json',
  'CHANGELOG.md',
  'README.md',
  'LICENSE',
  'config.schema.json',
  'examples/four-rooms.platform.json',
  'assets/icon.png',
  'dist/index.js',
  'dist/config.js',
  'dist/coordinator.js',
  'dist/platform.js',
  'dist/homekit-services.js',
  'dist/settings.js',
  'dist/system-clock.js',
].map((path) => 'package/' + path);

const dir = mkdtempSync(join(tmpdir(), 'room-light-guard-pack-'));
try {
  execFileSync('npm', ['pack', '--pack-destination', dir], { stdio: 'inherit' });
  const files = readdirSync(dir).filter((file) => file.endsWith('.tgz'));
  if (files.length !== 1) throw new Error('Expected exactly one package archive.');
  const archive = join(dir, files[0]);
  const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n');
  const missing = expected.filter((name) => !entries.includes(name));
  const extra = entries.filter((name) => !expected.includes(name));
  if (missing.length || extra.length || entries.length !== expected.length) {
    throw new Error(
      'Invalid archive. Missing files: ' +
        missing.join(', ') +
        '. Unexpected files: ' +
        extra.join(', '),
    );
  }
  for (const entry of entries) {
    const data = execFileSync('tar', ['-xOzf', archive, entry]);
    if (!data.length) throw new Error('Empty file ' + entry);
    if (entry.endsWith('.png')) continue;
    const body = data.toString('utf8');
    if (
      /(?:\/(?:Users|home)\/[^/\s]+\/|[a-z]:[\\/]+Users[\\/]+|_authToken\s*=|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(
        body,
      )
    ) {
      throw new Error('Private content in ' + entry);
    }
    if (entry === 'package/package.json') {
      const pkg = JSON.parse(body);
      const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
      if (
        pkg.name !== 'homebridge-room-light-guard' ||
        pkg.version !== manifest.version ||
        pkg.main !== 'dist/index.js'
      ) {
        throw new Error('Wrong plugin, version or entry point.');
      }
    }
  }
  // Release jobs publish the very archive inspected above.
  if (process.argv[2]) copyFileSync(archive, process.argv[2]);
  console.log('Verified ' + entries.length + ' files in ' + files[0]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
