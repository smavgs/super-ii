import release from '../content/sii-motor/release.json';
import benchmarks from '../content/sii-motor/benchmarks.json';
import connectors from '../content/sii-motor/connectors.json';

export const MOTOR_ORIGIN = 'https://superii.site';
export const MOTOR_NAME = 'Sii Motor ⚙️';
export const MOTOR_PUBLIC_KEY = release.publicKeyBase64;
export const motorConnectors = connectors.harnesses;
export const motorRelease = release;
export const motorBenchmarkFeed = benchmarks;
export const motorModelId = 'superii-lfm3-1.7b';
export const motorModelPath = '/models/smavgs/lfm3-1.7b-sii-motor';
export const motorModelSummary = 'Liquid AI LFM3 1.7B packaged for local Sii Motor on Apple Silicon.';
export const motorHarnessIds = motorConnectors.map((item) => item.id);
export const motorShaPattern = /^[a-f0-9]{64}$/;
export const motorVersionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export const motorArtifactPattern = /^[a-z0-9][a-z0-9._-]{0,150}\.tar\.gz$/;
export const motorSourcePattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/;

export function motorVersionScore(value: string) {
  return motorVersionPattern.test(value) ? value.split('.').reduce((score, part) => score * 10000 + Number(part), 0) : -1;
}

/** A standalone download never grants a model a compatible setup. */
export function standaloneMotorEngine<T extends {
  version: string; platform: string; downloadUrl: string; sha256: string; signatureBase64: string;
}>(artifacts: T[], platform = 'macos-arm64'): T | undefined {
  return artifacts.filter(engine => {
    if (engine.platform !== platform || !motorVersionPattern.test(engine.version)
      || !motorShaPattern.test(engine.sha256) || !/^[A-Za-z0-9+/]{86}==$/.test(engine.signatureBase64)) return false;
    const prefix = `/motor/download/${engine.version}/`;
    return engine.downloadUrl.startsWith(prefix) && motorArtifactPattern.test(engine.downloadUrl.slice(prefix.length));
  }).sort((a, b) => motorVersionScore(b.version) - motorVersionScore(a.version))[0];
}

export function selectMotorEngine<T extends { version: string; platform: string; supportedModelFamilies: string[] }>(
  engines: T[], model: { minMotorVersion: string; family: string; recommendedPlatforms: string[] }, platform = 'macos-arm64',
): T | undefined {
  if (motorVersionScore(model.minMotorVersion) < 0 || !model.recommendedPlatforms.includes(platform)) return undefined;
  return engines.filter(engine => engine.platform === platform
    && motorVersionScore(engine.version) >= motorVersionScore(model.minMotorVersion)
    && engine.supportedModelFamilies.includes(model.family))
    .sort((a, b) => motorVersionScore(b.version) - motorVersionScore(a.version))[0];
}

export type MotorArtifact = {
  version: string;
  artifact: string;
  kind: 'engine' | 'model';
  platform: string;
  sha256: string;
  signatureBase64: string;
  sizeBytes: number;
  downloadUrl: string;
};

export function declaredMotorArtifacts(): MotorArtifact[] {
  return [
    ...release.artifacts.map((entry) => ({
      version: entry.version, artifact: entry.downloadUrl.split('/').at(-1)!,
      kind: 'engine' as const, platform: entry.platform, sha256: entry.sha256,
      signatureBase64: entry.signatureBase64, sizeBytes: entry.sizeBytes, downloadUrl: entry.downloadUrl,
    })),
    ...Object.values(release.modelAutoSelect).map((entry) => ({
      version: entry.packageUrl.split('/')[3], artifact: entry.packageUrl.split('/').at(-1)!,
      kind: 'model' as const, platform: 'macos-arm64', sha256: entry.packageSha256,
      signatureBase64: entry.packageSignatureBase64, sizeBytes: entry.packageSizeBytes, downloadUrl: entry.packageUrl,
    })),
  ];
}

export async function verifyMotorSignature(sha256: string, signature: string): Promise<boolean> {
  if (!motorShaPattern.test(sha256) || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return false;
  try {
    const bytes = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
    const key = await crypto.subtle.importKey('spki', bytes(MOTOR_PUBLIC_KEY), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, bytes(signature), new TextEncoder().encode(sha256));
  } catch { return false; }
}

export function motorInstallCommand(modelId: string, harness: string, dryRun = true): string {
  if (!/^[a-z0-9][a-z0-9.-]{0,95}$/.test(modelId) || !motorHarnessIds.includes(harness)) {
    throw new Error('Invalid Sii Motor setup selection');
  }
  return `curl -fsSL ${MOTOR_ORIGIN}/motor/install.sh | sh -s -- --model ${modelId} --harness ${harness}${dryRun ? ' --dry-run' : ''}`;
}

export function motorSetupPrompt(modelId: string, harness: string): string {
  return [
    `Set up ${MOTOR_NAME} for ${harness} on this computer using the public Super ii release.`,
    `Read ${MOTOR_ORIGIN}/motor/manifest.json and ${MOTOR_ORIGIN}/motor/install.sh first.`,
    'Confirm this is a compatible Apple Silicon Mac. Keep inference on 127.0.0.1. Do not send local files or prompts to Super ii.',
    'Run the preview first:', motorInstallCommand(modelId, harness, true),
    'Review the selected release, package, prerequisites and exact configuration changes with the user before installing.',
    'Require both SHA-256 and Ed25519 verification against the installer’s pinned public key. Stop on missing artifacts, signature failures or unsupported platforms.',
    'Back up existing configuration. Preserve existing providers and credentials. Do not disable macOS security controls.',
    'After approval, run:', motorInstallCommand(modelId, harness, false),
    'Follow the reported connection method; manual configuration is not automatic installation. Verify /health and the selected model locally, then test one short response through the selected tool.',
  ].join('\n\n');
}

export function publicMotorBenchmarks(modelId?: string | null, hardwareId?: string | null) {
  if ((modelId && modelId !== benchmarks.model.publicId) || (hardwareId && hardwareId !== benchmarks.hardware.id)) return null;
  return {
    ...benchmarks,
    verification: {
      source: 'publisher-supplied measurements', independentlyReproducedByWebsite: false,
      scope: 'The stated model, hardware, tool versions and workloads only. Decode speed, time to first token and end-to-end wall time are separate measurements.',
      universalSpeedupClaim: false,
    },
  };
}

export type MotorRange = { offset: number; length: number };
export function parseMotorRange(header: string | null, size: number): MotorRange | null | 'invalid' {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return 'invalid';
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return 'invalid';
  if (first === null) {
    if (last === null || last <= 0) return 'invalid';
    const length = Math.min(last, size);
    return { offset: size - length, length };
  }
  if (first >= size || (last !== null && last < first)) return 'invalid';
  return { offset: first, length: Math.min(last ?? size - 1, size - 1) - first + 1 };
}
