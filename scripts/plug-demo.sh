#!/usr/bin/env bash
# Pull-the-plug demo. Starts a real night, waits until at least one fix and one
# verify step have finished and another fix has started, then kill -9s the whole
# crew process tree, restarts the same epoch and checks from the run log that no
# step that finished before the kill ran again. Judges can run it with:
#   scripts/plug-demo.sh [epoch]
# Output: docs/runs/<epoch>/terminal.log and docs/runs/<epoch>/run-log.jsonl
set -u
cd "$(dirname "$0")/.." || exit 1

EPOCH="${1:-plug-$(date +%Y%m%d-%H%M)}"
OUT="docs/runs/$EPOCH"
mkdir -p "$OUT"
LOG=".nightshift-state/run-log.jsonl"
TERM_LOG="$OUT/terminal.log"

stamp() {
  perl -MTime::HiRes=gettimeofday -e '
    $| = 1;
    while (<STDIN>) {
      my ($s, $us) = gettimeofday();
      my @t = localtime($s);
      printf("%02d:%02d:%02d.%02d %s", $t[2], $t[1], $t[0], int($us / 10000), $_);
    }' | tee -a "$TERM_LOG"
}

# Everything below prints through the timestamping tee.
exec > >(stamp) 2>&1

say() { echo "### $*"; }

# Epoch-scoped run-log lines added after the starting line count.
mine() {
  [ -f "$LOG" ] || return 0
  tail -n +"$((START_LINES + 1))" "$LOG" | grep -F "\"epochId\":\"$EPOCH\"" || true
}

say "building"
npm run build || { say "build failed"; exit 1; }

START_LINES=0
[ -f "$LOG" ] && START_LINES=$(wc -l < "$LOG" | tr -d ' ')

kill_tree() {
  local pid=$1 c
  for c in $(pgrep -P "$pid" 2>/dev/null); do kill_tree "$c"; done
  kill -9 "$pid" 2>/dev/null
}

say "starting night, epoch $EPOCH"
npm run night -- --epoch "$EPOCH" &
NPM_PID=$!

# Trigger: a fix: and a verify: step finished, and a later fix: step started.
ready() {
  mine | perl -MJSON::PP -e '
    my ($fix, $ver, $later) = (0, 0, 0);
    while (<STDIN>) {
      my $e = eval { decode_json($_) } or next;
      my $id = $e->{stepId} // "";
      if ($e->{event} eq "step.finish") {
        $fix = 1 if $id =~ /^fix:/;
        $ver = 1 if $id =~ /^verify:/;
      } elsif ($e->{event} eq "step.start" && $id =~ /^fix:/ && $fix && $ver) {
        $later = 1;
      }
    }
    exit($later ? 0 : 1);'
}

until ready; do
  if ! kill -0 "$NPM_PID" 2>/dev/null; then
    say "the run ended before the kill point was reached"
    exit 1
  fi
  sleep 1
done

say "kill point reached, waiting 15 s"
sleep 15
if ! kill -0 "$NPM_PID" 2>/dev/null; then
  say "the run ended before the kill point was reached"
  exit 1
fi

say "pulling the plug: kill -9 on the whole crew process tree"
kill_tree "$NPM_PID"
wait "$NPM_PID" 2>/dev/null
KILL_LINES=$(wc -l < "$LOG" | tr -d ' ')

sleep 3
say "restarting the same epoch"
npm run night -- --epoch "$EPOCH"
say "restarted run exited with status $?"

# Verdict.
mine > "$OUT/run-log.jsonl"
before=$(tail -n +"$((START_LINES + 1))" "$LOG" | head -n "$((KILL_LINES - START_LINES))" | grep -F "\"epochId\":\"$EPOCH\"" || true)
after=$(tail -n +"$((KILL_LINES + 1))" "$LOG" | grep -F "\"epochId\":\"$EPOCH\"" || true)

ids() { # $1 = event, stdin = lines
  perl -MJSON::PP -ne '
    my $e = eval { decode_json($_) } or next;
    print "$e->{stepId}\n" if $e->{event} eq $ARGV[0] && defined $e->{stepId};' "$1" | sort -u
}

finished_before=$(printf '%s\n' "$before" | ids step.finish)
started_after=$(printf '%s\n' "$after" | ids step.start)

say "verdict"
say "steps finished before the kill:"
printf '%s\n' "$finished_before" | sed 's/^/  /'
say "steps started after the restart:"
printf '%s\n' "$started_after" | sed 's/^/  /'
say "run.resume events:"
printf '%s\n' "$after" | grep -F '"event":"run.resume"' | sed 's/^/  /'
say "run.waiting_for_lease events:"
printf '%s\n' "$after" | grep -F '"event":"run.waiting_for_lease"' | sed 's/^/  /'

# Only steps that finished successfully count as done.
ok_before=$(printf '%s\n' "$before" | perl -MJSON::PP -ne '
  my $e = eval { decode_json($_) } or next;
  print "$e->{stepId}\n" if $e->{event} eq "step.finish" && ($e->{status} // "") eq "succeeded";' | sort -u)

again=$(comm -12 <(printf '%s\n' "$ok_before") <(printf '%s\n' "$started_after") | grep -v '^$' | head -n 1)
if [ -n "$again" ]; then
  say "FAIL: $again ran again"
  exit 1
fi
say "PASS: no finished step ran again"
