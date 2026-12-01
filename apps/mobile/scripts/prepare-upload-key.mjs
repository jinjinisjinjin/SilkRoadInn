import { chmod, lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const mobile = fileURLToPath(new URL('../', import.meta.url));
const directory = path.join(mobile, 'android/private');
const properties = path.join(directory, 'upload-signing.properties');
const keystore = path.join(directory, 'silkroadinn-upload.p12');
const certificate = path.join(directory, 'upload-certificate.pem');
const information = path.join(directory, 'upload-key-info.json');
const alias = 'silkroadinn-upload';
const passwordFile = path.join(directory, '.keytool-password');
const javaHome = process.env.JAVA_HOME || '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
const keytool = path.join(javaHome, 'bin/keytool');
if (!existsSync(keytool)) throw Error('JDK keytool not found; set JAVA_HOME.');
if (existsSync(directory) && (await lstat(directory)).isSymbolicLink()) throw Error('Refusing a symbolic-link signing directory.');
await mkdir(directory, { recursive: true, mode: 0o700 });
if (existsSync(properties)) {
  if ((await lstat(properties)).isSymbolicLink() || !existsSync(keystore) || !existsSync(certificate) || !existsSync(information)) {
    throw Error('Existing signing files need review; nothing was replaced.');
  }
  console.log('Existing upload signing retained. Private files were not printed or regenerated.');
  process.exit(0);
}
for (const file of [keystore, certificate, information, passwordFile]) {
  if (existsSync(file)) throw Error('Partial signing files already exist; refusing to overwrite them.');
}
const password = randomBytes(32).toString('base64url');
await writeFile(passwordFile, password + '\n', { flag: 'wx', mode: 0o600 });
function run(args) {
  const result = spawnSync(keytool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error || result.status !== 0) throw Error('Upload key operation failed; local private files were retained for recovery.');
}
try {
  run(['-genkeypair', '-storetype', 'PKCS12', '-keystore', keystore, '-alias', alias,
    '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=SilkRoadInn Upload',
    '-storepass:file', passwordFile, '-keypass:file', passwordFile, '-noprompt']);
  await chmod(keystore, 0o600);
  run(['-exportcert', '-rfc', '-keystore', keystore, '-alias', alias, '-storepass:file', passwordFile, '-file', certificate]);
  const escaped = value => value.replaceAll('\\', '\\\\');
  await writeFile(properties, `storeFile=${escaped(keystore)}\nstorePassword=${password}\nkeyAlias=${alias}\nkeyPassword=${password}\n`,
    { flag: 'wx', mode: 0o600 });
  const pem = await readFile(certificate, 'utf8');
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  await writeFile(information, JSON.stringify({ alias, algorithm: 'RSA-3072', type: 'Google Play upload key',
    certificateSha256: createHash('sha256').update(der).digest('hex'), createdAt: new Date().toISOString(),
    registeredWithGooglePlay: false, privateFiles: 'Keep the keystore and upload-signing.properties together in a secure backup.' }, null, 2) + '\n',
    { flag: 'wx', mode: 0o600 });
  await chmod(directory, 0o700);
  await unlink(passwordFile);
  console.log('Local upload signing created. No credentials were printed; no app or certificate was uploaded.');
} catch (cause) {
  // A generated private key is never replaced automatically after a failure.
  // Leave the password file with mode 0600 so it can be recovered safely.
  throw cause;
}
