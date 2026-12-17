# Morning Report 2026-12-17

15 fixes ready to merge, 0 need you, 21 failed, 2622 skipped

Target: Anirudh-0617_neverthrow
Cycles: 12 (0 with errors), resumes: 0, watched until 2026-12-17T19:00:00.000Z

## Ready to merge

- https://github.com/Anirudh-0617/neverthrow/pull/3 tests/typecheck-tests.ts:37: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/4 tests/typecheck-tests.ts:69: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/5 tests/typecheck-tests.ts:85: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/6 tests/typecheck-tests.ts:38: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/7 tests/typecheck-tests.ts:105: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/8 tests/typecheck-tests.ts:119: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/9 tests/typecheck-tests.ts:45: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/10 tests/typecheck-tests.ts:134: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/11 tests/typecheck-tests.ts:154: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/12 tests/typecheck-tests.ts:163: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/13 tests/typecheck-tests.ts:183: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/14 tests/typecheck-tests.ts:290: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/15 tests/typecheck-tests.ts:333: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/16 tests/typecheck-tests.ts:349: Expected an assignment or function call and instead saw an expression.
- https://github.com/Anirudh-0617/neverthrow/pull/17 tests/typecheck-tests.ts:364: Expected an assignment or function call and instead saw an expression.

## Failed

- src/result.ts:414: Add a "yield" statement to this generator. (tirion failed (exit 1): tirion: session sess_c01848da235f0185
tirion: failed after 1s · no tool calls · session sess_c01848da235f0185
error: This Claude plan is unavailable. Check the session’s provider and try again.
)
- tests/typecheck-tests.ts:36: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): tirion: session sess_9b6697294de2d8ed
tirion: failed after 1s · no tool calls · session sess_9b6697294de2d8ed
error: This Claude plan is unavailable. Check the session’s provider and try again.
)
- tests/typecheck-tests.ts:57: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): tirion: session sess_af57d93853b0bd09
tirion: failed after 1s · no tool calls · session sess_af57d93853b0bd09
error: This Claude plan is unavailable. Check the session’s provider and try again.
)
- tests/typecheck-tests.ts:195: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): xt: your allowance with the provider is used up until it resets in 2h 34m: continue it in the session with `tirion --resume sess_2d71c6ed8f17a307` once it does, or now on another provider's model with `tirion --resume sess_2d71c6ed8f17a307 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:164: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): ext: your allowance with the provider is used up until it resets in 2h 2m: continue it in the session with `tirion --resume sess_80b2e242198c7234` once it does, or now on another provider's model with `tirion --resume sess_80b2e242198c7234 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:211: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): ext: your allowance with the provider is used up until it resets in 2h 1m: continue it in the session with `tirion --resume sess_f88b7d760285a986` once it does, or now on another provider's model with `tirion --resume sess_f88b7d760285a986 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:231: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): ext: your allowance with the provider is used up until it resets in 2h 0m: continue it in the session with `tirion --resume sess_f3e51f019f872ed7` once it does, or now on another provider's model with `tirion --resume sess_f3e51f019f872ed7 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:171: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): xt: your allowance with the provider is used up until it resets in 1h 29m: continue it in the session with `tirion --resume sess_488e4b2ca966a280` once it does, or now on another provider's model with `tirion --resume sess_488e4b2ca966a280 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:245: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): xt: your allowance with the provider is used up until it resets in 1h 28m: continue it in the session with `tirion --resume sess_12b1aa8e0806fb61` once it does, or now on another provider's model with `tirion --resume sess_12b1aa8e0806fb61 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:260: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1): xt: your allowance with the provider is used up until it resets in 1h 27m: continue it in the session with `tirion --resume sess_e9c371d22f4433bf` once it does, or now on another provider's model with `tirion --resume sess_e9c371d22f4433bf --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:280: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1):  next: your allowance with the provider is used up until it resets in 56m: continue it in the session with `tirion --resume sess_0f430c0fa1906cc2` once it does, or now on another provider's model with `tirion --resume sess_0f430c0fa1906cc2 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:295: Remove this conditional structure or edit its code blocks so that they're not all the same. (tirion failed (exit 1):  next: your allowance with the provider is used up until it resets in 55m: continue it in the session with `tirion --resume sess_1c42acc11a4225f1` once it does, or now on another provider's model with `tirion --resume sess_1c42acc11a4225f1 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:310: Remove this conditional structure or edit its code blocks so that they're not all the same. (tirion failed (exit 1):  next: your allowance with the provider is used up until it resets in 53m: continue it in the session with `tirion --resume sess_4a3280b01a0953de` once it does, or now on another provider's model with `tirion --resume sess_4a3280b01a0953de --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:289: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1):  next: your allowance with the provider is used up until it resets in 22m: continue it in the session with `tirion --resume sess_0dfba049965b59b3` once it does, or now on another provider's model with `tirion --resume sess_0dfba049965b59b3 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:305: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1):  next: your allowance with the provider is used up until it resets in 21m: continue it in the session with `tirion --resume sess_94182317251c05b7` once it does, or now on another provider's model with `tirion --resume sess_94182317251c05b7 --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:319: Expected an assignment or function call and instead saw an expression. (tirion failed (exit 1):  next: your allowance with the provider is used up until it resets in 20m: continue it in the session with `tirion --resume sess_6ac2ee702ef2b85c` once it does, or now on another provider's model with `tirion --resume sess_6ac2ee702ef2b85c --build-provider-profile <profile> --build-base-model <id>`
)
- tests/typecheck-tests.ts:357: Expected an assignment or function call and instead saw an expression. (git push origin failed (1): github.com/Anirudh-0617/neverthrow.git
 ! [rejected]        nightshift/aakcegmgkcmxppljr-ja -> nightshift/aakcegmgkcmxppljr-ja (non-fast-forward)
error: failed to push some refs to 'https://github.com/Anirudh-0617/neverthrow.git'
hint: Updates were rejected because the tip of your current branch is behind
hint: its remote counterpart. If you want to integrate the remote changes,
hint: use 'git pull' before pushing again.
hint: See the 'Note about fast-forwards' in 'git push --help' for details.
)
- tests/typecheck-tests.ts:380: Expected an assignment or function call and instead saw an expression. (git push origin failed (1): github.com/Anirudh-0617/neverthrow.git
 ! [rejected]        nightshift/aakcegmgkcmxppljr-jc -> nightshift/aakcegmgkcmxppljr-jc (non-fast-forward)
error: failed to push some refs to 'https://github.com/Anirudh-0617/neverthrow.git'
hint: Updates were rejected because the tip of your current branch is behind
hint: its remote counterpart. If you want to integrate the remote changes,
hint: use 'git pull' before pushing again.
hint: See the 'Note about fast-forwards' in 'git push --help' for details.
)
- tests/typecheck-tests.ts:396: Expected an assignment or function call and instead saw an expression. (git push origin failed (1): github.com/Anirudh-0617/neverthrow.git
 ! [rejected]        nightshift/aakcegmgkcmxppljr-jd -> nightshift/aakcegmgkcmxppljr-jd (non-fast-forward)
error: failed to push some refs to 'https://github.com/Anirudh-0617/neverthrow.git'
hint: Updates were rejected because the tip of your current branch is behind
hint: its remote counterpart. If you want to integrate the remote changes,
hint: use 'git pull' before pushing again.
hint: See the 'Note about fast-forwards' in 'git push --help' for details.
)
- tests/typecheck-tests.ts:397: Expected an assignment or function call and instead saw an expression. (git push origin failed (1): github.com/Anirudh-0617/neverthrow.git
 ! [rejected]        nightshift/aakcegmgkcmxppljr-je -> nightshift/aakcegmgkcmxppljr-je (non-fast-forward)
error: failed to push some refs to 'https://github.com/Anirudh-0617/neverthrow.git'
hint: Updates were rejected because the tip of your current branch is behind
hint: its remote counterpart. If you want to integrate the remote changes,
hint: use 'git pull' before pushing again.
hint: See the 'Note about fast-forwards' in 'git push --help' for details.
)
- tests/typecheck-tests.ts:413: Expected an assignment or function call and instead saw an expression. (git push origin failed (1): github.com/Anirudh-0617/neverthrow.git
 ! [rejected]        nightshift/aakcegmgkcmxppljr-jf -> nightshift/aakcegmgkcmxppljr-jf (non-fast-forward)
error: failed to push some refs to 'https://github.com/Anirudh-0617/neverthrow.git'
hint: Updates were rejected because the tip of your current branch is behind
hint: its remote counterpart. If you want to integrate the remote changes,
hint: use 'git pull' before pushing again.
hint: See the 'Note about fast-forwards' in 'git push --help' for details.
)
