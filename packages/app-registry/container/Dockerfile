# The Registry's conversion Container (docs/registry-spec.md sections 5.3 and 9.1): FFmpeg, and Node for the SoundFont
# and preview recipes. The Worker's Durable Objects (src/convert/container.ts, src/convert/video-container.ts) run each
# recipe with `exec`; the container keeps no state, holds no credentials and starts with no network.
#
# FFmpeg is a prebuilt binary from BtbN/FFmpeg-Builds: the LGPL variant (no GPL or nonfree components) of the 8.1
# release branch, from a month-end autobuild, which the project keeps. The archive is checked against its SHA-256
# before it is unpacked. A change to it changes FFMPEG_TOOLCHAIN in src/convert/recipes.ts.
#
# The base is Chainguard's wolfi-base, pinned by digest: Wolfi is a glibc distribution, so the prebuilt FFmpeg and Node
# run on it unchanged, and its BusyBox gives the `sh`, `cat`, `mkdir` and `rm` the recipes' commands use. It is pulled
# from cgr.dev rather than Docker Hub, whose anonymous pulls the deploy runners hit the rate limit of. The base and its
# packages do not change what FFmpeg or Node write, so a new digest leaves the toolchains and recipe IDs as they are.
#
# Node is the official linux-x64 build of the version the repository runs on (.node-version), checked against its
# SHA-256 the same way. It runs the three commands `pnpm run build:container` bundles: compress-soundfont.mjs, the default
# SoundFont's compression (`@be-music/audio-synth/ffmpeg`) with spessasynth_core; render-preview.mjs, which renders a
# chart's preview (`@be-music/chart-audio-renderer`); and analyze-chart.mjs, which analyzes a chart too large for the
# Worker (src/scan/large-chart.ts). A change to Node or to the first two bundles' dependencies changes
# SOUND_FONT_TOOLCHAIN or PREVIEW_TOOLCHAIN in src/convert/recipes.ts.

FROM --platform=linux/amd64 cgr.dev/chainguard/wolfi-base@sha256:349d1adbd25aa286f696c7b98fecf82e61949dffb6bc10f408958125ef678464 AS download

ARG FFMPEG_RELEASE=autobuild-2026-11-30-12-45
ARG FFMPEG_ARCHIVE=ffmpeg-n8.1.3-1018-g945159fc5b-linux64-lgpl-8.1
ARG FFMPEG_SHA256=254dbd9798cfd2248168239121a3385f06c6d41919051ebe11a5317c2ac2af5e
ARG NODE_VERSION=v26.13.1
ARG NODE_SHA256=5c063e46bab0fbc1c17cc445d7ff129cbdcd0471be6ed83b6ab864f8143bc864

RUN apk add --no-cache curl gnutar xz \
  && curl -fsSL -o /tmp/ffmpeg.tar.xz \
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/${FFMPEG_RELEASE}/${FFMPEG_ARCHIVE}.tar.xz" \
  && echo "${FFMPEG_SHA256}  /tmp/ffmpeg.tar.xz" | sha256sum -c - \
  && tar -xJf /tmp/ffmpeg.tar.xz -C /tmp \
  && install -D -m 0755 "/tmp/${FFMPEG_ARCHIVE}/bin/ffmpeg" /usr/local/bin/ffmpeg \
  && install -D -m 0644 "/tmp/${FFMPEG_ARCHIVE}/LICENSE.txt" /usr/local/share/ffmpeg-LICENSE.txt \
  && curl -fsSL -o /tmp/node.tar.xz "https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-linux-x64.tar.xz" \
  && echo "${NODE_SHA256}  /tmp/node.tar.xz" | sha256sum -c - \
  && tar -xJf /tmp/node.tar.xz -C /tmp \
  && install -D -m 0755 "/tmp/node-${NODE_VERSION}-linux-x64/bin/node" /usr/local/bin/node \
  && install -D -m 0644 "/tmp/node-${NODE_VERSION}-linux-x64/LICENSE" /usr/local/share/node-LICENSE

# FFmpeg needs only glibc, which the base provides; Node needs libstdc++ and libatomic, installed at pinned versions.
FROM --platform=linux/amd64 cgr.dev/chainguard/wolfi-base@sha256:349d1adbd25aa286f696c7b98fecf82e61949dffb6bc10f408958125ef678464

RUN apk add --no-cache libstdc++=16.2.0-r5 libatomic=16.2.0-r5

COPY --from=download /usr/local/bin/ffmpeg /usr/local/bin/ffmpeg
COPY --from=download /usr/local/share/ffmpeg-LICENSE.txt /usr/local/share/doc/ffmpeg/LICENSE.txt
COPY --from=download /usr/local/bin/node /usr/local/bin/node
COPY --from=download /usr/local/share/node-LICENSE /usr/local/share/doc/node/LICENSE
COPY analyze-chart.mjs compress-soundfont.mjs render-preview.mjs /usr/local/lib/be-music/

RUN adduser -S -D -H -h /nonexistent -u 10001 -s /sbin/nologin converter

USER converter
WORKDIR /tmp

# Nothing listens: the Durable Object only runs commands in the container, which stays up until it is idle.
CMD ["sleep", "infinity"]
