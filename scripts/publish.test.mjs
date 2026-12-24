import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { readApkMetadata } from './publish.mjs';

const fingerprint = 'ed'.repeat(32);
const verified = `Signer #1 certificate SHA-256 digest: ${fingerprint}\n`;
const badging = `package: name='app.payload.fixture' versionCode='13' versionName='2.4' platformBuildVersionName='16' platformBuildVersionCode='36'\nsdkVersion:'26'\n`;

// Captured from the same signed APK with verify --print-certs (36 and 37
// also use --verbose). Only the subject and digest values are anonymized.
for (const version of [35, 36, 37]) {
  test(`reads the signing certificate from Android Build Tools ${version}.0.0`, async () => {
    const output = await readFile(new URL(`./fixtures/apksigner-${version}.txt`, import.meta.url), 'utf8');
    for (const newline of ['\n', '\r\n']) {
      const verification = output.replace(/\r?\n/g, newline);
      assert.equal(readApkMetadata(badging, '', verification, fingerprint).certificateSha256, fingerprint);
      assert.throws(() => readApkMetadata(badging, '', verification, 'ab'.repeat(32)), /does not match/);
    }
  });
}

const certificate = (label, digest = fingerprint) => `${label} certificate SHA-256 digest: ${digest}\n`;
const parse = output => readApkMetadata(badging, '', output, fingerprint).certificateSha256;
const range = '(minSdkVersion=33, maxSdkVersion=2147483647)';

test('recognizes single scheme and SDK-targeted signers', () => {
  for (const label of [
    'Signer:', 'V1 Signer:', 'V2 Signer:', 'V3.0 Signer:', 'V3.1 Signer:',
    `Signer ${range}`, `V3.1 Signer: ${range}`,
    'V3.0 Signer: (minSdkVersion=28, maxSdkVersion=32)',
    'Signer (minSdkVersion=33 (dev release=true), maxSdkVersion=2147483647)',
  ]) {
    assert.equal(parse(certificate(label, fingerprint.toUpperCase())), fingerprint, label);
  }
});

test('source stamps, public keys and warnings cannot supply the APK signing certificate', () => {
  for (const other of [
    certificate('Source Stamp Signer'), certificate('Source Stamp Signer:'),
    `V3.0 Signer: public key SHA-256 digest: ${fingerprint}\n`,
    `WARNING: ${verified}`,
  ]) {
    assert.throws(() => parse(other), /Missing APK signing certificate/);
    assert.equal(parse(verified + other), fingerprint);
    assert.throws(() => parse(certificate('V2 Signer:', 'a'.repeat(64)) + other), /does not match/);
  }
});

test('rejects missing, malformed and unknown signing identities', () => {
  assert.throws(() => readApkMetadata(badging, '', verified), /expected certificate/);
  for (const output of [
    '', 'Verifies\n', 'Signer #1 certificate DN: CN=Test', certificate('Unknown Signer:'),
    certificate('Signer #2'), certificate('V2 Signer #1:'), certificate('Signer #1', ''),
    certificate('Signer #1', fingerprint.slice(1)), certificate('V3.0 Signer:', 'z'.repeat(64)),
    certificate('V3.0 Signer:', fingerprint + '0'), certificate('Signer #1', fingerprint + ' trailing'),
    verified + certificate('Signer #1', 'malformed'),
  ]) {
    assert.throws(() => parse(output), /Cannot parse apksigner output/, output);
  }
});

test('rejects multiple or ambiguous signers even if one or both match the registered key', () => {
  const second = 'ab'.repeat(32);
  for (const output of [
    'Number of signers: 2\n' + verified, verified + verified, verified + certificate('Signer #2'),
    verified + 'Signer #2 certificate\tDN: CN=Other\n', verified + certificate('Unknown Signer:', second),
    verified + certificate('V3.0 Signer:'), certificate('V2 Signer:') + certificate('V3.0 Signer:', second),
    certificate(`V3.1 Signer: ${range}`) + certificate('V3.0 Signer: (minSdkVersion=28, maxSdkVersion=32)', second),
    'Number of signers: 1\n' + certificate(`Signer ${range}`) + certificate('Signer (minSdkVersion=28, maxSdkVersion=32)'),
    verified + certificate(`V3.2 Hybrid Classical Signer: ${range}`) + certificate(`V3.2 Hybrid PQC Signer: ${range}`, second),
  ]) {
    assert.throws(() => parse(output), /multiple or ambiguous/, output);
  }
});

test('extracts signed APK metadata including long version codes', () => {
  assert.deepEqual(readApkMetadata(badging, '', verified, fingerprint.toUpperCase().match(/../g).join(':')), {
    packageId: 'app.payload.fixture', versionCode: 13, versionName: '2.4', minSdk: 26, certificateSha256: fingerprint,
  });
  assert.equal(readApkMetadata(badging, 'A: android:versionCodeMajor(0x01010576)=(type 0x10)0x1', verified, fingerprint).versionCode, 2 ** 32 + 13);
});

test('rejects a changed certificate, a debug APK, and split APKs', () => {
  assert.throws(() => readApkMetadata(badging, '', verified, 'a'.repeat(64)), /does not match/);
  assert.throws(() => readApkMetadata(badging + 'application-debuggable\n', '', verified, fingerprint), /release APK/);
  assert.throws(() => readApkMetadata(badging, '  A: split="config.en"', verified, fingerprint), /standalone/);
  assert.throws(() => readApkMetadata(badging, '  A: android:isSplitRequired(0x01010591)=(type 0x12)0xffffffff', verified, fingerprint), /standalone/);
});
