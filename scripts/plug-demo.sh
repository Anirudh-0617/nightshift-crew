#!/usr/bin/env bash
# Pull-the-plug demo. Starts a real night, waits until at least one fix and one
# verify step have finished and another fix has started, then kill -9s the whole
# crew process tree, restarts the same epoch and checks from the run log that no
# step that finished before the kill ran again. Judges can run it with:
#   scripts/plug-demo.sh [epoch]
# Re-check an existing run without re-running it (kill time is local HH:MM:SS):
#   scripts/plug-demo.sh --verdict <epoch> <kill-time>
# Output: docs/runs/<epoch>/terminal.log and docs/runs/<epoch>/run-log.jsonl
set -u
cd "$(dirname "$0")/.." || exit 1
LOG=".nightshift-state/run-log.jsonl"

# Verdict from the run log: $1 = epoch, $2 = kill time (local HH:MM:SS).
# Events are split into before/after the kill by their local time.
verdict() {
  EPOCH="$1" KILL="$2" perl -MJSON::PP -MTime::Local=timegm -e '
    my ($epoch, $kill) = @ENV{qw(EPOCH KILL)};
    my (%kind, %ok_before, %started_after, @resume, @lease);
    while (<STDIN>) {
      my $e = eval { decode_json($_) } or next;
      next unless ($e->{epochId} // "") eq $epoch;
      my ($y, $mo, $d, $h, $mi, $s) = $e->{ts} =~ /^(\d+)-(\d+)-(\d+)T(\d+):(\d+):(\d+)/ or next;
      my @t = localtime(timegm($s, $mi, $h, $d, $mo - 1, $y));
      my $hms = sprintf("%02d:%02d:%02d", @t[2, 1, 0]);
      my $after = $hms gt $kill;
      my $id = $e->{stepId};
      if ($e->{event} eq "step.start" && defined $id) {
        $kind{$id} = $e->{kind} // "activity";
        $started_after{$id} = 1 if $after;
      } elsif ($e->{event} eq "step.finish" && defined $id) {
        $ok_before{$id} = 1 if !$after && ($e->{status} // "") eq "succeeded";
      } elsif ($after && $e->{event} eq "run.resume") {
        push @resume, "$hms $e->{taskId} $e->{decision}";
      } elsif ($after && $e->{event} eq "run.waiting_for_lease") {
        push @lease, "$hms $id waitMs=$e->{waitMs}";
      }
    }
    my $list = sub { my $h = shift; join("\n", map { "  $_" } sort keys %$h) || "  (none)" };
    print "### verdict for $epoch, kill at $kill\n";
    print "### steps finished before the kill:\n", $list->(\%ok_before), "\n";
    print "### steps started after the restart:\n", $list->(\%started_after), "\n";
    print "### run.resume events:\n", (join("\n", map { "  $_" } @resume) || "  (none)"), "\n";
    print "### run.waiting_for_lease events:\n", (join("\n", map { "  $_" } @lease) || "  (none)"), "\n";
    my @act = grep { $ok_before{$_} && $started_after{$_} && ($kind{$_} // "activity") ne "compute" } sort keys %ok_before;
    my @cmp = grep { $ok_before{$_} && $started_after{$_} && ($kind{$_} // "") eq "compute" } sort keys %ok_before;
    print "### replayed from journal inputs (compute, no side effects): ", (join(", ", @cmp) || "none"), "\n";
    if (@act) { print "### FAIL: $act[0] ran again\n"; exit 1 }
    print "### PASS: no finished activity step ran again\n";' < "$LOG"
}

if [ "${1:-}" = "--verdict" ]; then
  [ $# -eq 3 ] || { echo "usage: $0 --verdict <epoch> <kill-time HH:MM:SS>" >&2; exit 2; }
  verdict "$2" "$3"
  exit $?
fi

EPOCH="${1:-plug-$(date +%Y%m%d-%H%M)}"
OUT="docs/runs/$EPOCH"
mkdir -p "$OUT"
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
KILL_TIME=$(date +%H:%M:%S)

sleep 3
say "restarting the same epoch"
npm run night -- --epoch "$EPOCH"
say "restarted run exited with status $?"

# Verdict.
mine > "$OUT/run-log.jsonl"
verdict "$EPOCH" "$KILL_TIME"
exit $?
