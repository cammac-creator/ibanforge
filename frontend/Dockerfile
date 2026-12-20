# Image of the IBANforge website (frontend/, Next.js standalone output), run on
# the operator's Infomaniak server since the site left Vercel on 27 October 2026
# (move decided 9 September and 7 October 2026). Built by GitHub Actions
# (.github/workflows/deploy-site.yml)
# or on a workstation, NEVER on the VPS: two cores and 4 GB shared with every
# other site, and a heavy build there froze the whole server more than once.
#
# Build context = the REPOSITORY ROOT, not frontend/:
#   docker build -f frontend/Dockerfile .
# because the RSS, Atom and JSON feeds read ../CHANGELOG.md at render time
# (frontend/lib/feed.ts). With frontend/ as the context the feeds silently
# lost every release entry. frontend/Dockerfile.dockerignore keeps the
# context to frontend/ and CHANGELOG.md only.
#
# Build arguments, all public: the API URL baked into the client bundle, the
# origin the server reads while pre-rendering, and the commit the changelog
# page links to. No secret is ever passed at build time: the landing page,
# which reads a server secret for its statistics, renders its fallback at
# build and refreshes itself with the runtime environment at its next
# revalidation (one hour at most); /status is never rendered at build, only on
# each visit, with the runtime environment.
#
# Exact patch, not the floating `24-slim`: a rebuild must not pick up a new
# Node release nobody chose, and the Node version the site runs must be
# readable from the commit that was deployed. Dependabot (docker ecosystem,
# directory /frontend) proposes the next 24.x patch; never a new major. The
# three stages carry the same tag (scripts/dockerfile-node-pin.test.ts).

FROM node:24.23.0-slim AS deps
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
# devDependencies included on purpose (no --omit=dev, no NODE_ENV=production
# here): the build needs them, e.g. tailwindcss and shadcn, whose stylesheet
# app/globals.css imports at build time. The runner stage gets none of them.
RUN npm ci

FROM node:24.23.0-slim AS build
WORKDIR /app/frontend
COPY --from=deps /app/frontend/node_modules ./node_modules
COPY frontend/ ./
COPY CHANGELOG.md /app/CHANGELOG.md
ARG NEXT_PUBLIC_API_URL=https://api.ibanforge.com
# The API's direct Railway address, one hop shorter than the public name for
# server-side reads.
ARG API_URL=https://ibanforge-production.up.railway.app
ARG GIT_SHA=main
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    API_URL=$API_URL \
    GIT_SHA=$GIT_SHA \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24.23.0-slim AS runner
# The server runs from /app/frontend so that `process.cwd()/..` is /app, where
# CHANGELOG.md sits, exactly as in the repository.
WORKDIR /app/frontend
ARG GIT_SHA=main
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    GIT_SHA=$GIT_SHA \
    NEXT_TELEMETRY_DISABLED=1
# Memory, tied to the container's cap (768 MB, no swap: deploy.sh on the server).
# If that cap changes, these two change with it.
# - MALLOC_ARENA_MAX: glibc gives each thread its own arena and hands little of
#   it back; two are enough for one core.
# - --max-old-space-size: a guard, not a target. Left alone, Node sets the old
#   space to 384 MB under that cap (432 MB with the young space); 320 makes it
#   368 in all. The whole heap stays near 220 MB once every register page has
#   been read, and near 300 MB with many dashboard pages opened at once. Too low
#   and the process dies, so keep a wide margin.
ENV MALLOC_ARENA_MAX=2 \
    NODE_OPTIONS=--max-old-space-size=320
COPY --from=build --chown=node:node /app/frontend/.next/standalone ./
COPY --from=build --chown=node:node /app/frontend/.next/static ./.next/static
COPY --from=build --chown=node:node /app/frontend/public ./public
# Read at render time by absolute path (registers, MDX content, the share
# card's font and mark): copied explicitly rather than left to file tracing.
COPY --from=build --chown=node:node /app/frontend/data ./data
COPY --from=build --chown=node:node /app/frontend/content ./content
COPY --from=build --chown=node:node /app/frontend/assets ./assets
COPY --from=build --chown=node:node /app/CHANGELOG.md /app/CHANGELOG.md
USER node
EXPOSE 3000
# bash and its /dev/tcp, not a second Node: the check runs every 30 seconds for
# the life of the container, inside its memory cap and on its single core.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/3000 && printf 'GET /robots.txt HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && read -r status <&3 && [[ $status == *' 200 '* ]]"]
CMD ["node", "server.js"]
