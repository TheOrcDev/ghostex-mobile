/**
 * A Mac or Linux computer's side of an upload in pieces (`posixUpload.ts`): the POSIX sh script that takes one piece as
 * base64 on its stdin, says how much of the file is there, and gives the file its name once it is whole.
 *
 * A file is there whole or not at all, whatever ends in between (the connection, the app, the computer):
 * - Each upload has a hidden folder of its own, `.gx-upload-<id>`, made with an exclusive mkdir. The file gets its
 *   public name only at its full length, with a hard link, which never replaces a file that is there.
 * - The bytes lie in `d` inside one state folder whose name is the confirmed length: `part.<bytes>`. A receiver that
 *   adds bytes first renames `part.<offset>` to its own `take.<offset>.<try>`. A rename has one winner, so of two
 *   receivers of the same piece (one the phone no longer hears, and the one after it) only one adds it.
 * - A receiver that holds the state and does not finish is replaced (`steal`): the folder is renamed again and `d`
 *   becomes a copy of its confirmed start, so what the old one still writes goes into a file nothing reads.
 * - Cleaning up renames the whole folder first, so every later step of a receiver fails, and then removes only names
 *   this script makes. A folder that holds anything else, or a link, stays as it is.
 * - The input starts with a line holding `try`. A login profile that reads from the input damages that line, and then
 *   nothing is taken, instead of a later part of the file standing where the first bytes belong.
 *
 * An upload that never ends is cleaned up by the phone's next one (`dead`), or by a background command two hours after
 * its last piece. That command does not outlive a restart of the computer.
 */

import type { ExecResult } from '../../modules/ghostex-native/src';
import { loginShellCommand } from '../commands/ghostexCli';
import { uploadedLength } from './pieceUpload';

/** The folder a file goes to: the chat's pictures (`i`) and files (`f`), or the terminal view's attachments (`t`). */
export type ReceiveFolder = 'i' | 'f' | 't';

/** One command to the computer. Every text in it is made of `[A-Za-z0-9._-]`, so it needs no quoting. */
export type ReceiveCommand = {
  /** Take a piece and report; report only; remove this upload's folder. */
  verb: 'put' | 'state' | 'drop';
  /** The upload, and this one command; both random. */
  id: string;
  attempt: string;
  folder: ReceiveFolder;
  /** The confirmed length the piece starts at, and the whole file's length. */
  offset: number;
  size: number;
  /** The file's name is `<head><tail>`, or `<head>-2<tail>` and so on where that is taken. */
  head: string;
  tail: string;
  /** Uploads of this phone that ended before they were whole, as `<folder>:<id>`; the first piece removes them. */
  dead: readonly string[];
  /** Replace a receiver that holds the state and does not finish. */
  steal: boolean;
};

/** Exit codes the script gives a meaning. Any other means the script did not run as written. */
export const RECEIVE_EXIT = {
  /** The folder or the name cannot be made; the reason is in the error output. */
  noRoom: 73,
  /** The computer could not write the bytes or name the file. */
  notWritten: 74,
  /** Another receiver holds the state right now. */
  busy: 75,
  /** This upload is not there, or no longer. */
  gone: 76,
  /** Something else read from the input. */
  damaged: 77,
} as const;

const PATH_MARKER = '__GHOSTEX_PATH__';

const RECEIVE_SCRIPT = [
  'case ${GHOSTEX_HOME:-} in',
  '  /*) h=${GHOSTEX_HOME%/} ;;',
  '  *) case ${XDG_DATA_HOME:-} in',
  '       /*) h=${XDG_DATA_HOME%/}/ghostex ;;',
  '       *) h=$HOME/.local/share/ghostex ;;',
  '     esac ;;',
  'esac',
  'tmp=${TMPDIR:-/tmp}',
  'folder() { case $1 in t) echo "${tmp%/}/ghostex-ios-attachments" ;; *) echo "$h/$1" ;; esac; }',
  'length() { n=$(wc -c < "$1") && echo $((n)); }',
  'lost() { [ -d "$d" ] && exit 75; exit 76; }',

  // Cleaning up.
  "known='/[.]gx-(upload|gone)-[^/]*(/(part|take)[.][^/]*(/d|/n[.][^/]*)?|/raw[.][^/]*|/done)?$'",
  'ours() { [ -d "$1" ] && [ -z "$(find "$1" -type l; find "$1" | grep -vE "$known")" ]; }',
  'wipe() {',
  '  rm -f "$1"/part.*/d "$1"/part.*/n.* "$1"/take.*/d "$1"/take.*/n.* "$1"/raw.* "$1"/done',
  '  rmdir "$1"/part.* "$1"/take.* "$1" 2>/dev/null',
  '}',
  'bury() {',
  '  gone=${1%/*}/.gx-gone-${1##*-}',
  '  [ -e "$gone" ] || { ours "$1" && mv "$1" "$gone" 2>/dev/null; }',
  '  ours "$gone" && wipe "$gone"',
  '  [ ! -e "$1" ] && [ ! -e "$gone" ]',
  '}',
  'watch() {',
  '  ( trap "" HUP',
  '    looks=0',
  '    while sleep "$tick"; do',
  '      [ -d "$d" ] || [ -d "$b/.gx-gone-$id" ] || exit 0',
  '      looks=$((looks + 1))',
  '      [ "$looks" -ge "$every" ] || continue',
  '      looks=0',
  '      if [ ! -d "$d" ] || [ -n "$(find "$d" -prune -mmin "+$limit")" ]; then bury "$d"; fi',
  '    done ) </dev/null >/dev/null 2>&1 &',
  '}',

  // Taking a piece.
  'begin() {',
  '  longest=$(getconf NAME_MAX "$b" 2>/dev/null)',
  "  case $longest in ''|*[!0-9]*) longest=255 ;; esac",
  '  name=$head$tail',
  '  [ "${#name}" -le "$longest" ] || { echo "File name too long" >&2; exit 73; }',
  '  for x in $dead; do bury "$(folder "${x%%:*}")/.gx-upload-${x#*:}"; done',
  '  mkdir "$d" || { [ -d "$d" ] && return 0; exit 73; }',
  '  watch',
  '  mine=$d/take.0.$try',
  '  mkdir "$mine" || { bury "$d"; exit 74; }',
  '  true > "$mine/d" || { [ -d "$mine" ] || lost; bury "$d"; exit 74; }',
  '  mv "$mine" "$d/part.0" 2>/dev/null || lost',
  '}',
  'put() {',
  '  [ "$off" = 0 ] && begin',
  '  [ -d "$d" ] || exit 76',
  '  IFS= read -r first',
  '  [ "$first" = "$try" ] || exit 77',
  '  if echo QQ== | base64 --decode >/dev/null 2>&1; then decode=--decode; else decode=-d; fi',
  '  raw=$d/raw.$try',
  '  mine=$d/take.$off.$try',
  '  base64 "$decode" > "$raw" 2>/dev/null',
  '  [ -f "$raw" ] || { [ -d "$d" ] && exit 74; exit 76; }',
  '  got=$(length "$raw")',
  '  if [ "$got" -gt 0 ] && mv "$d/part.$off" "$mine" 2>/dev/null; then',
  '    cat "$raw" >> "$mine/d"',
  '    rm -f "$raw"',
  '    now=$(length "$mine/d")',
  '    [ -d "$mine" ] || lost',
  '    [ "$now" = "$((off + got))" ] || exit 74',
  '    mv "$mine" "$d/part.$now" 2>/dev/null || lost',
  '  else',
  '    rm -f "$raw"',
  '  fi',
  '}',
  'regain() {',
  '  [ "$steal" = 1 ] || return 0',
  '  set -- "$d"/take.*',
  '  [ -d "$1" ] || return 0',
  '  from=${1##*/take.}',
  '  from=${from%%.*}',
  '  mine=$d/take.$from.$try',
  '  mv "$1" "$mine" 2>/dev/null || return 0',
  '  new=$mine/n.$try',
  '  rm -f "$mine"/n.*',
  '  if [ "$from" = 0 ]; then true > "$new"; else head -c "$from" "$mine/d" > "$new"; fi',
  '  now=$(length "$new")',
  '  [ -d "$mine" ] || lost',
  '  [ "$now" = "$from" ] || exit 74',
  '  mv "$new" "$mine/d" 2>/dev/null && mv "$mine" "$d/part.$from" 2>/dev/null || lost',
  '}',

  // Naming the whole file and reporting. A file system without hard links gets a rename that does not replace.
  'free() { [ ! -e "$1" ] && [ ! -L "$1" ]; }',
  'move_unlinked() {',
  '  mv -n "$d/part.$size/d" "$path" 2>/dev/null',
  '  [ ! -e "$d/part.$size/d" ] && [ -f "$path" ] || exit 74',
  '  echo "$path" > "$d/done"',
  '}',
  'finish() {',
  '  if [ -f "$d/done" ]; then path=$(cat "$d/done"); return 0; fi',
  '  path=$b/$head$tail',
  '  turn=1',
  '  while :; do',
  '    if free "$path"; then',
  '      ln "$d/part.$size/d" "$path" 2>/dev/null && return 0',
  '      free "$path" && { move_unlinked; return 0; }',
  '    fi',
  '    [ "$path" -ef "$d/part.$size/d" ] && return 0',
  '    turn=$((turn + 1))',
  // The same limit as in the path script for the chat's files (`remoteSessionChatUploadPathScript`).
  '    [ "$turn" -lt 100 ] || exit 74',
  '    path=$b/$head-$turn$tail',
  '  done',
  '}',
  'report() {',
  '  [ -d "$d" ] || exit 76',
  // The shell lists the names: `ls` can write colors into them (`CLICOLOR_FORCE`), and then nothing is found.
  '  have=$(for x in "$d"/part.*; do [ "$x" = "$d/part.*" ] || echo "${x##*/part.}"; done)',
  '  [ -n "$have" ] || exit 75',
  `  if [ "$have" = "$size" ]; then finish; printf '\\n${PATH_MARKER}%s\\n' "$path"; fi`,
  '  printf \'\\n__GHOSTEX_UPLOADED__%s\\n\' "$have"',
  '}',

  'b=$(folder "$place")',
  'd=$b/.gx-upload-$id',
  // The visible folder gets the account's usual rights; what an upload makes in it is the account's alone.
  '[ "$do$off" != put0 ] || mkdir -p "$b" || exit 73',
  'umask 077',
  'case $do in',
  '  put) put; report ;;',
  '  state) regain; report ;;',
  '  drop) bury "$d" ;;',
  'esac',
].join('\n');

/**
 * Minutes without a new piece until the background command removes an upload; the seconds after which it looks whether
 * the upload's folder is gone, and with it its own work; and after how many of those looks it also checks the age. A
 * look is a shell builtin, so it is cheap, and no command stays on the computer for more than `tick` seconds after an
 * upload. It is not killed instead: its process id could belong to something else by then. Chosen, not measured.
 */
const LIMITS = 'limit=120; tick=5; every=120';

export function receiveCommand(command: ReceiveCommand): string {
  return loginShellCommand(
    `do=${command.verb}; off=${command.offset}; id=${command.id}; try=${command.attempt}; place=${command.folder}; ` +
      `size=${command.size}; head=${command.head}; tail=${command.tail}; dead="${command.dead.join(' ')}"; ` +
      `steal=${command.steal ? 1 : 0}; ${LIMITS}\n${RECEIVE_SCRIPT}`,
  );
}

/** What a `put` or `state` that exited 0 said: the confirmed length, and the file's path once it is whole. */
export function receivedState(result: ExecResult): { length: number; path: string | null } | null {
  const length = uploadedLength(result.stdout);
  if (length === null) return null;
  const line = result.stdout.split('\n').find((value) => value.startsWith(PATH_MARKER));
  return { length, path: line?.slice(PATH_MARKER.length) ?? null };
}
