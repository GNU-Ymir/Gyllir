# Gyllir

Gyllir is the build system and package manager for [GNU-Ymir](https://github.com/GNU-Ymir) (`gyc`)
projects — the `cargo`/`dub` equivalent for Ymir. It builds `.yr` sources into executables or
libraries, resolves and fetches package dependencies (local paths or git repositories, version
filtered), runs unit tests, generates HTML documentation from doc comments, and bumps package
versions.

It is one component of a larger Ymir toolchain checkout: `gyllir` itself is compiled by a `gyc`
already installed on the machine, and drives that same `gyc` to build the projects it manages.

## Getting started

Building and running Gyllir requires a `gyc` toolchain already installed on the machine (check
with `gyc --version`) — this repo does not build `gyc` itself, only the `gyllir` binary. See
[Building](#building) to compile it and [Usage](#usage) for the available commands.

## Layout

- `src/main.yr` — entry point, hands off to `gyllir::repo::manager::GyllirManager`.
- `src/gyllir/args.yr` — CLI argument parsing (`GyllirArgumentParser`), one sub-parser per
  command (`init`, `build`, `run`, `test`, `clean`, `doc`, `bump`, `update`, `cache`).
- `src/gyllir/config/` — `gyllir.toml` schema: package metadata (`config.yr`), dependencies and
  version filters (`dependency.yr`, `version.yr`, `version/filter.yr`), dependency/repository URLs
  (`url.yr`, `local:`/`git:`), build type (`type.yr`), custom pre/post commands (`command.yr`).
- `src/gyllir/repo/` — the core of each sub-command, one file per command plus shared pieces:
  - `manager.yr` — `GyllirManager`, dispatches parsed args to the right runner below.
  - `init.yr` — `gyllir init`: interactively creates `gyllir.toml`, `src/`, `test/`, `.gitignore`,
    and an initial git commit.
  - `builder.yr` — `gyllir build`/`test`: resolves dependencies, invokes `gyc`, tracks YIL/object
    caching under `.target/`.
  - `manager.yr` (`resolveDependency`/`selectDependencyVersion`) — clones/symlinks dependencies
    into `.deps/<name>`, checks out the version matching each dependency's `VersionFilter`.
  - `runner.yr` — `gyllir run`/the run step of `gyllir test`: executes the built binary.
  - `test_filter.yr` — the paths given to `gyllir test -f`, turned into filters of the test runner.
  - `cleaner.yr` — `gyllir clean`: removes generated outputs (`.target/`), docs (`__doc/`), and
    optionally resolved dependencies.
  - `bump.yr` — `gyllir bump`: computes the next package version and writes it back to
    `gyllir.toml`, optionally committing and tagging it.
  - `doc.yr` — `gyllir doc`: drives documentation generation (see below).
  - `toolchain.yr` — installs the release of brokkr or gyc pinned by a `[compiler]` table into the
    gyllir cache, from its `.deb`, without root.
  - `prebuilt.yr` — the libraries the releases of the git dependencies provide, linked instead of
    compiling them.
  - `cache.yr` — the gyllir cache (`~/.local/gyllir`) and its index, and `gyllir cache`.
  - `verifier.yr`, `solver.yr` — `gyllir verify`: has brokkr write the SMT queries of the release
    build, runs z3 or cvc5 on them, writes their answers as proofs, and has brokkr rewrite the YILs
    without the goals they prove.
  - `release.yr` — `gyllir release`: the build, the tests and the verification of a package and of its
    sub-packages, then the final artifacts.
  - `formatter.yr` — `gyllir fmt`: runs the `ymirfmt` of the pinned release of brokkr on the sources.
  - `fixer.yr` — `gyllir fix`: removes the unused imports the compiler reports.
  - `defaults.yr` — shared filenames/paths/extensions (`gyllir.toml`, `.deps/`, `.target/`, ...).
- `src/gyllir/doc/` — documentation generator: `comment/` parses doc comments into a small AST
  (`node/{text,code,list,style}.yr`), `symbols/` models documented Ymir symbols (classes,
  functions, enums, traits, templates, ...), `types/` models Ymir types for rendering,
  `hierarchy.yr` builds the inheritance graph of the classes and traits of the site, `html/`
  renders the result to a static HTML site (`res/html`, `res/css`, `res/js`, `res/ico`), the
  inheritance graphs of the classes, traits and modules included (`html/graph.yr`).
- `src/gyllir/utils/` — `git.yr` (`GitManager`, shells out to `git`), `log.yr` (colored CLI
  logging), `errors.yr` (shared error/exception types).
- `bash/` — shell completion (`_gyllir`) and profile scripts (`gyllir_vars.sh` exports
  `GYLLIR_HOME`), installed under `/etc/bash_completion.d` / `/etc/profile.d`.
- `res/` — static assets (`html`, `css`, `js`, `ico`) bundled into generated documentation sites.

## Building

Gyllir builds itself. Requires an already-installed `gyllir` release, which installs the
release of brokkr the `[compiler]` table of `gyllir.toml` pins — grab the latest
`.deb` from [the releases page](https://github.com/GNU-Ymir/Gyllir/releases):

```sh
sudo apt-get install ./gyllir_<version>_amd64.deb
```

It installs z3 too, the solver of `gyllir verify`.

Then, from the root of this repository:

```sh
gyllir build --release   # -> ./gyllir
gyllir test              # build and run the unit test suite
```

### Installing

Building a `.deb` from a checkout is done through the `Dockerfile`, which pins the `gyc` and
`gyllir` versions it builds with to `YMIR_VERSION` (see the command in the Dockerfile header, and
`.github/workflows/release.yml` for the release automation). The resulting package installs the
`gyllir` binary to `/usr/bin/`, the documentation-generator's static assets (`res/html`,
`res/css`, `res/js`, `res/ico`) to `/etc/gyllir/res/...` and the completion script to
`/etc/bash_completion.d/`.

`tools/install.sh` puts that same layout in place from a checkout, without building a package —
useful when a change to `res/` has to be tried out, since `gyllir doc` reads its templates from
`/etc/gyllir/res` (compiled into `ressources::RES_ROOT`), never from the repository:

```sh
gyllir build --release       # -> ./gyllir, what the script installs
sudo tools/install.sh        # executable, documentation assets and completion
sudo tools/install.sh -a     # only res/, keeping the released /usr/bin/gyllir in place
tools/install.sh --destdir /pkg   # stage the layout under a directory instead, no root needed
```

## Usage

- `gyllir init` — interactively create a new `gyllir.toml` project in the current directory
  (name, author, description, license, executable/library type).
- `gyllir build [--release] [--locked] [--offline] [--no-prebuilt] [--output-dir <dir>] [-j N] [-v]` — build the
  project (debug by default); `--locked` fails instead of writing a new `gyllir.lock`, `--offline`
  also forbids any network access, `--output-dir` writes the artifacts to `<dir>` for this
  invocation, whatever the `output-dir` of `gyllir.toml` says. A git dependency whose GitHub release
  provides its library, built from the locked commit by the same compiler, is linked instead of
  compiled; `--no-prebuilt` (of `test`, `install`, `verify` and `release` too) compiles it.
- `gyllir run [--output-dir <dir>] [-- args...]` — build then run the produced executable (an
  `--output-dir` is only read by gyllir when it comes first).
- `gyllir install [target] [--release] [--prefix <dir>] [--dry-run]` — build, then install the
  package: run its `[install.<name>]` tables, or, when it declares none, install each executable
  into `<prefix>/bin` (`/usr/local` by default) and record it under `<prefix>/share/gyllir/installed`.
  `--dry-run` prints the command lines and runs nothing; gyllir never escalates its privileges,
  an install that cannot write under its prefix is refused before building.
- `gyllir test [--release] [--dry] [--locked] [--offline] [--build-jobs N] [--env-file FILE]
  [--output-dir <dir>] [-v] [runner options] [-- raw runner args]` — build and run the unit test suite (`--dry` to only
  compile, not run). The test runner options (`-f/--filter`, `-sf`, `-cov`, `-ct`, `-m`,
  `--resume`, `-d`, `-l`, `-s`, `-j/--jobs N` test workers) are passed to `<output-dir>/<name>.test`;
  `-f` takes the path of a source file or of a directory, whose every test is run (`-f
  test/config/url.yr`, `-f test/config`), a file followed by the name of a test
  (`-f test/config/url.yr::parse_git`, `-f test/config/url.yr::parse[2]` for a case of a parameterized
  one, `*` standing for any characters), or a module pattern of the test runner (`-f 'config::url::*'`).
  It can be repeated; selecting the tests of several modules needs brokkr 1.21.0 or later.
  `--env-file` sets the `KEY=VALUE` lines of a file in its environment. `--dry` refuses them,
  but `-cov`, `-m` and `-ct`, which build the test executable instrumented for coverage: `gyllir
  test --dry -cov` builds the executable a later `./<name>.test -cov` reports the coverage of.
- `gyllir clean [-a|--all] [--doc]` — remove generated build outputs; `--doc` also removes
  generated documentation, `--all` also removes resolved dependencies.
- `gyllir doc [-i input.doc.json] [-o outputDir] [--locked] [--offline] [--coverage]
  [--coverage-file coverage.json] [--coverage-only] [--private]` — generate the HTML documentation
  site; `--coverage` also renders the coverage of the last `./<name>.test -cov` run into
  `__doc/__coverage/` (linked from the documentation pages), `--coverage-only` renders nothing
  else. Only the public modules and symbols are documented, unless `--private`. A `def`
  re-exporting a declaration (`pub def File: file::File`, `pub def absolute = sys::absolute`) is
  documented as that declaration, by the page of the module re-exporting it, so what a public
  module re-exports from a private one is documented all the same. `gyllir doc serve` takes
  `--coverage`/`--coverage-file`/`--private` too.
- `gyllir update [dependency...]` — resolve the dependencies again and rewrite
  `gyllir.lock`, without compiling anything; naming none updates every one of them.
- `gyllir bump [--major|--minor|--patch|--set <version>] [--dry] [--commit] [--tag] [-m message]`
  — bump the package version in `gyllir.toml` (a patch bump by default) and nothing else; `--dry`
  only prints the new version, `--commit` commits `gyllir.toml` alone, `--tag` tags the new
  version as `v<version>` (and implies `--commit`). A named version cannot be incremented, set a
  numbered one with `--set`.
- `gyllir cache [--rm <item> | --prune] [-y]` — list what gyllir installed in its cache
  (`~/.local/gyllir`, or `$GYLLIR_CACHE_DIR`), remove one item, or all of them.
- `gyllir fmt [target] [--check] [--offline]` — rewrite the `.yr` files of the source and test
  directories in their canonical form, those of the path targets included, with the `ymirfmt` of the
  brokkr release the `[compiler]` table pins, installed in the cache when it is not there yet, or the
  one next to the `bin` that table names;
  `--check` writes nothing, prints the changes and fails if there are some. Nothing is compiled. It is
  an error for the package to declare no brokkr, or one that has no `ymirfmt`.
- `gyllir fix [target] [-j n] [--locked] [--offline]` — remove the imports the compiler reports as
  unused (E3038) from the sources and the tests, those of the path targets included, the dependencies
  never. The `use` declarations rewritten get their canonical form, nothing else is formatted. A
  package that does not compile is left as it is, and one that no longer would is restored. It needs
  a brokkr later than 1.21.2, with its `ymirfmt`.
- `gyllir verify [target]` — prove the goals of the release build the compiler leaves undecided
  (the obligations of the contracts and the bounds checks) with an SMT solver, the proofs written
  into `proofs/<target>/` to be committed, then build again without the proven ones. It refuses a
  release build that is missing or older than its sources, and compiles none. It needs brokkr 1.21.0
  or later, as `gyllir release` does.
- `gyllir release [target] [--output-dir dir] [--prebuilt dir]` — build in release mode, run the unit tests in release
  mode, then verify, the sub-packages of the path targets first, stopping at the first failure. With
  `--output-dir`, every final artifact goes into that directory, once everything is verified.
  `--prebuilt` writes the libraries and their manifests, the assets to upload to the release of the
  package for its dependents to link.

### Project configuration (`gyllir.toml`)

Created by `gyllir init`, hand-editable afterwards:

```toml
name = "my-project"
license = "MIT"
description = "A minimal Ymir app"
type = "executable"      # or "library"
version = "0.1.0"
authors = ["Jane Doe"]
package-root = "main"     # optional, root module under src/ (defaults to src/__lib__.yr for a library, src/main.yr for an executable)
test-root = "__test__"    # optional, root module under test/ (defaults to test/__test__.yr)
registry = "git:git@github.com:jane/my-project.git"   # optional, the repository the doc pages link their sources to
output-dir = "bin"        # optional, where the artifacts are written, relative to the package (defaults to "."); a [targets.<name>] may declare its own

[compiler]
version = "1.21.2"        # mandatory, the release of brokkr the package is built with

[dependencies.somelib]
version = ">=1.2.0"
url = "git:https://github.com/example/somelib"
```

The `[compiler]` table is mandatory: gyllir never picks the `brokkr` of `PATH` by itself, so that a
package is built with the same compiler everywhere. Only the package a command runs on needs it, its
dependencies and its sub-packages being built with that compiler, and only for the commands running
one (not `clean`, `bump`, `update` or `cache`). `gyllir init` writes it.

`version` pins a release, of brokkr unless `name` says `gyc`:

```toml
[compiler]
version = "1.18.0"        # a release of brokkr
```

```toml
[compiler]
name = "gyc"              # "brokkr" (the default) or "gyc"
version = "1.17.0"
```

A `version` older than 1.18.0, the first release of brokkr, pins a release of gyc when it names
none, gyc being the default when it was written.

gyllir downloads it from the bootstrap releases (the brokkr ones up to 1.18.0, the gymir ones for
gyc) into
`~/.local/gyllir/compiler/<name>/<version>/` (shared by every package pinning it), links it as
`.deps/compiler`, and builds the package and all its dependencies with it. It needs `curl` and
`dpkg-deb`, plus the packages the release depends on (LLVM for brokkr, the system `gcc`/`g++` of
the major a gyc release is built with).

`bin` names a binary to build with instead, looked up on `PATH` unless it is a path, nothing being
installed (it is exclusive with `version` and `name`):

```toml
[compiler]
bin = "gyc"
```

The std lib is the one the compiler ships (`include/ymir/<major.minor>`, the
`libgymidgard-*_<major.minor>.a` archives): `[std]` is refused. The manifest of a dependency or of
a sub-package that still declares it, or a top level `compiler = "..."`, is read with a warning,
the entry ignored.

Dependencies are resolved into `.deps/<name>` (git-cloned or symlinked for `local:` urls,
whose relative path is read from the directory of the package declaring the dependency),
version-filtered per the declared `VersionFilter` (`>`, `>=`, `<`, `<=`, `=`, `!=`), and built
recursively before the current package. A package reached through several dependencies is compiled
against and linked once, and refused when they resolve it at different versions.

### Machine-local settings (`gyllir.toml.override`)

A `gyllir.toml.override` next to `gyllir.toml` is read on top of it, for the settings that only
hold on one machine — a dependency taken from a local checkout, a compiler binary — so they stay
out of the tracked file. `gyllir init` lists it in the `.gitignore` it writes.

```toml
[dependencies.somelib]
version = "*"
url = { local = "/home/jane/src/somelib" }
```

Tables merge key by key, any other value replaces the one of `gyllir.toml`, and an url
(`registry`, every `url`) and the `[compiler]` table are replaced as a whole. `bump` writes the new version to
`gyllir.toml` alone, and `gyllir.lock` is left as it is while the override redeclares
`[dependencies]`. The override of a `local:` dependency applies when it is built, the
one of a git dependency does not.

### Lock file (`gyllir.lock`)

`gyllir.toml` declares which versions are acceptable, `gyllir.lock` records the one that was
resolved — the whole graph, transitively, each `git:` package pinned to the exact commit its
version pointed at. It is written next to the manifest by `build`/`run`/`test`/`doc`, and is meant
to be **committed**: it is what makes the same commit build the same dependencies on another
machine, or a month later.

```toml
lock-version = 1

[[package]]
name = "somelib"
url = "git:https://github.com/example/somelib"
version = "1.4.2"
sha = "9f1c0d0a1b0e5f6d7c8b9a0f1e2d3c4b5a697887"
```

A build honors it and never bumps a pinned version, even when a newer tag exists upstream — it
re-resolves only what the lock file does not pin (a new dependency, a url that changed, a filter
narrowed past the pinned version), and contacts no remote for what it does. The `std` and `<dependency>/std`
entries an older gyllir locked the std lib of `[std]` under are dropped when it is read, which
`--locked` does not count as out of date. `gyllir update [<name>]` is the deliberate bump, `--locked`
turns an out-of-date lock file into an error (the CI mode), and `--offline` additionally forbids
cloning, fetching and pulling.

## Contributing

- Every change is tracked by a [Linear](https://linear.app) issue in the **Ymir** team (key
  `YMI`) — open one before starting work if it doesn't already exist.
- Name the branch after the issue: `YMI-<issue_number>-<short-description>` (e.g.
  `YMI-39-create-ci`).
- Name the pull request the same way, prefixed with the issue key (e.g.
  `YMI-39: Create CI`), so it's traceable back to the Linear issue.

## License

GPLv3 — see [LICENSE](LICENSE).
