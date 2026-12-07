# The Registry's conversion Container (docs/registry-spec.md sections 5.3 and 9.1): FFmpeg and nothing else. The
# Worker's Durable Object (src/convert/container.ts) runs each recipe with `exec`; the container keeps no state, holds
# no credentials and starts with no network.
#
# FFmpeg is a prebuilt binary from BtbN/FFmpeg-Builds: the LGPL variant (no GPL or nonfree components) of the 8.1
# release branch, from a month-end autobuild, which the project keeps. The archive is checked against its SHA-256
# before it is unpacked. The base image is pinned by digest. A change to either changes FFMPEG_TOOLCHAIN in
# src/convert/recipes.ts.

FROM --platform=linux/amd64 debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e AS download

ARG FFMPEG_RELEASE=autobuild-2026-11-30-12-45
ARG FFMPEG_ARCHIVE=ffmpeg-n8.1.3-1018-g945159fc5b-linux64-lgpl-8.1
ARG FFMPEG_SHA256=254dbd9798cfd2248168239121a3385f06c6d41919051ebe11a5317c2ac2af5e

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl xz-utils \
  && curl -fsSL -o /tmp/ffmpeg.tar.xz \
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/${FFMPEG_RELEASE}/${FFMPEG_ARCHIVE}.tar.xz" \
  && echo "${FFMPEG_SHA256}  /tmp/ffmpeg.tar.xz" | sha256sum -c - \
  && tar -xJf /tmp/ffmpeg.tar.xz -C /tmp \
  && install -m 0755 "/tmp/${FFMPEG_ARCHIVE}/bin/ffmpeg" /usr/local/bin/ffmpeg \
  && install -m 0644 "/tmp/${FFMPEG_ARCHIVE}/LICENSE.txt" /usr/local/share/ffmpeg-LICENSE.txt

# The binary needs only glibc, which the same pinned base provides.
FROM --platform=linux/amd64 debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e

COPY --from=download /usr/local/bin/ffmpeg /usr/local/bin/ffmpeg
COPY --from=download /usr/local/share/ffmpeg-LICENSE.txt /usr/local/share/doc/ffmpeg/LICENSE.txt

RUN useradd --system --uid 10001 --home-dir /nonexistent --shell /usr/sbin/nologin converter

USER converter
WORKDIR /tmp

# Nothing listens: the Durable Object only runs commands in the container, which stays up until it is idle.
CMD ["sleep", "infinity"]
