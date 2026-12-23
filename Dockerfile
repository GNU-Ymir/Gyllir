# syntax=docker/dockerfile:1

# Neither brokkr nor gyllir is built from source here: both are downloaded as prebuilt .deb release
# assets - brokkr from the bootstrap releases (github.com/GNU-Ymir/bootstrap/releases), gyllir
# from this repo's own releases (github.com/GNU-Ymir/Gyllir/releases). The tree is then built by
# that released gyllir, not by CMake. The build-args have no default here on purpose - YMIR_VERSION
# at the repo root is the single source of truth for these, and every CI workflow computes them
# from it. To build locally:
#   . ./YMIR_VERSION
#   docker build \
#     --build-arg GYLLIR_RELEASE_TAG="$GYLLIR_BOOTSTRAP_VERSION" \
#     --build-arg GYLLIR_ASSET="gyllir_${GYLLIR_BOOTSTRAP_VERSION}_amd64.deb" \
#     --build-arg BROKKR_RELEASE_TAG="$BROKKR_VERSION" \
#     --build-arg BROKKR_ASSET="brokkr_${BROKKR_VERSION}_amd64.deb" \
#     --build-arg LLVM_VERSION="$LLVM_VERSION" \
#     .
ARG GYLLIR_RELEASE_TAG
ARG GYLLIR_ASSET
ARG BROKKR_RELEASE_TAG
ARG BROKKR_ASSET
ARG LLVM_VERSION

FROM ubuntu:26.04 AS toolchain
ARG GYLLIR_RELEASE_TAG
ARG GYLLIR_ASSET
ARG BROKKR_RELEASE_TAG
ARG BROKKR_ASSET
ARG LLVM_VERSION
ENV DEBIAN_FRONTEND=noninteractive

RUN test -n "$GYLLIR_RELEASE_TAG" && test -n "$GYLLIR_ASSET" || \
    (echo "GYLLIR_RELEASE_TAG and GYLLIR_ASSET build-args are required - see YMIR_VERSION" >&2 && exit 1)

RUN test -n "$BROKKR_RELEASE_TAG" && test -n "$BROKKR_ASSET" || \
    (echo "BROKKR_RELEASE_TAG and BROKKR_ASSET build-args are required - see YMIR_VERSION" >&2 && exit 1)

RUN test -n "$LLVM_VERSION" || \
    (echo "LLVM_VERSION build-arg is required - see YMIR_VERSION" >&2 && exit 1)

# libllvm<major>: brokkr generates its code through LLVM, and links its shared library
# z3: the solver of `gyllir verify`, installed here until the gyllir of YMIR_VERSION depends on it
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl build-essential git z3 "libllvm${LLVM_VERSION}" \
    && rm -rf /var/lib/apt/lists/*

# The compiler the end to end tests build their fixtures with (the `bin` of their [compiler] table),
# and the release gyllir.toml builds this repo with (installed again by gyllir, in its cache). Its
# std lib and midgard live in /usr/include/ymir and /usr/lib. `apt-get install ./file.deb` resolves
# its dependencies (gcc, libgc-dev, libdwarf-dev, ...) from the archive.
RUN curl -fsSL -o /tmp/brokkr.deb \
        "https://github.com/GNU-Ymir/bootstrap/releases/download/${BROKKR_RELEASE_TAG}/${BROKKR_ASSET}" \
    && apt-get update \
    && apt-get install -y --no-install-recommends /tmp/brokkr.deb \
    && rm -f /tmp/brokkr.deb \
    && rm -rf /var/lib/apt/lists/*

RUN brokkr --version

# The gyllir that builds this repo: a previously published release of gyllir itself.
RUN curl -fsSL -o /tmp/gyllir.deb \
        "https://github.com/GNU-Ymir/Gyllir/releases/download/${GYLLIR_RELEASE_TAG}/${GYLLIR_ASSET}" \
    && apt-get update \
    && apt-get install -y --no-install-recommends /tmp/gyllir.deb \
    && rm -f /tmp/gyllir.deb \
    && rm -rf /var/lib/apt/lists/*

# GitManager's tests shell out to `git commit`/`git config --global --get user.*`, which need a
# configured identity - nothing in this image sets one otherwise (no host ~/.gitconfig here).
RUN git config --global user.email "ci@gyllir.local" \
    && git config --global user.name "Gyllir CI"

FROM toolchain AS build
WORKDIR /gyllir
COPY . .

# --dry compiles the unittest executable (./gyllir.test) without running it, so the test stage
# below (and CI, which wants to pass -cov) decides when and how it runs.
RUN gyllir test --dry

RUN gyllir build --release

FROM build AS test
RUN ./gyllir.test -sf

# On `build`, not `test`: the release packages a commit whose CI already ran the tests.
FROM build AS package
ARG GYLLIR_VERSION_NUMBER

RUN test -n "$GYLLIR_VERSION_NUMBER" || \
    (echo "GYLLIR_VERSION_NUMBER build-arg is required" >&2 && exit 1)

# Staged by hand now that CMake (and its `install` rules) is gone: the release binary in
# /usr/bin, the doc generator's static assets where doc/html/ressources.yr looks for them
# (/etc/gyllir/res/...), and the bash completion.
RUN mkdir -p /pkg/usr/bin /pkg/etc/gyllir/res /pkg/etc/bash_completion.d /pkg/DEBIAN \
    && install -m 0755 gyllir /pkg/usr/bin/gyllir \
    && cp -r res/html res/css res/js res/ico /pkg/etc/gyllir/res/ \
    && cp bash/_gyllir /pkg/etc/bash_completion.d/_gyllir

COPY packaging/control.in /pkg/DEBIAN/control
RUN sed -i "s/@GYLLIR_VERSION_NUMBER@/${GYLLIR_VERSION_NUMBER}/g" /pkg/DEBIAN/control \
    && dpkg-deb --build --root-owner-group /pkg "/gyllir_${GYLLIR_VERSION_NUMBER}_amd64.deb"
