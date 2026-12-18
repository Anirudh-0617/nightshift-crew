# Note on this run

The resume itself worked (see run-log.jsonl), but the verdict printed at the end of terminal.log is a false PASS: a bug made the script compare empty step lists. The bug was fixed in commit 0b262e8. Re-checked with the fixed script (`scripts/plug-demo.sh --verdict plug-20261218-1857 19:00:44`): PASS, no finished activity step ran again; triage, a compute step, was replayed from journaled inputs. The recorded demo run is plug-20261218-1909.
