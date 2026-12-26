# Rootbook for a home server: the built app (npm run build) and its server (npm run build:server).
# Only Node itself and the libraries it needs are taken from node:22; there is no shell.
FROM node:22 AS node
RUN mkdir -p /out && ldd /usr/local/bin/node | grep -oE '/[^ ]+' | sort -u | xargs -I{} cp -L --parents {} /out

FROM scratch
COPY --from=node /out/ /
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY dist-server/server.js deploy/package.json /app/
COPY dist /app/dist
# Only the SQLite notice, which would show in the middle of the password prompt.
ENV NODE_OPTIONS=--disable-warning=ExperimentalWarning
USER 1000:1000
ENV PORT=3002
EXPOSE 3002
HEALTHCHECK --interval=60s --timeout=5s --start-period=5s CMD ["/usr/local/bin/node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["/usr/local/bin/node", "/app/server.js"]
