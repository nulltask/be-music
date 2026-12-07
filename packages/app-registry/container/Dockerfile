# The Registry's conversion Container (docs/registry-spec.md sections 5.3 and 9.1): FFmpeg and nothing else. The
# Worker's Durable Object (src/convert/container.ts) runs each recipe with `exec`; the container keeps no state, holds
# no credentials and starts with no network. The base image is pinned by digest and FFmpeg by its Debian version
# (FFMPEG_TOOLCHAIN in src/convert/recipes.ts), so a change to either is a change in this file. Debian's FFmpeg is
# built without nonfree components.
FROM --platform=linux/amd64 debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e

ARG FFMPEG_VERSION=7:5.1.9-0+deb12u1

RUN apt-get update \
  && apt-get install -y --no-install-recommends "ffmpeg=${FFMPEG_VERSION}" \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 10001 --home-dir /nonexistent --shell /usr/sbin/nologin converter

USER converter
WORKDIR /tmp

# Nothing listens: the Durable Object only runs commands in the container, which stays up until it is idle.
CMD ["sleep", "infinity"]
