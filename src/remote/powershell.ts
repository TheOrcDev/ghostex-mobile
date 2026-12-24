import { utf8Text } from './inflate';
import { afterMarker, JSON_ANSWER } from './loginText';

/**
 * `value` as one PowerShell single-quoted literal. PowerShell also ends a single-quoted string at
 * the typographic quotes U+2018, U+2019, U+201A and U+201B, so every one of the five is doubled.
 *
 * CDXC:PlatformSupport 2026-10-25 SEE-ALSO: server/src/platform/shell.rs
 * `powershell_single_quoted_content` (gxserver) and apps/desktop/src/app/helpers/remote/windows.rs
 * (desktop) double the same five characters.
 */
export function powershellQuote(value: string): string {
  return `'${value.replace(/['\u2018\u2019\u201A\u201B]/g, (quote) => quote + quote)}'`;
}

export function powershellCommand(script: string, interactive = false): string {
  let bytes = '';
  for (let index = 0; index < script.length; index += 1) {
    const unit = script.charCodeAt(index);
    bytes += String.fromCharCode(unit & 255, unit >>> 8);
  }
  return `powershell.exe -NoLogo ${interactive ? '' : '-NoProfile -NonInteractive '}-EncodedCommand ${btoa(bytes)}`;
}

export const powershellPrelude =
  "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::InputEncoding=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $OutputEncoding=[Console]::OutputEncoding; ";

/**
 * A PowerShell expression for the bytes a command was sent as base64 on its stdin (`stdinBase64`).
 *
 * CDXC:RemoteMachines 2026-11-17 WHY:
 * Under Windows OpenSSH, PowerShell 5.1's `[Console]::In` and `[Console]::OpenStandardInput()` never return when the
 * stdin bytes reach the computer after the script started reading: the console host takes them, and the read waits
 * for good (8 of 8 runs with the input 1.5 s late, about 1 in 6 with it sent at once, measured against Windows 11
 * OpenSSH on 2026-11-17, issue #647). The phone writes stdin only once the command has started, so a slow link made
 * any Windows script or upload hang until its deadline. `$input` gets the bytes whenever they come, but reads them in
 * the console's OEM code page, which garbles non-ASCII text, so they travel as base64 (ASCII) and are decoded here.
 */
export const stdinBase64Bytes = "[Convert]::FromBase64String((@($input) -join ''))";

/** `text` as UTF-8 base64, for a script that reads it with `stdinBase64Bytes`. */
export function stdinBase64(text: string): string {
  let binary = '';
  const bytes = new TextEncoder().encode(text);
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export const windowsStorage = `
$gxData = Join-Path $env:LOCALAPPDATA 'Ghostex/Data'
$gxConfig = Join-Path $env:APPDATA 'Ghostex'
if ($env:GHOSTEX_HOME -and [IO.Path]::IsPathRooted($env:GHOSTEX_HOME)) {
  $gxData=$env:GHOSTEX_HOME
  $gxConfig=$env:GHOSTEX_HOME
}
`;

export const windowsEnvironmentProbe = `${powershellPrelude}${windowsStorage}
$settingsPath=Join-Path $gxConfig 'native-sidebar-settings.json'
$settings=$null
if (Test-Path -LiteralPath $settingsPath) { $settings=Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json }
$backend='powershell'
if ($settings.windowsTerminalBackend -eq 'wsl') { $backend='wsl' }
Write-Output ('__GHOSTEX_REMOTE_WINDOWS__' + (@{backend=$backend; distribution=$settings.windowsWslDistribution} | ConvertTo-Json -Compress))
`;

function windowsProcessStartInfo(programExpression: string, argv: string[], interactive: boolean): string {
  return String.raw`
$gxArgs=@(${argv.map(powershellQuote).join(',')})
$gxQuoted=@($gxArgs | ForEach-Object {
  if ($_ -match '^[A-Za-z0-9_./:=+-]+$') { return $_ }
  $value=[regex]::Replace($_, '(\\*)"', '$1$1\"')
  $value=[regex]::Replace($value, '(\\+)$', '$1$1')
  '"'+$value+'"'
})
$gxStart=[Diagnostics.ProcessStartInfo]::new()
$gxStart.FileName=${programExpression}
$gxStart.Arguments=$gxQuoted -join ' '
$gxStart.UseShellExecute=$false
$gxStart.CreateNoWindow=$${interactive ? 'false' : 'true'}`;
}

/**
 * CDXC:RemoteMachines 2026-09-14 WHY:
 * PowerShell 5.1 drops literal quotes when it marshals native argv. Construct
 * the Windows command line explicitly so JSON, empty values and Unicode
 * prompts survive unchanged, including when SSH uses cmd as its default shell.
 * Keep simple arguments unquoted: wsl.exe treats a quoted option name as the Linux command to run.
 */
export function windowsProcess(programExpression: string, argv: string[], interactive = false): string {
  return `${windowsProcessStartInfo(programExpression, argv, interactive)}
${
  interactive
    ? ''
    : String.raw`$gxStart.RedirectStandardOutput=$true
$gxStart.RedirectStandardError=$true
$gxStart.StandardOutputEncoding=[Text.UTF8Encoding]::new($false)
$gxStart.StandardErrorEncoding=[Text.UTF8Encoding]::new($false)`
}
$gxProcess=[Diagnostics.Process]::Start($gxStart)
${interactive ? '' : '$gxStdout=$gxProcess.StandardOutput.ReadToEndAsync(); $gxStderr=$gxProcess.StandardError.ReadToEndAsync()'}
$gxProcess.WaitForExit()
${interactive ? '' : '[Console]::Out.Write($gxStdout.Result); [Console]::Error.Write($gxStderr.Result)'}
exit $gxProcess.ExitCode
`;
}

export const WSL_PROBE_MARKER = '__GHOSTEX_WSL_PROBE__';

/**
 * Runs a Windows program and writes one ASCII JSON line (`<marker>{"exitCode":...,"stdout":"...","stderr":"..."}`)
 * carrying the raw base64-encoded stdout and stderr bytes.
 *
 * CDXC:RemoteMachines 2026-11-29 WHY:
 * `wsl.exe` writes its own failures to stdout in UTF-16LE (often localized, with or without a BOM). Reading its
 * redirected streams through `StandardOutputEncoding = UTF8` in PowerShell turns non-ASCII UTF-16LE bytes and the
 * BOM into U+FFFD before they leave Windows, and raw non-UTF-8 bytes over SSH cause iOS (`SSHConnection.swift`,
 * `String(data:encoding:.utf8) ?? ""`) to drop the entire output. Capturing `BaseStream` bytes as base64 keeps
 * every byte intact across PowerShell and SSH so JS can decode UTF-16LE or UTF-8 accurately (issue #720).
 */
export function windowsRawProcess(programExpression: string, argv: string[], marker: string): string {
  return `${windowsProcessStartInfo(programExpression, argv, false)}
$gxStart.RedirectStandardOutput=$true
$gxStart.RedirectStandardError=$true
$gxProcess=[Diagnostics.Process]::Start($gxStart)
$gxOut=[IO.MemoryStream]::new()
$gxErr=[IO.MemoryStream]::new()
$gxOutTask=$gxProcess.StandardOutput.BaseStream.CopyToAsync($gxOut)
$gxErrTask=$gxProcess.StandardError.BaseStream.CopyToAsync($gxErr)
$gxProcess.WaitForExit()
$gxOutTask.GetAwaiter().GetResult()
$gxErrTask.GetAwaiter().GetResult()
[Console]::Out.WriteLine(${powershellQuote(marker)} + (@{exitCode=$gxProcess.ExitCode; stdout=[Convert]::ToBase64String($gxOut.ToArray()); stderr=[Convert]::ToBase64String($gxErr.ToArray())} | ConvertTo-Json -Compress))
`;
}

/** Decodes a base64 string into raw bytes (Hermes-safe, without Buffer or TextDecoder). */
export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.trim();
  if (cleaned.length === 0) return new Uint8Array(0);
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function looksLikeUtf16Le(bytes: Uint8Array): boolean {
  if (bytes.length < 2) return false;
  const limit = bytes.length - (bytes.length % 2);
  let oddZeros = 0;
  let evenZeros = 0;
  for (let index = 0; index < limit; index += 2) {
    if (bytes[index] === 0) evenZeros += 1;
    if (bytes[index + 1] === 0) oddZeros += 1;
  }
  return oddZeros > 0 && oddZeros > evenZeros;
}

function decodeUtf16(bytes: Uint8Array, start: number, littleEndian: boolean): string {
  const parts: string[] = [];
  let chunk: number[] = [];
  const limit = bytes.length - ((bytes.length - start) % 2);
  for (let index = start; index < limit; index += 2) {
    const unit = littleEndian
      ? bytes[index]! | (bytes[index + 1]! << 8)
      : (bytes[index]! << 8) | bytes[index + 1]!;
    if (unit === 0 || unit === 0xfeff) continue;
    chunk.push(unit);
    if (chunk.length >= 8192) {
      parts.push(String.fromCharCode(...chunk));
      chunk = [];
    }
  }
  parts.push(String.fromCharCode(...chunk));
  return parts.join('');
}

/**
 * Decodes raw output bytes from a Windows executable such as `wsl.exe`: handles UTF-16LE (with or without
 * a BOM), UTF-16BE (with a BOM), and UTF-8 (with or without a BOM), stripping BOMs and NUL characters.
 */
export function decodeWindowsOutput(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return decodeUtf16(bytes, 2, true);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16(bytes, 2, false);
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return utf8Text(bytes, 3, bytes.length).replace(/[\u0000\uFEFF]/gu, '');
  }
  if (looksLikeUtf16Le(bytes)) {
    return decodeUtf16(bytes, 0, true);
  }
  return utf8Text(bytes, 0, bytes.length).replace(/[\u0000\uFEFF]/gu, '');
}

export type DecodedProcessResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

/**
 * Parses the `<marker>{exitCode,stdout,stderr}` line emitted by `windowsRawProcess`, decoding the
 * base64 stdout and stderr bytes through `decodeWindowsOutput`. Falls back to the outer PowerShell
 * result when the marker is missing (for example, when `wsl.exe` itself could not be started).
 */
export function parseRawProcessResult(
  raw: { exitCode: number; stdout: string; stderr: string },
  marker: string,
): DecodedProcessResult {
  const line = afterMarker(raw.stdout, marker, JSON_ANSWER);
  if (line !== null) {
    try {
      const payload = JSON.parse(line) as {
        exitCode?: unknown;
        stdout?: unknown;
        stderr?: unknown;
      };
      if (typeof payload.exitCode === 'number') {
        const stdout = typeof payload.stdout === 'string' ? decodeWindowsOutput(base64ToBytes(payload.stdout)) : '';
        const stderr = typeof payload.stderr === 'string' ? decodeWindowsOutput(base64ToBytes(payload.stderr)) : '';
        return { exitCode: payload.exitCode, stdout, stderr };
      }
    } catch {
      // Fall back to the outer PowerShell result below.
    }
  }
  return {
    exitCode: raw.exitCode === 0 ? 1 : raw.exitCode,
    stdout: raw.stdout.replace(/[\u0000\uFEFF]/gu, ''),
    stderr: readablePowerShellError(raw.stderr).replace(/[\u0000\uFEFF]/gu, ''),
  };
}

const MAX_WSL_ERROR_CHARS = 600;

/** Normalizes decoded `wsl.exe` output to plain, trimmed text suitable for display under the WSL hint. */
export function plainWslErrorText(text: string): string {
  return text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/gu, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFEFF]/gu, '')
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('__GHOSTEX_WSL__'))
    .join('\n')
    .trim();
}

/** Combines decoded `wsl.exe` stderr and stdout into one plain, trimmed error message (or empty string). */
export function wslProbeFailureDetail(stderr: string, stdout: string): string {
  const cleanStderr = plainWslErrorText(readablePowerShellError(stderr));
  const cleanStdout = plainWslErrorText(stdout);
  let combined = '';
  if (cleanStderr.length > 0 && cleanStdout.length > 0) {
    combined = cleanStderr === cleanStdout ? cleanStderr : `${cleanStderr}\n${cleanStdout}`;
  } else {
    combined = cleanStderr || cleanStdout;
  }
  if (combined.length <= MAX_WSL_ERROR_CHARS) return combined;
  return `${combined.slice(0, MAX_WSL_ERROR_CHARS - 3).trimEnd()}...`;
}

/**
 * CDXC:RemoteMachines 2026-10-14 WHY:
 * An SSH login does not see the app's PATH, so the per-user install's CLI (`%LOCALAPPDATA%\Ghostex\current\resources\native`) was invisible and Easy Connect failed with "Ghostex CLI not found". Read the app folder the desktop records on every gxserver start first (its CLI matches the running gxserver), then the managed package, then the per-user and machine-wide install folders, then PATH. The CLI install only writes `ghostex.cmd` shims to `~\.local\bin`, never an exe. The failure goes to stderr as plain text because a `throw` reaches the phone as CLIXML.
 * SEE-ALSO: apps/desktop/src/app/helpers/remote/windows.rs (`gpui_remote_windows_cli_setup`), packages/paths `windows_app_dir_file`.
 */
export function windowsCliScript(argv: string[], interactive = false): string {
  return `${powershellPrelude}${windowsStorage}
$gxCandidates=@()
$gxAppDirFile=Join-Path $gxData 'gxserver/windows-app-dir'
if (Test-Path -LiteralPath $gxAppDirFile -PathType Leaf) {
  $gxAppDir=[IO.File]::ReadAllText($gxAppDirFile).Trim()
  if ($gxAppDir) { $gxCandidates+=Join-Path $gxAppDir 'resources/native/ghostex.exe' }
}
$gxCandidates+=Join-Path $gxData 'gxserver/package/bin/ghostex.exe'
if ($env:LOCALAPPDATA) { $gxCandidates+=Join-Path $env:LOCALAPPDATA 'Ghostex/current/resources/native/ghostex.exe' }
foreach ($gxRoot in @($env:ProgramW6432, $env:ProgramFiles)) { if ($gxRoot) { $gxCandidates+=Join-Path $gxRoot 'Ghostex/resources/native/ghostex.exe' } }
$gxCommand=Get-Command ghostex.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($gxCommand) { $gxCandidates+= $gxCommand.Source }
$gxExe=$gxCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (!$gxExe) { [Console]::Error.WriteLine('Ghostex CLI not found. Install Ghostex on this Windows machine.'); exit 127 }
${windowsProcess('$gxExe', argv, interactive)}`;
}

/**
 * CDXC:RemoteMachines 2026-10-14 WHY:
 * Windows PowerShell 5.1 writes its error stream as CLIXML whenever stdin and stderr are redirected, which is every Easy Connect or SSH exec (`-OutputFormat Text` does not change it). Decode the `<S S="Error">` text and its `_xHHHH_` escapes, and drop the position and `+ CategoryInfo` lines, so the phone shows the message itself.
 */
export function readablePowerShellError(stderr: string): string {
  if (!stderr.includes('#< CLIXML')) return stderr;
  return stderr
    .replace(/#< CLIXML\s*(<Objs[\s\S]*?(?:<\/Objs>|$))?/gu, (_, objects: string | undefined) => {
      let text = '';
      for (const match of (objects ?? '').matchAll(/<S S="Error">([\s\S]*?)<\/S>/gu)) text += match[1] ?? '';
      const lines = text
        .replace(/&lt;/gu, '<')
        .replace(/&gt;/gu, '>')
        .replace(/&quot;/gu, '"')
        .replace(/&apos;/gu, "'")
        .replace(/&amp;/gu, '&')
        .replace(/_x([0-9A-Fa-f]{4})_/gu, (__, hex: string) => String.fromCharCode(parseInt(hex, 16)))
        .split(/\r?\n/u);
      // The line before the first `+ ` source excerpt is the localized "At line:… char:…".
      const excerpt = lines.findIndex((line) => line.startsWith('+ '));
      return `\n${(excerpt > 0 ? lines.slice(0, excerpt - 1) : lines).join('\n').trim()}\n`;
    })
    .trim();
}

/** Decode only the literal argv grammar emitted by the existing CLI builders. */
export function cliArguments(command: string): string[] {
  const words: string[] = [];
  let word = '';
  let started = false;
  let quote: "'" | '"' | null = null;
  for (const character of command) {
    if (quote !== null) {
      if (character === quote) quote = null;
      else {
        if (quote === '"' && /[$`\\]/u.test(character)) throw new Error('Expected literal CLI arguments.');
        word += character;
      }
    } else if (character === "'" || character === '"') {
      quote = character;
      started = true;
    } else if (/\s/u.test(character)) {
      if (started) words.push(word);
      word = '';
      started = false;
    } else {
      if (/[;&|<>$`\\()]/u.test(character)) throw new Error('Expected literal CLI arguments.');
      word += character;
      started = true;
    }
  }
  if (quote !== null) throw new Error('Unterminated CLI argument.');
  if (started) words.push(word);
  if (words.shift() !== 'ghostex') throw new Error('Expected a Ghostex CLI command.');
  return words;
}
