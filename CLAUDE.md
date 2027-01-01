# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this
repository.

## Issue tracking (Plane)

Project **Gyllir** (key `GYL`), workspace `ymir-bootstrap`. Use the plane MCP tools.

Work items used to live in Linear under a single `YMI` key shared by every repository, which
is why older PR titles and branch names here all read `YMI-`. Each repository now has its own
Plane project, and new work for this one goes under `GYL`.

## Pull request titles

PR titles must read `[GYL-XXX][kind] Log` — `GYL-XXX` is the Plane work item, and `[kind]` is
optional and defaults to a feature. Known kinds: `feat`/`feature`, `fix`, `perf`, `refactor`,
`doc(s)`, `test(s)`, `chore`/`ci`/`build`/`style`, `breaking`. This is not cosmetic: the release
notes are generated from these titles by `.github/scripts/changelog.sh`, one entry per merged PR
(the commits inside a PR are never listed), grouped by kind. **A PR whose title does not follow
the format — no issue key, or a kind outside that list — is left out of the release notes
entirely**; the skip is logged on stderr by the release job, but the change goes unannounced.

The leading tag is also the only thing tying a PR to Plane. `.github/workflows/plane-sync.yml`
takes the work item from it and nowhere else — a body merely mentioning another item cannot
attach the PR to it — then attaches the PR as a link, comments on open, close and merge, and
moves the item to In Progress when the PR opens and to Done when it merges. A title without a
valid tag is skipped in silence, so it costs both the release note and the tracker update.

The branch currently checked out is generally named `GYL-<issue_number>-<short-description>`
(e.g. `GYL-34-plane-ci`) — the `GYL-<issue_number>` part is the Plane work item key, so it
can be used to look up the item this branch's work is tracked against.

## Commit policy

- split work in logical commits
- rewrite history when a new commit is modifying something that was introduced by another commit
  of the same branch
- there's no need for tests to pass, and code to compile between commits, as long as the last
  commit of the branch compiles and its tests succeed
- don't add co-authors
- commit messages are just one line long

## What this is

Gyllir is the build system and package manager for GNU-Ymir projects — the `cargo`/`dub`
equivalent for Ymir. It is itself written in Ymir (`.yr`), compiled by an already-installed
toolchain, and it drives `brokkr` (the default compiler, `__DEFAULT_COMPILER__`) to build the
projects it manages: resolving/fetching
dependencies (local paths or git repos, version-filtered), compiling, running unit tests,
generating HTML docs, and bumping package versions. It is a sibling of the
`gyc`/`gcc` compiler checkout and of `midgard` (the Ymir standard library) — unlike `midgard`,
Gyllir is a standalone CLI tool, not something other projects link against.

Since this codebase is itself Ymir, the same language rules apply here as anywhere else Ymir is
written — see `../midgard/CLAUDE.md`'s "Ymir's memory model: `dmut` / `alias` / `copy`" and
`ref` sections (in the sibling `midgard` checkout, if present) for the empirically-verified rules
on mutable-access annotations, since they are not repeated here.

## Build / run / test

Gyllir builds itself with `gyllir` (CMake is gone) — not a source bootstrap: an
already-installed, previously *released* `gyllir` compiles the current tree. Requires `gyllir`
(1.17 or later, which reads the `[compiler]` table) on `PATH`, which installs the brokkr release
the `[compiler]` table of `gyllir.toml` pins in its cache; `gyllir.toml` is the whole build
description, and the end to end tests build their fixtures with the `brokkr` on `PATH`
(`fixture.yr`'s `__TEST_COMPILER__`, the `bin` of their `[compiler]` table).

- Build: `gyllir build --release` → `./gyllir` (drop `--release` for a `-g` debug build). Output
  caches live in `.target/<target>/{debug,release,unit_debug,unit_coverage,unit_release}` (plus
  `test_{debug,coverage,release}` for the test sources).
- `package-root = "main"` in the `[targets.gyllir]` table of `gyllir.toml` is load-bearing: a
  declared target roots at the module of its name, `src/gyllir.yr`, `src/main.yr` is then left
  unattached, and the executable fails to link with `undefined reference to 'main'`. The target
  declares the version `GYLLIR_VERSION`, a copy of the package `version` that
  `__GYLLIR_VERSION__` reads (`__pragma!version_value`), written by `tools/set-version.sh`, which
  the release workflow runs (not a pre build command: gyllir reads `gyllir.toml` before running
  those); `args::version_constant_is_the_version_of_the_package` fails when they differ.
- Tests: `gyllir test`, which passes the test runner options (`-f`, `-sf`, `-cov`, `--resume`,
  `-j N` test workers, ..., and anything after `--`) to `./gyllir.test` — compilation threads are
  `--build-jobs` there — and `--env-file` sets a dotenv file in its environment. `gyllir test
  --dry` only compiles it, and refuses those options but `-cov`, `-m` and `-ct`, which decide how
  it is compiled (instrumented, `args::dryRefusedArguments`). Test sources live in `test/`, rooted at
  `test/__test__.yr`.
- Install: no `make install` anymore — the `.deb` is staged by the Dockerfile's `package` stage
  (binary to `/usr/bin/`, `res/{html,css,js,ico}` to `/etc/gyllir/res/...`, `bash/_gyllir` to
  `/etc/bash_completion.d/`).
- CI (`.github/workflows/*.yml`) drives the same flow through the Dockerfile: the `toolchain`
  stage installs `libllvm<LLVM_VERSION>` and the `gyllir` and `brokkr` `.deb`s named by
  `YMIR_VERSION` (`GYLLIR_BOOTSTRAP_VERSION` / `BROKKR_VERSION` / `LLVM_VERSION`; no gyc: brokkr is
  the compiler gyllir itself is built with, the release `[compiler] version` of `gyllir.toml`
  pins, and the one the end to end tests build their fixtures with), `build` runs `gyllir test --dry` + `gyllir build --release`, `test` runs
  `./gyllir.test -sf`, `package` produces the `.deb` from `build`. `release.yml` (manual, input
  `bump`: auto/major/minor/patch) releases a commit whose CI is green without testing it again. Build the whole thing locally with the
  `docker build` snippet in the Dockerfile header.
- Manual smoke test: build `gyllir`, then in a scratch directory run `gyllir init`, `gyllir
  build`, `gyllir test`, `gyllir run`, `gyllir doc`, `gyllir clean --all` and check the expected
  files/output at each step.

## Architecture

Entry point `src/main.yr` constructs a `gyllir::repo::manager::GyllirManager` from `argv` and
calls `run()`; every sub-command is dispatched and implemented from there.

- `src/gyllir/args.yr` — `GyllirArgumentParser`, built on `std::config::ArgumentParser`: one
  sub-parser per command (`init`, `build`, `run`, `install`, `test`, `clean`, `doc`, `bump`,
  `update`, `cache`, `verify`, `release`, `fmt`, `fix`), each returning a `&Config` of parsed flags consumed by the matching `repo/*.yr`
  runner.
- `src/gyllir/config/` — the `gyllir.toml` schema, all `Serializable`/deserializable via
  `std::config`:
  - `config.yr` — `GyllirPackageConfiguration`: name, license, description, `compiler` (the binary,
    "" until resolved, never one picked on PATH: the `[compiler]` table is mandatory on the package a
    command runs on, `hasCompiler`, which `manager.yr`'s `withRunCompiler` checks when a command first
    needs a compiler, so that `clean`, `bump`, `cache` and `update` do without; it pins a release —
    `version`, of the compiler `name` names, `brokkr` or `gyc`, `compilerName`/`hasCompilerVersion`/
    `compilerVersion`, `gyc` when it names none and pins a release older than
    `__FIRST_BROKKR_RELEASE__` — or names a binary, `bin`, exclusive with both; the top level
    `compiler = "..."` string and a `[std]` table are refused with a hint on the root package, and
    ignored on another one (`GyllirPackageConfiguration(cfg, root-> false)`, a dependency or a
    sub-package), which lists them in `ignored` for the manager to warn of once, with the `warnings`; `setCompiler` being what the manager points at the installed
    driver, never serialized), the `[gyllir]` table (`version`, the release of gyllir the package is
    written for, the oldest one reading it, `hasGyllirVersion`/`gyllirVersion`: read before every
    other entry and compared against `__GYLLIR_VERSION__`, which lives here, the constructor's
    `gyllir` parameter in the tests — a later one is refused on the root package, so that a manifest
    of a later gyllir is refused for that reason rather than for an entry this one does not know, and
    only listed in `warnings` on another one, unless its manifest does not read; an earlier major is a
    warning; written by `gyllir init`), `package-root`/`test-root`, `BuildType` (`type.yr`, executable/library/shared: a `library` target is the `.a` archive of its own
    code, linked by the packages depending on it; `static`, its former name, is refused with a hint), the optional `registry`
    `Url` (the repository the doc pages link their sources to, invalid when undeclared), `Version`, authors, C `libraries`, `DependencyList`, `CustomCommandList`.
    The top level `output-dir` is not exclusive with `[targets.*]`: `targets()` hands each target
    the command line's `--output-dir` (`setOutputDirOverride`, never serialized, set by `manager.yr`
    on the package the command runs on only), else its own `output-dir`, else the package one.
  - `target.yr` — `Target`/`TargetList`, the `[targets.<name>]` tables. Every artifact path goes
    through `artifactPath(cwd, file)` (`outputPath`: the `output-dir`, `.` by default, resolved
    against the package directory unless absolute) and is shown with `artifactDisplay`; the
    artifact names are `defaults.yr`'s `artifactFileNames` (`<output>`, `lib<output>.so`, `lib<output>.a`)
    and `__TEST_EXECUTABLE_SUFFIX__`. A shared target's `host-provided` names the dependencies and
    targets it compiles against without linking them (left to the process loading it), an
    executable's `exports` links it for the shared libraries it loads; both are also top level
    keys of a package declaring no target. A table holding `path` is a `PathTarget` instead (only
    `description` next to it): the sub-package in that folder, with a gyllir.toml of its own. It is
    kept apart (`TargetList::paths`, `GyllirPackageConfiguration::pathTargets`), never among
    `targets()`, and a package declaring nothing but path targets synthesizes no target. It is named
    like a target: `targets = ["core"]` links every library of the sub-package,
    `"core.lib"` one target of it (`splitTargetRef`; a target name holding a `.` is refused).
    A target of a sub-package links the path targets of the package declaring it, its siblings, the
    same way: `manager.yr`'s `loadToml` looks the names the sub-package does not declare up in that
    package (`siblingsOf`: the one the run came from, `_declaring`, else the closest manifest above
    declaring this directory) and hands them to the configuration (`setSiblings`, never serialized).
    `linkablePaths()` holds them next to `pathTargets()`, which does not: a sibling is linked, never
    selected, tested, cleaned or installed by the package linking it.
    `triple()` is the `--target <t>`/`--target=<t>` of a target's `flags` (`tripleOf`, the last one
    winning, "" for the host), `isWasm()` a `wasm32-`/`wasm64-` one, built with a wasi-sdk.
  - `dependency.yr` — `Dependency` (a `VersionFilter` + `Url`) and `DependencyList`, the
    `[dependencies.<name>]` tables in `gyllir.toml`.
  - `url.yr` — `Url`/`UrlType`: `local:<path>` or `git:<remote>`, used for both dependency
    sources and the `registry`.
  - `version.yr` / `version/filter.yr` — `Version` (major.minor.patch or named) and
    `VersionFilter` (`>`, `>=`, `<`, `<=`, `=`, `!=` comparators, ANDed, used to pick a dependency's
    version; `=`/`!=` also apply to a named version, the orderings only to a numbered one).
  - `command.yr` — `Command`/`CustomCommandList`: user-declared pre/post build commands. A
    command's `cmd` is one command line or an array of them (`cmds`, run in order, the build
    stopping at the first that fails); `isList` keeps a single line written back as a string.
    The same list holds the `[install.<name>]` tables (`table-> "install", withPost-> false`),
    `sorted()` being the order `gyllir install` runs them in.
  - `placeholder.yr` — the `{{...}}` placeholders of a command's `cmd`/`cwd`: finds and resolves
    them against a key → value map (`keys`, `resolve`, and `resolveArgs`, which splits a command
    line on its written spaces only). The map is `GyllirPackageConfiguration::placeholderValues`
    (package fields, `target.<field>` of the target being built, `targets.<name>.<field>`);
    `checkPlaceholders` refuses an unresolvable one when the manifest is loaded, and
    `expandCommand` is what `builder.yr`'s `runCommands` executes. (`template` and `expand` are
    Ymir keywords, hence the names.)
  - `overlay.yr` — `mergeOverride`: lays a `gyllir.toml.override` (machine-local, gitignored)
    onto the raw `gyllir.toml`, before the merge is validated — tables merge key by key, other values
    replace, and an url (`registry`, every `url`) is replaced whole since the TOML parser cannot
    tell an inline table from a `[table]`, as is `[compiler]` (a release and a `bin` are exclusive). `redeclaresDependencies` tells whether the override
    touches `[dependencies]`, which makes the run leave `gyllir.lock` alone.
  - `cache.yr` — `CachedItem`/`CacheIndex`: the `cache.toml` index of the gyllir cache
    (`cache-version`, one `[[item]]` per installed item: `path` relative to the cache, also its id
    for `gyllir cache --rm`, `kind` — `compiler`, `wasi-sdk` or `prebuilt` —, `name`, `version`, `source`,
    `installed`).
  - `verify.yr` — `VerifySettings`, the `[verify]` table: `solver` (`z3`, `cvc5` or the path of one,
    the first of `__SOLVER_NAMES__` on PATH when unset), `theory` (`integers`, or `bitvectors`:
    `-fsmt-bitvectors`), `proofs` (the directory of the proofs, `defaults::__PROOFS_DIR__`), and
    `[verify.rlimit]`, a resource limit per solver (they count in units of their own); written back
    only when declared.
  - `lock.yr` — `LockedPackage`/`LockFile`: the `gyllir.lock` schema (`lock-version`, one
    `[[package]]` array-of-tables entry per resolved package: `name`, `url`, `version`, `sha` for
    a `git:` source, `dependencies`; the `std` and `<dependency>/std` entries an older gyllir
    wrote for a `[std]` are dropped when read, which `writeLock` does not count against
    `--locked`), plus `matches()` (does an entry still resolve a declaration), `prune()`
    (drop what the manifest no longer reaches) and `toToml()` (the sorted, canonical dump — the
    file is committed, so its bytes have to be stable).
- `src/gyllir/repo/` — one file per sub-command, all consumed by `manager.yr`'s `run()`:
  - `manager.yr` — `GyllirManager::run()` dispatch (a command naming a path target, `core` or
    `core.lib`, acts on its sub-package through `enterNamed`/`enterRun`, the lock file, `.deps/`
    and compiler staying the ones of the package it runs from), plus `resolveDependency`/
    `selectDependencyVersion`: clones (`git:`) or symlinks (`local:`) each declared dependency
    into `.deps/<name>` (`localCheckout`: a relative path is read from the package declaring it, links
    followed, and refused before anything is removed when it is no directory), checks out the version
    matching its `VersionFilter`, recurses into the dependency's own `gyllir.toml`
    (cycle-guarded via the `_depPackages` map), then builds it.
    `loadToml` reads `gyllir.toml`, validated on its own first so that an error appearing only
    after the merge is reported against the override, then the override on top of it
    (`withOverride-> false` for `bump`, which writes the tracked file back, and for a
    `git:` dependency, whose override would be someone else's).
    `buildTargets` builds the path targets before the targets of the package: `linkPathTarget` for
    a target linking one (memoized per sub-package and selection), `buildPathTarget` for a selected
    one (every target of the sub-package, or its testable ones), both through `buildTargets` on the
    sub-package, which `loadPathTarget` points at the `.deps/` of the package (`depsHome`); a
    checkout another package of the tree resolved is reused, and has to pass this one's filter
    (`_resolvedDirs`). `writeLock` keeps what every sub-package locks (`lockRoots`), and `.0` of `buildTargets` is a `BuiltTarget`
    carrying the package directory and configuration of each target, which `runUnitTests` runs from.
    Doc sites are `siteOf` names (`app`, `core.lib`), `docSites` hands them to the doc server.
    A dependency's `link-targets` can name its path targets the same way.
    A package reached through two others has a checkout in the `.deps/` of each: `uniquePaths` (the
    includes, first occurrence kept) and `uniqueLinks` (the libraries, last one kept, an archive coming
    after what uses it) compare files by `fileKey`, the package (`packageKey`: its remote, or the real
    directory of a local one), its commit or version and the path in it, a prebuilt library standing for
    the artifact it replaces (`recordStandIn`). Two versions of a package both stay in the includes,
    which `checkSharedPackages`, called by `RepoBuilder::run`, refuses naming who asks for each.
    `buildTargets` first goes through `withRunCompiler`: the package being built (the first to get
    there) decides the compiler of the whole run, a `[compiler]` release being installed through
    `toolchain.yr` and linked as `.deps/compiler`; dependencies are built with that same compiler
    (one pinning another release only gets a warning).
    Also the lock lifecycle of a command — `loadLock` before the build, `recordResolution` per
    dependency, `writeLock` after — the `--locked`/`--offline` flags, and `gyllir update`, which
    is a `dry` build pass (dependencies resolved, nothing compiled) followed by a rewrite. A lock
    entry that still holds is honored without contacting any remote: a pinned commit already in
    `.deps/<name>` is checked out. The std lib is the one the compiler ships, nothing resolves it.
  - `init.yr` — `RepoInitializer`: interactively prompts for project metadata and writes
    `gyllir.toml` (`newPackage`: a `[gyllir]` table naming the running release, a `[compiler]` one
    pinning `config.yr`'s `__DEFAULT_COMPILER_RELEASE__`, which has to be the release `gyllir.toml` pins,
    a test compares them), `src/`, `test/`,
    `.gitignore`, then `git init`+commit.
  - `builder.yr` — `RepoBuilder`: the largest file in the repo: resolves dependencies, invokes
    `brokkr`, and manages the `.target/{debug,release,unit_debug,unit_coverage,unit_release}` build cache.
    A module is recompiled when a source its `.deps` lists (written by `brokkr -fdump-deps`, every
    module it depends on, of its target or of another: a linked target, the `-I` of a flag, a relative
    one resolved against the package directory) is at least as new as that `.deps`, dated to the
    microsecond (`readCacheDependencies`, `fileDateOf`); one whose sources change while it compiles
    loses its `.deps` (`dropModulesChangedSince`, against the date `buildStartDate` reads off the file
    system), so that a failed build or an edit made during one is never hidden from the next. Each
    cache directory holds a `toolchain.stamp` (the compiler's `--version` line, its `ymir1` path
    and mtime — of the compiler binary itself, links followed, when it drives no `ymir1`: brokkr
    printed the same version for every build before it named its commit, `args.yr`'s `compilerFingerprint`, computed by `manager.yr`'s `toolchainOf`,
    plus the versions the target is compiled with, a value quoted, and its `flags` when it has
    some, in their order, see `cacheStamp`): a cache
    stamped with anything else, or with nothing, is dropped before it is read. A target's `version`
    (`target.yr`'s `VersionDecl`s: an array of identifiers, or a table giving each a string or
    integer value, `true` for none, `false` to leave it unset, so an override can turn one off) is
    passed as `-fversion=<ident>` / `-fversion=<ident>=<value>` to the compilation of its sources
    and to its doc build, not to the link nor the YIL assembly, followed by
    `PACKAGE_VERSION=<version>` (`target.yr`'s `__PACKAGE_VERSION_IDENT__`), the version of the
    package building it (a git dependency's is the one it was resolved at, a local one's the one its own
    `gyllir.toml` declares, so that a direct build of its checkout and the build of the package depending on
    it share their cache, whatever branch it sits on: GYL-106), unless the target declares
    a version of that name, in any case, which wins (`Target::compiledVersions`, the list the
    options and the stamp are made of: a bump rebuilds the target). A
    unittest build is compiled `-fno-coverage` unless it is a debug run asking a report the coverage
    instrumentation feeds (`-cov`, `-m`, `-ct`: `withCoverage`, `args::instrumentationRequested`),
    which gets the `unit_coverage` and `test_coverage` caches of its own, so switching between the
    two rebuilds nothing; `gyllir test --release` refuses those options. A release build passes `-O3`, a
    debug one `-g` (`buildModeOptions`), ahead of the target's `flags`, no `-O3` when those set the
    optimization level (`-O<n>`, `-O <n>`, `--opt`): brokkr refuses an option with a value given twice. The `finalize*` functions
    write the artifacts
    into the target's `output-dir` (created when missing, `artifactFile`), and `finalizeLibrary`
    returns that path, which is what dependents link. `finalizeShared` links `lib<output>.so`
    (`-shared -nomidgardlib -Wl,-Bsymbolic`, the bundled std is not even PIC) without the archives of
    its `host-provided` entries, and hands its
    dependents the `.so` plus those left-out archives. Every link line gets an `$ORIGIN`-relative
    rpath per directory of a `.so` it links (`rpathOptions`/`relativeDir`); an `exports` executable
    is linked `-rdynamic`, its archives and the bundled std (`-lgymidgard-{debug,release}_<maj>.<min>`)
    inside `--whole-archive`. A dependency's shared target is linked only when its `link-targets`
    names it, its library (archive) ones are linked by the package depending on it (nor a path target's). Parallel compilation spawns one thread per
    block of modules (`compileModulesToYIL`, and `csources.yr`'s `compileSources`): std 4's
    `TaskPool` only polls `async` values, and the work here is a blocking subprocess. The YILs are
    then compiled into the object of the target (`buildObject`) by one brokkr over all of them in a
    release build, where a module inlines the others', given the threads of the build (`-fcodegen-jobs`,
    unless the flags of the target give it) when its `--help` lists the option (`manager.yr`'s
    `splitsCodegen`, asked once per compiler). An executable compiled that way, not a unittest build nor
    one with `exports`, nor one linking a shared library (which may call back into its symbols), gets
    `-fwhole-program` (`run`'s `wholeProgram`, `manager.yr`'s `dropsUnusedCode`): its object only holds the
    code the program reaches, which is most of the time of a release export of a big library (a game
    exporting a 611-module synthetic library: the object step went from ~26 s to ~5 s).
    Any other build first has brokkr clean them
    (`cleanYILFiles`: `-fyil <dir>` over YIL inputs writes a copy of each without the definitions
    the YIL importer would drop, a template instance being in the file of every module using it,
    so each symbol is left in one file, the importer's choice of the newest one kept), then runs
    one brokkr per block of the cleaned files of about the same size (`cutYILList`), the blocks merged
    by `ld -r` into the single relocatable object a target is: the linker never chooses between
    two definitions. A WebAssembly target (`Target::isWasm`, in a build generating code:
    `usesWasiSdk`) runs the `wasm-ld` and the `llvm-ar` of the wasi-sdk of the run (`linker`,
    `archiver`, `manager.yr`'s `wasiSdk`, resolved by `run` before anything compiles) where the others
    run the host's `ld`/`ar`, so one build mixes both; brokkr links its program through the sdk's
    clang, and `csources.yr` compiles its C sources for its triple (unless `c-flags` name one). A compiler without the clean phase writes nothing, and the build falls back to the
    single process.
    A `library` target is never compiled into the object of what links it: `finalizeLibrary` archives
    its own object with the objects of its C sources into `lib<output>.a` (`ar`), and hands it to the
    targets of its package linking it, then the libraries it links, which the program linking it links
    as well. A doc build or a dry run never asks the compiler.
  - `verifier.yr` — `RepoVerifier`: `gyllir verify`, run by `manager.yr`'s `verifyTargets` on the
    release build only, with a compiler writing SMT queries
    (`checkWritesQueries`: brokkr from `__FIRST_QUERIES_RELEASE__` on, told by its `--help`, since a brokkr
    built from source keeps the version of the last release). `check` refuses a target whose release build is missing or outdated
    (`builder.yr`'s `outdatedReason`: no object, another stamp, a module changed, added or removed;
    it compiles nothing), before any target is verified. `run` has brokkr write the queries of the
    YILs (`-fsmt-queries`, into `.target/<t>/release/queries`, emptied first), removes the proofs of
    `proofs/<t>/` no query names, runs the solver on the queries without a proof (or with an unknown
    `SmtSolver::retries`), one thread per block, then has brokkr rewrite the YILs with the proofs
    (`-fproofs <proofs> -fyil yils-proven`): a failure is values failing an obligation, reported by
    brokkr, the build left as it was. `summary` counts the proven goals and the others only: brokkr holds
    a `sat` whose values are not certain (past a loop or a call) for unknown, which a proof does not tell.
    The rewritten YILs replace the ones of the build, the YIL the compiler wrote kept in `yils-unverified/` when it differs: the queries are always written from
    that one, so the proofs of the goals already removed stay in use. A changed YIL removes the
    object, and `verifyTargets` runs a plain build of those targets, which only generates it again.
    The builder removes the kept copy of a module it recompiles or prunes.
  - `release.yr` — `RepoReleaser`: `gyllir release`. `plan` lists the packages to release
    (`ReleasePlan`): the one the command runs on and the sub-packages of the path targets selected or
    linked, each after the ones it links, with the linked targets too; with an `--output-dir`, two
    targets writing the same file are refused. Then `build`, and `finish`: per package, the unit tests
    in release mode then `verifyTargets`, and a last `buildTargets` of the whole, since what links a
    verified library was not built again. Only that one writes into the `--output-dir`
    (`setReleaseOutput`, which `loadPathTarget` applies to the released sub-packages, never to the ones
    of a dependency), after `verifiersOf` checked that no source changed since. The dependencies are
    not verified. The `.deb` depends on z3 (`packaging/control.in`).
  - `formatter.yr` — `RepoFormatter`: `gyllir fmt`, run by `manager.yr` without any build, lock file nor
    `.deps/compiler` link. `files` lists the `.yr` files of the source and test directories of the
    selected targets and of their path targets, recursively (no link, hidden directory nor directory
    with a gyllir.toml of its own; the test directory of a `tests = false` target is left out), and
    `run` hands them to the `ymirfmt` (`defaults::__YMIRFMT_BINARY__`) of the brokkr release
    `[compiler]` pins on the package the command runs from, installed by `toolchain.yr`. With a `bin`, it is the
    one next to that binary, or to the file it links to (`siblingOf`). No other `ymirfmt` is ever looked
    for: no brokkr declared, or one without it, is an error.
  - `fixer.yr` — `RepoFixer`: `gyllir fix`. The dependencies are resolved (`manager.yr`'s
    `resolveTargets`, a dry build pass whose `BuiltTarget`s carry the `includes` they compile against),
    then `PackageCheck`s run brokkr with `-fsyntax-only -fdiagnostics-format=json` on a whole tree each,
    not on blocks of modules, which takes as long (`builder.yr`'s `checkOptions`/`checkTestOptions`, which write nothing in the cache): the
    sources with `-funittest`, the only ones whose E3038 are read with the tests', an import may only
    serve the inline tests, and without it, which only has to compile. The imports of the files
    `RepoFormatter::files` lists are removed by `ymirfmt --remove-use LINE:COL,... FILE`, then every
    check runs again, the files being restored if one fails. The diagnostics count from 0, in bytes,
    ymirfmt from 1. Both options need a brokkr later than `__LAST_RELEASE_WITHOUT_FIX__`, told by the
    `--help` of each, so `fix_with_the_compiler` is skipped with an older one on `PATH`.
  - `solver.yr` — `SmtSolver`, found by `findSolver` (`--version` answering), runs a query as a
    process: the file on stdin (`z3 -in rlimit=N`, `cvc5 --incremental --rlimit=N`, the limit never in
    the query, which keeps its hash), its verdict read on stdout, then `(get-model)` on `sat`,
    `(get-info :reason-unknown)` on `unknown`, `(exit)`; no verdict is none, and nothing is written.
    `SolverAnswer` is a proof file (`answer`, `solver`, `rlimit`, `reason`, then `model` and the raw
    model), which brokkr reads; gyllir parses no model.
  - `runner.yr` — `RepoRunner`: executes the built executable or test binary, from the target's
    `output-dir`, as a subprocess whose working directory stays the package directory.
  - `test_filter.yr` — the filters of `gyllir test -f`. `readTestFilter` tells a path (a `/`, a `.yr`
    or an existing directory before the first `::`) from a pattern of the test runner, and refuses a
    missing one before anything is built. `manager.yr`'s `runUnitTests`, given a path, asks every
    executable its tests first (`RepoRunner::listTests`, `--list`), `locateTests` finds the source file
    of each (the deepest file its module path names, what is left being inline modules), and
    `selectTests` makes one `<module>::*` per module selected, none when every test is. A target with no
    selected test is not run, a path selecting nothing anywhere is an error. Several filters need the
    test runner of `__FIRST_FILTERS_RELEASE__`, told by its `--help` (`takesSeveralFilters`).
  - `installer.yr` — `RepoInstaller`: `gyllir install`. `steps()` is the plan: the declared
    `[install.<name>]` command lines (once per package, placeholders from
    `installPlaceholderValues`: no `target.*`, plus `{{prefix}}`), or by default an `install -D -m
    755` of each selected executable into `<prefix>/bin`, and of each shared (`755`) and library (`644`)
    archive into `<prefix>/lib` (`isInstalled`, `installDir`), recorded in
    `<prefix>/share/gyllir/installed/<name>.toml`. `check()` runs before the build (nothing to
    install, unwritable prefix: never escalates), `--dry-run` prints the plan and builds nothing.
  - `cleaner.yr` — `RepoCleaner`: removes `.target/` and the artifacts from each target's
    `output-dir` (then the directory, if empty and inside the package), optionally `__doc/` and
    resolved `.deps/` (recursively, reusing `manager.yr`'s dependency graph).
  - `bump.yr` — `RepoBumper`: `gyllir bump`, the next `Version` (`--major`/`--minor`/`--patch`,
    or `--set`) written back to `gyllir.toml`; committing (`gyllir.toml` alone) and tagging
    (`v<version>`) are opt-in, and `--dry` changes nothing. A named version is an error, not a
    silent no-op.
  - `doc.yr` — `RepoDocBuilder`: entry point for `gyllir doc`, wiring `gyllir/doc/*` together.
    Only the modules `ReexportTable::isDocumented` accepts get a page (the public ones, every one
    with `--private`, `privateRequested`); a page generated with `--private` carries
    `head::__PRIVATE_META__`, which `pagesUpToDate` compares against the flag. It also writes
    `search-index.js` (`defaults::__SEARCH_INDEX_FILE__`, `SymbolIndex::toJs`: a script assigning
    `window.GYLLIR_INDEX`, so a file:// site can load it), which the Ctrl K search of the pages
    reads; a site without one is regenerated.
  - `coverage.yr` — `RepoCoverageBuilder`: `gyllir doc --coverage`/`--coverage-file`/
    `--coverage-only`, renders the coverage the unittest executable left in the package root into
    `<doc output>/__coverage/` (a summary, a page per source file, and a `coverage.json` of the
    totals). It prefers `.ymir_coverage.json`, the merged report test-rt writes when it prints one
    (`-cov`) and the only file listing the functions no test entered, and falls back to merging
    the `.ymir_coverage_<pid>.json` files. The pages need only the sources, not the compiler.
    The two sites link each other: `RepoDocBuilder` gives the doc pages a `Coverage` top-bar link
    whenever coverage is requested or `__coverage/index.html` already exists (and regenerates
    otherwise up-to-date pages when that link changes), `docLinks()` links the coverage pages back.
  - `doc_server.yr` — `RepoDocServer`: `gyllir doc serve`, a `heimdall::http` `HttpServer` over an
    already-generated documentation directory. Beyond the files, it answers `POST /symbol`
    (`{"query", "type"}`) from a `doc::index::SymbolIndex` preloaded from the target's
    `.doc.json`, and adds a `serve: true` flag to the `window.GYLLIR_DOC` object of every page it
    serves — that flag is what makes `res/js/main.js` query the endpoint instead of searching only
    the page being viewed. `--coverage` renders the coverage pages before serving; a file missing
    from a served target sub-directory is looked up in the doc root, which is where `__coverage/`
    and the other targets' sites live. With no target named on a package declaring several, it
    serves `__doc/` itself: `/` lists the sites (`res/html/sites.html`), an asset missing from the
    root is read from a site, and each site has its own index on `/<target>/symbol`, which the page
    names in `window.GYLLIR_DOC.symbols`.
  - `toolchain.yr` — `CompilerInstaller`: installs a brokkr or gyc release into
    `<cache>/compiler/<name>/<version>/` without root (older gyllirs put gyc in
    `<cache>/compiler/<version>/`, still listed and removable). brokkr: `brokkr_<version>_amd64.deb`
    from the bootstrap releases, then the brokkr ones that hold the releases up to 1.18.0
    (`brokkrReleaseUrls`, `$GYLLIR_BROKKR_RELEASE_URL` alone when set), `dpkg-deb -x`, its executable moved
    to `usr/libexec/brokkr/brokkr` and `usr/bin/brokkr` replaced by a script (`brokkrDriver`)
    passing `-iprefix <usr>` (unless the command line has one) and
    `-L<usr>/lib`: brokkr reads its std lib and links its midgard from `/usr` otherwise, and its
    argument parser refuses a second `-iprefix`. gyc: probes
    `gyc-<gcc major>_<version>_amd64.deb` for each gcc major of the system
    (newest first), downloads it with `curl`, `dpkg-deb -x`, then links the missing pieces of the
    system gcc (`/usr/{lib,libexec}/gcc/x86_64-linux-gnu/<major>`) next to the release's own, and
    `lib/gcc/.../include/ymir` to the release's std lib (run from outside `/usr`, ymir1 otherwise
    falls back to the system one in silence). Built in a hidden temp dir, renamed into place, so
    an interrupted install never looks complete. Same recipe as `ymir-dev`'s `relocate_gyc`.
    `downloadFile` and `runCaptured` are shared with `wasi.yr`.
  - `wasi.yr` — `WasiSdkInstaller`: the wasi-sdk of the WebAssembly targets when the user sets no
    `$WASI_SDK_PATH` (which always wins, `manager.yr`'s `wasiSdk`, refused when it lacks `bin/clang`,
    `bin/llvm-ar` or `bin/wasm-ld`). Downloads the pinned release (`__WASI_SDK_VERSION__`, the
    archive and sha256 for the host's `uname -m` in `defaults.yr`'s `wasiSdkAsset`,
    `$GYLLIR_WASI_SDK_RELEASE_URL` for a mirror), checks its sha256 (`sha256Of`, a block at a time),
    `tar --strip-components=1` into a hidden temp dir renamed to `<cache>/wasi-sdk/<version>/`,
    indexed as a `wasi-sdk` item. The manager then sets `WASI_SDK_PATH` in its own environment, which
    every brokkr it runs inherits (`SubProcess` takes no environment).
  - `prebuilt.yr` — `PrebuiltInstaller`: the library of a git dependency taken from the GitHub release
    of its tag (`$GYLLIR_PREBUILT_RELEASE_URL` for a mirror, `<url>/<repository>/<tag>/<asset>`)
    instead of compiled. `builder.yr`'s `prebuilt` asks for it, after the pre commands and only when the
    target would be compiled (`outdatedReason`), for a package `manager.yr`'s `originOf` places in the
    checkout of a git dependency, on its commit and not edited. `find` tries the build cache
    (`.target/<t>/prebuilt/<mode>/`, linked from there), then the gyllir cache
    (`<cache>/prebuilt/<package>/<version>/<asset>-<commit>/`, a `prebuilt` item), then the release; a
    debug build also takes a release library. Nothing there stops a build: what cannot be used is
    compiled. `PrebuiltManifest::mismatch` (`config/prebuilt.yr`) decides: the commit, the version line of
    the compiler (which names its commit, `compilerIdentity`), the platform, the version identifiers,
    the flags, and the `<name>@<commit>` of the dependencies compiled against (`compiledAgainst`, read off
    the include paths). `prebuiltRefusal` lists what is never published nor used: a post command, a local
    dependency, a shared library linking another one. `gyllir release --prebuilt <dir>` publishes: the
    builder records the libraries it writes (`recordLibrary`), `release.yr`'s `publish` writes each with its
    manifest, refused with uncommitted changes.
  - `cache.yr` — `GyllirCache` (the cache root, `$GYLLIR_CACHE_DIR` or `~/.local/gyllir`, and the
    read/write of its index) and `RepoCache`, `gyllir cache` (list, `--rm <item>`, `--prune`, with
    a confirmation unless `-y`). Only indexed items are ever removed: the cache directory also
    holds whatever else the user put there (e.g. the `local:` registries older `gyllir init`s
    proposed).
  - `defaults.yr` — every shared filename/dirname/extension constant (`gyllir.toml`, `.deps/`,
    `.target/...`, file extensions like `.yil`/`.doc.json`) — check here before hardcoding a path
    elsewhere.
- `src/gyllir/doc/` — the documentation generator invoked by `gyllir doc`:
  - `comment/` — parses `/** ... */` doc comments into a small AST (`node/{text,code,list,
    style}.yr`) via a hand-written tokenizer/parser (`tokens.yr`, `parser.yr`, `utf.yr`).
    `node.yr`'s `dumpFlow` groups the inline nodes into `<p>` (a blank line ends one) between the
    block ones; the free text goes into `.doc-desc`, each `@section` into a `<details
    class="doc-section">` (`@warning`/`@info`/`@note`: an `<aside class="doc-callout">`), and an
    empty comment writes nothing. Code (fenced or inline) is always HTML-escaped, free text never
    (comments use `<hr>` on purpose); the fence language is kept (`text` → `nohighlight`).
    `utf.yr`'s `unescape` undoes the extra escaping gyc up to 1.14.3 puts on every code string and
    comment of the doc json (`\"==\"`), applied by `loader.yr` to tests, conditions, default
    values, rules, comments, ... of a doc json of format 1 only (see `loader.yr`); the comment
    parser itself takes the comment as written in the source.
  - `symbols/` — one model type per documented Ymir construct (`class_`, `function`, `method`,
    `enum_`, `trait_`, `ctor`, `macro_`, `template*`, `variable`, `global`, `module`, `union_`,
    `tag`, ...). Every `Symbol` carries the `tags` (`TagUse`) written on top of it; a class's
    `implements` entries carry the methods of the trait it has (`Method::isDefault` for those
    taken from the trait's body).
  - `types/` — mirrors Ymir's type system for rendering signatures (`class_`, `enum_`, `array`,
    `slice`, `map`, `tuple`, `option`, `fptr`, `pointer`, `range`, `scalar`, `any`, `generator`
    for `yield-> T`/`async-> T`/`future-> T`). A trait or union type is a `ClassType`
    (`isTrait`/`isUnion`), a union of classes being referenced as a class.
  - `html/` — renders parsed symbols/comments to a static site (`head.yr`, `body.yr`, `foot.yr`,
    `formatter.yr`, `ressources.yr`), using the static assets under `res/`. `body.yr` lays every
    signature out through `signature()`: one line when it fits `__SIGNATURE_WIDTH__` visible
    columns, one parameter per line otherwise, then the `throws` and the template test (`if ...`)
    on lines of their own; every string from the doc json goes through `esc`. A type is named by
    its last component (`shortTypeName`), its qualified name in the `title` of its link, or of a
    `<span class="y_type">` when the site does not document it; every declaration carries
    `data-protection`. The pages are read through an explorer `res/js/main.js` builds out of that
    markup (modules | symbols of the module | one symbol, named by the url hash: `#Class.method`,
    `#Class.self~2` for an overload), the markup itself being the page without javascript. The header of a
    declaration shows its template parameters and its test (`.y_template_params`,
    `.y_template_test`). `graph.yr` draws the
    inheritance graphs `body.yr` puts in the pages (a class's *Hierarchy*: ancestors then every
    descendant; a trait's *Implementors*; a module's *Class hierarchy*) as nested `<ul
    class="hierarchy-tree">` lists in a member group of their own, collapsed by default
    (`res/html/hierarchy.html`), the connectors being drawn by `res/css/style.css`.
  - `hierarchy.yr` — `InheritanceGraph`: every class/record/entity/trait of the site keyed by
    qualified name (`qualify`: the doc json leaves a template's name, and its pattern's ancestor,
    unqualified), its `over` ancestor and implemented traits (`typeName` drops an instance's
    `!{...}`), plus the reverse `children`/`implementors`. A node keeps the `module` declaring it
    (what resolves its unqualified ancestors) apart from the `page`/`anchor` documenting it (the
    public re-export of a class of a private module), which is all `html/graph.yr` links and groups
    by; a class the site does not document is left out. Built once from the whole loaded tree by
    `repo/doc.yr` and handed to every `HtmlBody`, since a page documents one module while a graph
    spans several; `HtmlBody` defaults to `EMPTY_GRAPH`, which draws nothing. An ancestor the site
    does not document stays in the graph by name, unlinked.
  - `loader.yr` — loads a previously-produced `*.doc.json` (the `-i`/`--input` flag of
    `gyllir doc`), so docs can be regenerated without recompiling the whole project. The root
    module of a doc json of gyc 1.14.4 on carries `"format": 2` (strings as in the source, one json
    escaping only); without it the format is 1 and `text()` unescapes once more. The tags of a
    `template` entry are handed to what it declares (`loadTagged`), the page documenting those.
  - `coverage.yr` — `CoverageReport`/`CoverageFile`: the coverage json of test-rt folded per
    source file. `fromConfigs` merges like test-rt's `CoverageConv` (keyed by `(file, func)`, the
    first file's locations, hits summed; lambdas and empty functions dropped), so the totals match
    the terminal `TOTAL:` line exactly; `html/coverage.yr` renders it with the `res/html/coverage*`
    templates, `res/css/coverage.css` and `res/js/coverage.js`.
  - `index.yr` — `SymbolIndex`: the flat, searchable list of every symbol of a site, built from
    that same loaded tree and queried by `repo/doc_server.yr`'s `/symbol`. Its names and kinds
    mirror what `html/body.yr` writes into the pages, so a result can be resolved against the page
    it points to (a re-export is indexed as its target, under the name of the `def`).
  - `reexport.yr` — `ReexportTable`, built once from the whole loaded tree and handed to the graph,
    every `HtmlBody` and the index: resolves each `def` naming a declaration of the site (the type
    form `def X: m::X`, the value form `def x = m::x`, a template's ` {T}` suffix dropped, an
    overload set — which gyc leaves unqualified — looked up in the `def`'s module then its sub
    modules) through every `def` it goes through (`find`), and records where a declaration of a
    private module is documented publicly (`location`: the shallowest public `def`). `HtmlBody`
    documents a resolved `def` as its targets, each wrapped in a `Reexported` symbol (the `def`'s
    name and doc, a "Re-exported from" line), in the group of its real kind, and links a type of a
    private module to its `location`. It also holds the visibility of the site: `isDocumented`
    (module has a page), `isShown` (not `prv`, or `--private`); `EMPTY_REEXPORTS` documents
    everything, so a page rendered on its own is unfiltered.
- `src/gyllir/utils/` — `git.yr` (`GitManager`: shells out to `git` for clone/checkout/tags/
  init/commit, used by `manager.yr`, `init.yr`, `bump.yr`), `log.yr` (colored CLI status
  output), `errors.yr` (shared exception types, e.g. `RecursiveDependency`), `progress.yr`
  (`DownloadProgress`: the bar of a gyc download, drawn like midgard's test-rt progress bar, from
  the size of the file curl writes, polled by a thread of its own; a line every 10% off a terminal).
- `bash/` — shell completion (`_gyllir`) and profile scripts. `gyllir_vars.sh` exports
  `GYLLIR_HOME=/usr/share/gyllir/`, but note this variable is currently **unused** anywhere in
  `src/` — treat it as dead/aspirational, not a real global-install path, unless/until code
  actually reads it (relevant to YMI-42, moving std-lib resolution off implicit global state).
- `res/` — static HTML/CSS/JS/ico assets bundled into every generated documentation site,
  installed to `/etc/gyllir/res/...`.


